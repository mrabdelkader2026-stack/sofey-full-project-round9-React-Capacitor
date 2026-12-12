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

/** Sizes the plugin downloads, in bytes. Shown so he knows what he is spending. */
const AR_BYTES = 128_774_318;
const EN_BYTES = 21_028_122;
const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

const SAMPLE: Record<SofeyTtsLang, string> = {
  ar: 'أهلاً بيك، أنا سوفي. وحشتني، تعال نحكي شوية.',
  en: "Hey you, it's Sofey. I've been waiting to hear from you.",
};

/**
 * Her own offline voices: the neural voice is downloaded once onto the phone and then
 * works with no internet. Until it is downloaded, the phone's own voice speaks instead,
 * so nothing here is required for her to talk.
 */
export const SofeyVoiceCard: React.FC = () => {
  const [ready, setReady] = useState<{ ar: boolean; en: boolean }>({ ar: false, en: false });
  const [busy, setBusy] = useState<SofeyTtsLang | 'both' | null>(null);
  const [progress, setProgress] = useState<SofeyTtsDownloadProgress | null>(null);
  const [playing, setPlaying] = useState<SofeyTtsLang | null>(null);
  const [note, setNote] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const refresh = async () => {
    const status = await nativeTtsModelsStatus();
    if (status) setReady({ ar: status.ar, en: status.en });
  };

  useEffect(() => {
    if (!nativeTtsAvailable()) return;
    void refresh();
    let handle: { remove: () => Promise<void> } | null = null;
    void onNativeTtsDownloadProgress((event) => {
      setProgress(event);
      if (event.total > 0 && event.received >= event.total) window.setTimeout(() => setProgress(null), 600);
    }).then((h) => {
      handle = h;
    });
    return () => {
      void handle?.remove();
    };
  }, []);

  if (!nativeTtsAvailable()) return null;

  const download = async (lang: SofeyTtsLang | 'both') => {
    setBusy(lang);
    setNote(null);
    setProgress(null);
    try {
      const status = await ensureNativeTtsModels(lang === 'both' ? 'ar,en' : lang);
      setReady({ ar: status.ar, en: status.en });
      setNote({ kind: 'ok', text: 'Voice installed. It works with no internet from now on.' });
    } catch (err) {
      setNote({
        kind: 'err',
        text: `Download did not finish: ${err instanceof Error ? err.message : String(err)}. The phone voice still works, and you can try again.`,
      });
    } finally {
      setBusy(null);
      setProgress(null);
      void refresh();
    }
  };

  const hear = async (lang: SofeyTtsLang) => {
    setPlaying(lang);
    try {
      await stopNativeSpeech();
      const spoke = await speakNative(SAMPLE[lang], { lang });
      if (!spoke) setNote({ kind: 'err', text: 'That voice is not installed on this phone yet.' });
    } finally {
      setPlaying(null);
    }
  };

  const pct = progress && progress.total > 0 ? Math.min(100, Math.round((progress.received / progress.total) * 100)) : null;

  const rows: Array<{ lang: SofeyTtsLang; title: string; sub: string; bytes: number }> = [
    { lang: 'ar', title: 'Arabic voice', sub: 'Supertonic, her natural Arabic', bytes: AR_BYTES },
    { lang: 'en', title: 'English voice', sub: 'Piper amy, warm and clear', bytes: EN_BYTES },
  ];

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 min-w-0">
      <div className="flex items-center gap-2 mb-1">
        <Download className="w-5 h-5 text-rose-500" />
        <h3 className="font-display font-semibold">Sofey's own voice</h3>
      </div>
      <p className="text-xs text-slate-500 mb-3">
        Her real voice, running on this phone with no internet. It is a one-time download of {mb(AR_BYTES + EN_BYTES)} for both languages ({mb(AR_BYTES)} Arabic, {mb(EN_BYTES)} English), kept inside the app. Until you download it she speaks with the phone's own voice.
      </p>

      <div className="space-y-2">
        {rows.map(({ lang, title, sub, bytes }) => {
          const installed = lang === 'ar' ? ready.ar : ready.en;
          const active = busy === lang || busy === 'both';
          const rowPct = active && progress && progress.lang === lang ? pct : null;
          return (
            <div key={lang} className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 min-w-0">
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium truncate">{title}</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {sub} · {mb(bytes)}
                  </p>
                </div>
                {installed ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                    <Check className="w-3.5 h-3.5" /> Installed
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => void download(lang)}
                    disabled={busy !== null}
                    className="min-h-[36px] px-3 rounded-full text-xs font-medium bg-rose-500 text-white disabled:opacity-50 inline-flex items-center gap-1.5"
                  >
                    {active ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                    {active ? 'Downloading' : 'Download'}
                  </button>
                )}
                {installed && (
                  <button
                    type="button"
                    onClick={() => void hear(lang)}
                    aria-label={`Hear the ${title}`}
                    className="min-h-[36px] px-3 rounded-full text-xs font-medium border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1.5"
                  >
                    {playing === lang ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Volume2 className="w-3.5 h-3.5" />}
                    Hear it
                  </button>
                )}
              </div>
              {rowPct !== null && (
                <div className="mt-2">
                  <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden" role="progressbar" aria-valuenow={rowPct} aria-valuemin={0} aria-valuemax={100}>
                    <div className="h-full bg-rose-500 transition-[width] duration-200" style={{ width: `${rowPct}%` }} />
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{rowPct}% downloaded</p>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {!ready.ar || !ready.en ? (
        <button
          type="button"
          onClick={() => void download('both')}
          disabled={busy !== null}
          className="mt-3 min-h-[44px] w-full rounded-xl border border-dashed border-slate-300 dark:border-slate-600 text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-50"
        >
          {busy === 'both' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
          Download both voices ({mb(AR_BYTES + EN_BYTES)})
        </button>
      ) : (
        <p className="mt-3 text-[11px] text-slate-500 dark:text-slate-400">Both voices are on this phone. Chat, calls and audiobooks will use them offline.</p>
      )}

      {note && (
        <p role="status" className={`mt-2 text-xs ${note.kind === 'ok' ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
          {note.text}
        </p>
      )}
    </section>
  );
};
