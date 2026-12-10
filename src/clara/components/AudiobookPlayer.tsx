// @ts-nocheck -- ported verbatim from the original Clara app
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { playLoud } from '../lib/audioOut';
import {
  BookOpen,
  ChevronLeft,
  CloudDownload,
  CloudOff,
  Smartphone,
  FileText,
  Loader2,
  Pause,
  Play,
  Search,
  SkipBack,
  SkipForward,
  Timer,
  Upload,
} from 'lucide-react';
import { authFetch } from '../lib/backend';
import { booksJson, isBookOffline, listOfflineBooks, removeOfflineBook, saveBookOffline } from '../lib/bookCache';
import { isNetworkError, markBackendUnreachable } from '../lib/connectivity';
import { speakOnDevice, stopDeviceSpeech } from '../lib/deviceSpeech';
import { Chapter, toChapters } from '../lib/bookText';
import { VoiceName } from '../types';

interface BookSummary {
  id: number;
  title: string;
  author: string;
}

interface ChapterMeta {
  title: string;
  passageCount: number;
}

interface OpenBook {
  key: string; // 'g:1342' or 'local:<name>'
  title: string;
  author?: string;
  gutenbergId?: number;
  chapters: ChapterMeta[];
  localChapters?: Chapter[];
}

interface Bookmark {
  key: string;
  title: string;
  author?: string;
  gutenbergId?: number;
  chapter: number;
  passage: number;
  savedAt: string;
}

const BOOKMARK_KEY = 'clara_audiobook_bookmarks_v1';
const LOCAL_TEXT_KEY = 'clara_audiobook_local_text_v1';
const SPEEDS = [0.8, 1, 1.15, 1.3, 1.5];
const SLEEP_OPTIONS = [
  { id: 0, label: 'Off' },
  { id: 15, label: '15 min' },
  { id: 30, label: '30 min' },
  { id: 60, label: '60 min' },
  { id: -1, label: 'End of chapter' },
];

function readBookmarks(): Bookmark[] {
  try {
    return JSON.parse(localStorage.getItem(BOOKMARK_KEY) || '[]');
  } catch {
    return [];
  }
}

function writeBookmark(b: Bookmark) {
  const list = readBookmarks().filter((x) => x.key !== b.key);
  list.unshift(b);
  try {
    localStorage.setItem(BOOKMARK_KEY, JSON.stringify(list.slice(0, 12)));
  } catch {
    // ignore storage errors
  }
}

function base64ToBlobUrl(b64: string, mime: string): string {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: mime }));
}

interface AudiobookPlayerProps {
  voiceName: VoiceName;
  tone?: string;
  personaName: string;
  girlfriend: boolean;
  online: boolean;
  onBeforePlay?: () => void;
}

