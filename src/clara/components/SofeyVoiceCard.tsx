import React, { useEffect, useState } from 'react';
import { Check, Download, Loader2, Volume2 } from 'lucide-react';
import {
  ensureNativeTtsModels,
  nativeTtsAvailable,
  nativeTtsModelsStatus,
  onNativeTtsDownloadProgress,
  speakNative,
  stopNativeSpeech,
  type SofeyTtsDownloadProgress,
  type SofeyTtsLang,
} from '../lib/nativeTts';

/** Compressed model size in decimal MB, rounded to one decimal. */
const DOWNLOAD_SIZE = `${(128_774_318 / 1_000_000).toFixed(1)} MB`;

const SAMPLE: Record<SofeyTtsLang, string> = {
  ar: 'أهلاً بيك، أنا سوفي. وحشتني، تعال نحكي شوية.',
  en: "Hey you, it's Sofey. I've been waiting to hear from you.",
};

/**
 * Her own offline voice: the neural voice is downloaded once onto the phone and then
 * works with no internet. Until it is downloaded, the phone's own voice speaks instead,
 * so nothing here is required for her to talk.
 */
export const SofeyVoiceCard: React.FC = () => {
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<SofeyTtsDownloadProgress | null>(null);
  const [playing, setPlaying] = useState<SofeyTtsLang | null>(null);
  const [note, setNote] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const refresh = async () => {
    const status = await nativeTtsModelsStatus();
    if (status) setReady(status.ar && status.en);
  };

  useEffect(() => {
    if (!nativeTtsAvailable()) return;
    void refresh();
    let cancelled = false;
    let handle: { remove: () => Promise<void> } | null = null;
    void onNativeTtsDownloadProgress((event) => {
      setProgress(event);
    }).then((h) => {
      if (cancelled) void h?.remove();
      else handle = h;
    });
    return () => {
      cancelled = true;
      void handle?.remove();
    };
  }, []);

  if (!nativeTtsAvailable()) return null;

  const download = async () => {
    setBusy(true);
    setNote(null);
    setProgress(null);
    try {
      const status = await ensureNativeTtsModels();
      setReady(status.ar && status.en);
      if (!status.ar || !status.en) throw new Error('The voice is not ready');
      setNote({ kind: 'ok', text: 'Voice installed. It works with no internet from now on.' });
    } catch (err) {
      setNote({
        kind: 'err',
        text: `Download did not finish: ${err instanceof Error ? err.message : String(err)}. The phone voice still works, and you can try again.`,
      });
    } finally {
      setBusy(false);
      setProgress(null);
      void refresh();
    }
  };

  const hear = async (lang: SofeyTtsLang) => {
    setPlaying(lang);
    setNote(null);
    try {
      await stopNativeSpeech();
      const spoke = await speakNative(SAMPLE[lang], { lang });
      if (!spoke) setNote({ kind: 'err', text: 'Could not play the voice sample. Try again.' });
    } finally {
      setPlaying(null);
    }
  };

  const pct = busy && progress && progress.total > 0 ? Math.min(100, Math.round((progress.received / progress.total) * 100)) : null;

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 min-w-0">
      <div className="flex items-center gap-2 mb-1">
        <Download className="w-5 h-5 text-rose-500" />
        <h3 className="font-display font-semibold">Sofey's own voice</h3>
      </div>
      <p className="text-xs text-slate-500 mb-3">
        Arabic and English both use Sofey's own voice offline. Download it once ({DOWNLOAD_SIZE}). Until then, Sofey uses your phone's voice.
      </p>

      <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">Arabic &amp; English</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">One offline voice</p>
          </div>
          {ready ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
              <Check className="w-3.5 h-3.5" /> Installed
            </span>
          ) : (
            <button
              type="button"
              onClick={() => void download()}
              disabled={busy}
              className="min-h-[36px] px-3 rounded-full text-xs font-medium bg-rose-500 text-white disabled:opacity-50 inline-flex items-center gap-1.5"
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              {busy ? 'Downloading' : 'Download'}
            </button>
          )}
        </div>
        {pct !== null && (
          <div className="mt-2">
            <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden" role="progressbar" aria-label="Voice download" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full bg-rose-500 transition-[width] duration-200" style={{ width: `${pct}%` }} />
            </div>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{pct === 100 ? 'Installing voice…' : `${pct}% downloaded`}</p>
          </div>
        )}
        {ready && (
          <div className="mt-2 flex flex-wrap gap-2">
            {(['ar', 'en'] as const).map((lang) => (
              <button
                key={lang}
                type="button"
                onClick={() => void hear(lang)}
                disabled={playing !== null}
                className="min-h-[36px] px-3 rounded-full text-xs font-medium border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {playing === lang ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Volume2 className="w-3.5 h-3.5" />}
                Hear {lang === 'ar' ? 'Arabic' : 'English'}
              </button>
            ))}
          </div>
        )}
      </div>

      {note && (
        <p role="status" className={`mt-2 text-xs ${note.kind === 'ok' ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
          {note.text}
        </p>
      )}
    </section>
  );
};