export const AudiobookPlayer: React.FC<AudiobookPlayerProps> = ({
  voiceName,
  tone,
  personaName,
  girlfriend,
  online,
  onBeforePlay,
}) => {
  const [phoneVoice, setPhoneVoice] = useState(false);
  const [offlineBooks, setOfflineBooks] = useState(() => listOfflineBooks());
  const [saving, setSaving] = useState(false);
  const playToken = useRef(0);
  const useDeviceVoice = phoneVoice || !online;
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<BookSummary[]>([]);
  const [searching, setSearching] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>(() => readBookmarks());

  const [book, setBook] = useState<OpenBook | null>(null);
  const [loadingBook, setLoadingBook] = useState(false);
  const [chapterIdx, setChapterIdx] = useState(0);
  const [passages, setPassages] = useState<string[]>([]);
  const [passageIdx, setPassageIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [sleepMinutes, setSleepMinutes] = useState(0);
  const [sleepAt, setSleepAt] = useState<number | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [autoAdvance, setAutoAdvance] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCache = useRef(new Map<string, Promise<string>>());
  const playingRef = useRef(false);
  const speedRef = useRef(1);
  const sleepEndOfChapter = useRef(false);
  const fileInput = useRef<HTMLInputElement | null>(null);

  speedRef.current = speed;

  // Initial shelf of classics.
  useEffect(() => {
    void runSearch('');
    return () => {
      audioRef.current?.pause();
      audioCache.current.forEach((p) => p.then((u) => URL.revokeObjectURL(u)).catch(() => undefined));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runSearch = async (q: string) => {
    setSearching(true);
    setError(null);
    try {
      const data = await booksJson<{ results: BookSummary[]; notice?: string }>(
        `/api/books/search?q=${encodeURIComponent(q)}`
      );
      setResults(data.results || []);
      setShowAll(false);
      setNotice(data.notice || null);
    } catch (err) {
      setResults([]);
      setError(
        isNetworkError(err) || !navigator.onLine
          ? 'You are offline. Open a saved book or upload a .txt file.'
          : err instanceof Error
            ? err.message
            : 'Search failed.'
      );
    } finally {
      setSearching(false);
    }
  };

  const stopAudio = useCallback(() => {
    playToken.current++;
    void stopDeviceSpeech();
    playingRef.current = false;
    setPlaying(false);
    setBuffering(false);
    audioRef.current?.pause();
  }, []);

  const loadChapter = useCallback(
    async (b: OpenBook, idx: number): Promise<string[]> => {
      if (b.localChapters) return b.localChapters[idx]?.passages || [];
      const data = await booksJson<{ passages: string[] }>(`/api/books/${b.gutenbergId}/chapters/${idx}`);
      return data.passages || [];
    },
    []
  );

  const openChapter = useCallback(
    async (b: OpenBook, idx: number, passage = 0) => {
      stopAudio();
      audioCache.current.clear();
      setChapterIdx(idx);
      setPassageIdx(passage);
      setPassages([]);
      try {
        const list = await loadChapter(b, idx);
        setPassages(list);
        setPassageIdx(Math.min(passage, Math.max(0, list.length - 1)));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load chapter.');
      }
    },
    [loadChapter, stopAudio]
  );

  const openGutenberg = async (summary: { id: number; title: string; author?: string }, resume?: Bookmark) => {
    setLoadingBook(true);
    setError(null);
    try {
      const data = await booksJson<{ title: string; chapters: ChapterMeta[] }>(`/api/books/${summary.id}`);
      const b: OpenBook = {
        key: `g:${summary.id}`,
        title: summary.title || data.title,
        author: summary.author,
        gutenbergId: summary.id,
        chapters: data.chapters,
      };
      setBook(b);
      await openChapter(b, resume?.chapter || 0, resume?.passage || 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open book.');
    } finally {
      setLoadingBook(false);
    }
  };

  const openLocalText = async (title: string, text: string, resume?: Bookmark) => {
    const chapters = toChapters(text.replace(/\r\n/g, '\n'));
    if (!chapters.length) {
      setError('That file does not contain readable text.');
      return;
    }
    try {
      localStorage.setItem(LOCAL_TEXT_KEY, JSON.stringify({ title, text: text.slice(0, 2_000_000) }));
    } catch {
      // too large to keep for resume; still playable now
    }
    const b: OpenBook = {
      key: `local:${title}`,
      title,
      chapters: chapters.map((c) => ({ title: c.title, passageCount: c.passages.length })),
      localChapters: chapters,
    };
    setBook(b);
    await openChapter(b, resume?.chapter || 0, resume?.passage || 0);
  };

  const resumeBookmark = async (bm: Bookmark) => {
    if (bm.gutenbergId) return openGutenberg({ id: bm.gutenbergId, title: bm.title, author: bm.author }, bm);
    try {
      const saved = JSON.parse(localStorage.getItem(LOCAL_TEXT_KEY) || 'null');
      if (saved && `local:${saved.title}` === bm.key) return openLocalText(saved.title, saved.text, bm);
    } catch {
      // fall through
    }
    setError('The uploaded file for this bookmark is no longer stored. Please upload it again.');
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 6_000_000) {
      setError('Please choose a text file under 6 MB.');
      return;
    }
    const text = await file.text();
    await openLocalText(file.name.replace(/\.[^.]+$/, ''), text);
  };

  // Text-to-speech for one passage (cached, so the next one can be prefetched).
  const fetchAudio = useCallback(
    (chapter: number, idx: number, text: string): Promise<string> => {
      const key = `${chapter}:${idx}`;
      const hit = audioCache.current.get(key);
      if (hit) return hit;
      const style = girlfriend
        ? `Narrated by ${personaName}, a loving girlfriend reading a bedtime story: ${tone ? `${tone}; ` : 'warm, intimate, '}expressive, calm pacing`
        : 'Expressive audiobook storyteller: calm pacing, natural pauses, gentle character voices';
      const p = authFetch('/api/audiobook/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voiceName, style }),
      })
        .then(async (res) => {
          const data = await res.json();
          if (!res.ok || !data.audioBase64) throw new Error(data.error || 'Narration failed.');
          return base64ToBlobUrl(data.audioBase64, data.mimeType || 'audio/wav');
        })
        .catch((err) => {
          audioCache.current.delete(key);
          throw err;
        });
      audioCache.current.set(key, p);
      // Keep memory bounded: drop audio more than 3 passages behind.
      for (const k of audioCache.current.keys()) {
        const [c, i] = k.split(':').map(Number);
        if (c !== chapter || i < idx - 3) {
          audioCache.current.get(k)?.then((u) => URL.revokeObjectURL(u)).catch(() => undefined);
          audioCache.current.delete(k);
        }
      }
      return p;
    },
    [girlfriend, personaName, voiceName, tone]
  );

  const saveProgress = useCallback(
    (chapter: number, passage: number) => {
      if (!book) return;
      writeBookmark({
        key: book.key,
        title: book.title,
        author: book.author,
        gutenbergId: book.gutenbergId,
        chapter,
        passage,
        savedAt: new Date().toISOString(),
      });
      setBookmarks(readBookmarks());
    },
    [book]
  );

  /** Decides what happens when a passage finishes. */
  const afterPassage = useCallback(
    (idx: number, token: number) => {
      if (!playingRef.current || token !== playToken.current || !book) return;
      if (sleepAt && Date.now() >= sleepAt) {
        stopAudio();
        setSleepAt(null);
        setSleepMinutes(0);
        return;
      }
      if (idx + 1 < passages.length) {
        void playFromRef.current(idx + 1);
      } else if (sleepEndOfChapter.current) {
        stopAudio();
        sleepEndOfChapter.current = false;
        setSleepMinutes(0);
      } else if (chapterIdx + 1 < book.chapters.length) {
        stopAudio();
        void openChapter(book, chapterIdx + 1).then(() => setAutoAdvance(true));
      } else {
        stopAudio();
      }
    },
    [book, chapterIdx, openChapter, passages.length, sleepAt, stopAudio]
  );

  const playFromRef = useRef<(idx: number) => Promise<void>>(async () => undefined);

  const playFrom = useCallback(
    async (idx: number) => {
      if (!book || !passages[idx]) return;
      onBeforePlay?.();
      audioRef.current?.pause();
      void stopDeviceSpeech();
      const token = ++playToken.current;
      playingRef.current = true;
      setPlaying(true);
      setPassageIdx(idx);
      saveProgress(chapterIdx, idx);

      const narrateOnDevice = async () => {
        setBuffering(false);
        await speakOnDevice(passages[idx], { rate: speedRef.current });
        afterPassage(idx, token);
      };

      if (useDeviceVoice) {
        try {
          await narrateOnDevice();
        } catch (err) {
          stopAudio();
          setError(err instanceof Error ? err.message : 'Offline voice is not available.');
        }
        return;
      }

      setBuffering(true);
      try {
        const url = await fetchAudio(chapterIdx, idx, passages[idx]);
        if (!playingRef.current || token !== playToken.current) return;
        // Prefetch the next passage while this one plays.
        if (passages[idx + 1]) void fetchAudio(chapterIdx, idx + 1, passages[idx + 1]).catch(() => undefined);
        const audio = new Audio(url);
        audio.playbackRate = speedRef.current;
        audioRef.current = audio;
        audio.onended = () => afterPassage(idx, token);
        setBuffering(false);
        await playLoud(audio);
      } catch (err) {
        if (isNetworkError(err)) {
          // Lost connection mid-book: continue with the phone's own voice.
          markBackendUnreachable();
          setPhoneVoice(true);
          try {
            await narrateOnDevice();
            return;
          } catch {
            // fall through
          }
        }
        stopAudio();
        setError(err instanceof Error ? err.message : 'Narration failed.');
      }
    },
    [afterPassage, book, chapterIdx, fetchAudio, onBeforePlay, passages, saveProgress, stopAudio, useDeviceVoice]
  );
  playFromRef.current = playFrom;

  const toggleOffline = async () => {
    if (!book?.gutenbergId) return;
    setSaving(true);
    setError(null);
    try {
      if (isBookOffline(book.gutenbergId)) await removeOfflineBook(book.gutenbergId);
      else await saveBookOffline(book.gutenbergId, book.title, book.author);
      setOfflineBooks(listOfflineBooks());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save this book.');
    } finally {
      setSaving(false);
    }
  };

  // Continue playing automatically after moving to the next chapter.
  useEffect(() => {
    if (autoAdvance && passages.length) {
      setAutoAdvance(false);
      void playFrom(0);
    }
  }, [autoAdvance, passages, playFrom]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = speed;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [speed]);

  // Sleep timer for timed options.
  useEffect(() => {
    if (!sleepAt) return;
    const t = window.setInterval(() => {
      if (Date.now() >= sleepAt) {
        stopAudio();
        setSleepAt(null);
        setSleepMinutes(0);
      }
    }, 5000);
    return () => clearInterval(t);
  }, [sleepAt, stopAudio]);

  const chooseSleep = (minutes: number) => {
    setSleepMinutes(minutes);
    sleepEndOfChapter.current = minutes === -1;
    setSleepAt(minutes > 0 ? Date.now() + minutes * 60_000 : null);
  };

  const togglePlay = () => (playing ? stopAudio() : void playFrom(passageIdx));
  const skip = (delta: number) => {
    const next = passageIdx + delta;
    if (next < 0 || next >= passages.length) return;
    if (playing) void playFrom(next);
    else {
      setPassageIdx(next);
      saveProgress(chapterIdx, next);
    }
  };

  const sleepLeft = sleepAt ? Math.max(0, Math.round((sleepAt - Date.now()) / 60000)) : null;

  // ---------- Library view ----------
  if (!book) {
    return (
      <div className="space-y-4">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void runSearch(query);
          }}
        >
          <label className="relative flex-1">
            <span className="sr-only">Search public-domain books</span>
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search 70,000+ free classics (title or author)"
              className="w-full min-h-[44px] pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
            />
          </label>
          <button
            type="submit"
            className="min-h-[44px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium"
          >
            {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Search'}
          </button>
        </form>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-sm inline-flex items-center gap-1.5"
          >
            <Upload className="w-4 h-4" /> Upload .txt book
          </button>
          <button
            type="button"
            onClick={() => setPasteOpen((v) => !v)}
            className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-sm inline-flex items-center gap-1.5"
          >
            <FileText className="w-4 h-4" /> Paste text
          </button>
          <input ref={fileInput} type="file" accept=".txt,text/plain" hidden onChange={onFile} />
        </div>

        {pasteOpen && (
          <div className="space-y-2">
            <textarea
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              rows={5}
              placeholder="Paste a story, article or chapter for her to read"
              className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
            />
            <button
              type="button"
              disabled={pasteText.trim().length < 20}
              onClick={() => void openLocalText('Pasted text', pasteText)}
              className="min-h-[40px] px-4 rounded-xl bg-indigo-600 disabled:opacity-50 text-white text-sm"
            >
              Read this to me
            </button>
          </div>
        )}

        {error && <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
        {notice && <p className="text-xs text-amber-700 dark:text-amber-400">{notice}</p>}

        {offlineBooks.length > 0 && (
          <section>
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">Saved for offline</h4>
            <div className="flex flex-wrap gap-2">
              {offlineBooks.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => {
                    const bm = bookmarks.find((x) => x.key === `g:${b.id}`);
                    void openGutenberg({ id: b.id, title: b.title, author: b.author }, bm);
                  }}
                  className="min-h-[36px] px-3 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 text-xs inline-flex items-center gap-1.5 max-w-full"
                >
                  <CloudDownload className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{b.title}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {bookmarks.length > 0 && (
          <section>
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">Continue listening</h4>
            <div className="space-y-2">
              {bookmarks.slice(0, 3).map((bm) => (
                <button
                  key={bm.key}
                  type="button"
                  onClick={() => void resumeBookmark(bm)}
                  className="w-full text-left p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-100 dark:border-indigo-900 flex items-center gap-3"
                >
                  <Play className="w-4 h-4 text-indigo-600 shrink-0" />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium truncate">{bm.title}</span>
                    <span className="block text-xs text-slate-500">
                      Chapter {bm.chapter + 1}, passage {bm.passage + 1}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        <section>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
            {query ? 'Results' : 'Popular classics'}
          </h4>
          {loadingBook && (
            <p className="text-sm text-slate-500 flex items-center gap-2 mb-2">
              <Loader2 className="w-4 h-4 animate-spin" /> Opening book...
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {(showAll ? results : results.slice(0, 6)).map((b) => (
              <button
                key={b.id}
                type="button"
                disabled={loadingBook}
                onClick={() => void openGutenberg(b)}
                className="text-left p-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-indigo-400 flex items-start gap-3 min-w-0"
              >
                <BookOpen className="w-4 h-4 mt-0.5 text-indigo-500 shrink-0" />
                <span className="min-w-0">
                  <span className="block text-sm font-medium truncate">{b.title}</span>
                  <span className="block text-xs text-slate-500 truncate">{b.author}</span>
                </span>
              </button>
            ))}
            {!searching && results.length === 0 && (
              <p className="text-sm text-slate-500">No books found. Try another title or author.</p>
            )}
          </div>
          {results.length > 6 && (
            <button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              className="mt-2 min-h-[36px] text-sm text-indigo-600 dark:text-indigo-400"
            >
              {showAll ? 'Show fewer' : `Show all ${results.length} books`}
            </button>
          )}
          <p className="text-[11px] text-slate-400 mt-3">Free public-domain books from Project Gutenberg.</p>
        </section>
      </div>
    );
  }

  // ---------- Player view ----------
  const chapter = book.chapters[chapterIdx];
  const progress = passages.length ? ((passageIdx + 1) / passages.length) * 100 : 0;

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={() => {
          stopAudio();
          setBook(null);
          setBookmarks(readBookmarks());
        }}
        className="text-sm text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-1"
      >
        <ChevronLeft className="w-4 h-4" /> Library
      </button>

      <div>
        <h3 className="font-display font-semibold text-lg leading-tight">{book.title}</h3>
        {book.author && <p className="text-sm text-slate-500">{book.author}</p>}
        <div className="flex flex-wrap gap-2 mt-2">
          {book.gutenbergId && (
            <button
              type="button"
              onClick={() => void toggleOffline()}
              disabled={saving || (!online && !isBookOffline(book.gutenbergId))}
              className="min-h-[36px] px-3 rounded-full border border-slate-200 dark:border-slate-700 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : isBookOffline(book.gutenbergId) ? (
                <CloudOff className="w-3.5 h-3.5" />
              ) : (
                <CloudDownload className="w-3.5 h-3.5" />
              )}
              {isBookOffline(book.gutenbergId) ? 'Remove offline copy' : 'Save for offline'}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              stopAudio();
              setPhoneVoice((v) => !v);
            }}
            disabled={!online}
            aria-pressed={useDeviceVoice}
            className={`min-h-[36px] px-3 rounded-full border text-xs inline-flex items-center gap-1.5 disabled:opacity-80 ${
              useDeviceVoice
                ? 'border-emerald-400 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                : 'border-slate-200 dark:border-slate-700'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            {useDeviceVoice ? (online ? 'Phone voice (offline-ready)' : 'Phone voice (offline)') : `${personaName}'s AI voice`}
          </button>
        </div>
      </div>

      <label className="block">
        <span className="text-xs text-slate-500">Chapter</span>
        <select
          value={chapterIdx}
          onChange={(e) => void openChapter(book, Number(e.target.value))}
          className="mt-1 w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
        >
          {book.chapters.map((c, i) => (
            <option key={i} value={i}>
              {c.title}
            </option>
          ))}
        </select>
      </label>

      <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 max-h-56 overflow-y-auto">
        {passages.length ? (
          <p className="text-[15px] leading-relaxed">{passages[passageIdx]}</p>
        ) : (
          <p className="text-sm text-slate-500 flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading chapter...
          </p>
        )}
      </div>

      <div>
        <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
          <div className="h-full bg-indigo-600 transition-all" style={{ width: `${progress}%` }} />
        </div>
        <p className="text-xs text-slate-500 mt-1">
          {chapter?.title} · passage {passages.length ? passageIdx + 1 : 0} of {passages.length}
        </p>
      </div>

      <div className="flex items-center justify-center gap-4">
        <button
          type="button"
          aria-label="Previous passage"
          onClick={() => skip(-1)}
          className="w-11 h-11 rounded-full border border-slate-200 dark:border-slate-700 grid place-items-center"
        >
          <SkipBack className="w-5 h-5" />
        </button>
        <button
          type="button"
          aria-label={playing ? 'Pause' : 'Play'}
          disabled={!passages.length}
          onClick={togglePlay}
          className="w-16 h-16 rounded-full bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white grid place-items-center"
        >
          {buffering ? (
            <Loader2 className="w-6 h-6 animate-spin" />
          ) : playing ? (
            <Pause className="w-6 h-6" />
          ) : (
            <Play className="w-6 h-6 ml-0.5" />
          )}
        </button>
        <button
          type="button"
          aria-label="Next passage"
          onClick={() => skip(1)}
          className="w-11 h-11 rounded-full border border-slate-200 dark:border-slate-700 grid place-items-center"
        >
          <SkipForward className="w-5 h-5" />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="text-xs text-slate-500">Speed</span>
          <select
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
            className="mt-1 w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          >
            {SPEEDS.map((s) => (
              <option key={s} value={s}>
                {s}x
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-xs text-slate-500 inline-flex items-center gap-1">
            <Timer className="w-3 h-3" /> Sleep timer{sleepLeft !== null ? ` (${sleepLeft} min left)` : ''}
          </span>
          <select
            value={sleepMinutes}
            onChange={(e) => chooseSleep(Number(e.target.value))}
            className="mt-1 w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          >
            {SLEEP_OPTIONS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
    </div>
  );
};
