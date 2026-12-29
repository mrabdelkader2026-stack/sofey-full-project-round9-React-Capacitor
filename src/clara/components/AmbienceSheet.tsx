// @ts-nocheck -- ported verbatim from the original Clara app
import React, { useRef, useState } from 'react';
import { Check, Lock, Play, Plus, Sparkles, X } from 'lucide-react';
import {
  FEATURED_BACKGROUNDS,
  saveBackgroundId,
  useStageBackgroundId,
} from '../lib/stageBackground';
import { ACCEPT, addCustomLook, useCustomLooks } from '../lib/customLooks';

type AmbienceTab = 'featured' | 'uploads' | 'local';

/**
 * Background & Ambience sheet (reference screen 3). Featured scenes are
 * bundled media; My Uploads / Local Only are the user's own files, kept in
 * IndexedDB by customLooks and never uploaded. Selecting a tile changes
 * the Living Stage + call background immediately and persists the choice.
 */
export const AmbienceSheet: React.FC<{ open: boolean; onClose: () => void }> = ({
  open,
  onClose,
}) => {
  const [tab, setTab] = useState<AmbienceTab>('featured');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const selected = useStageBackgroundId();
  const customs = useCustomLooks();
  const fileRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const pick = (id: string) => {
    saveBackgroundId(id);
  };

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const look = await addCustomLook(file);
      saveBackgroundId(look.id);
      setTab('uploads');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not import that file.');
    } finally {
      setBusy(false);
    }
  };

  const tile = (
    id: string,
    label: string,
    poster: string | undefined,
    video: string | undefined,
    badge?: string,
  ) => {
    const on = selected === id;
    return (
      <button
        key={id}
        type="button"
        onClick={() => pick(id)}
        aria-pressed={on}
        aria-label={`Background: ${label}${on ? ' (selected)' : ''}`}
        className={`sofey-ambience-tile ${on ? 'sofey-ambience-tile-on' : ''}`}
      >
        <span className="sofey-ambience-thumb">
          {poster ? (
            <img src={poster} alt="" width={270} height={180} loading="lazy" decoding="async" />
          ) : video ? (
            <video src={video} muted playsInline preload="metadata" />
          ) : null}
          <span className="sofey-ambience-play" aria-hidden="true">
            <Play className="w-3.5 h-3.5" />
          </span>
          {badge && <span className="sofey-ambience-badge">{badge}</span>}
          {on && (
            <span className="sofey-ambience-check" aria-hidden="true">
              <Check className="w-4 h-4" />
            </span>
          )}
        </span>
        <span className="sofey-ambience-label">
          <span className="truncate">{label}</span>
          <span className={`sofey-ambience-dot ${on ? 'sofey-ambience-dot-on' : ''}`} aria-hidden="true" />
        </span>
      </button>
    );
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-[#0B1026]/70"
      role="dialog"
      aria-modal="true"
      aria-label="Background and ambience"
      onClick={onClose}
    >
      <div
        className="sofey-ambience-sheet w-full max-w-md max-h-[92%] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] bg-white text-slate-900 px-4 pt-4 pb-[max(20px,env(safe-area-inset-bottom))]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <h3 className="flex items-center gap-2 text-base font-display font-bold">
            <Sparkles className="w-5 h-5 text-[#2563EB]" aria-hidden="true" />
            Background &amp; Ambience
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close background and ambience"
            className="sofey-press grid h-11 w-11 place-items-center rounded-full bg-slate-100 text-slate-700"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-3 flex items-center gap-1.5" role="tablist" aria-label="Background source">
          {(
            [
              { id: 'featured', label: 'Featured' },
              { id: 'uploads', label: 'My Uploads' },
              { id: 'local', label: 'Local Only' },
            ] as Array<{ id: AmbienceTab; label: string }>
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`min-h-[40px] px-3.5 rounded-full text-[13px] font-semibold inline-flex items-center gap-1 ${
                tab === t.id ? 'bg-[#DBEAFE] text-[#1D4ED8]' : 'text-slate-500'
              }`}
            >
              {t.label}
              {t.id === 'local' && <Lock className="w-3.5 h-3.5" aria-hidden="true" />}
            </button>
          ))}
        </div>

        {tab === 'featured' && (
          <div className="mt-3 grid grid-cols-2 gap-3">
            {FEATURED_BACKGROUNDS.map((b) => tile(b.id, b.label, b.poster, b.video))}
          </div>
        )}

        {tab !== 'featured' && (
          <>
            {customs.length === 0 ? (
              <p className="mt-4 rounded-2xl bg-slate-50 border border-slate-200 px-4 py-5 text-center text-sm text-slate-500">
                No uploads yet. Import a video and it stays on this device only.
              </p>
            ) : (
              <div className="mt-3 grid grid-cols-2 gap-3">
                {customs.map((c) =>
                  tile(
                    c.id,
                    c.name || 'My Video',
                    c.kind === 'image' ? c.url : undefined,
                    c.kind === 'video' ? c.url : undefined,
                    tab === 'local' ? 'Local only' : undefined,
                  ),
                )}
              </div>
            )}
            {tab === 'local' && (
              <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-500">
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                Stored in this device&apos;s local storage. Never uploaded.
              </p>
            )}
          </>
        )}

        {error && (
          <p role="alert" className="mt-3 rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
            {error}
          </p>
        )}

        <button
          type="button"
          disabled={busy}
          onClick={() => fileRef.current?.click()}
          className="sofey-press mt-4 w-full min-h-[64px] rounded-2xl border border-[#BFDBFE] bg-[#EFF6FF] px-4 py-3 text-start flex items-center gap-3 disabled:opacity-60"
        >
          <Plus className="w-6 h-6 text-[#2563EB] shrink-0" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block text-sm font-bold text-[#1D4ED8]">
              {busy ? 'Importing…' : 'Import Video (MP4)'}
            </span>
            <span className="block text-xs text-slate-500">From your device storage</span>
          </span>
        </button>
        <input
          ref={fileRef}
          type="file"
          accept={ACCEPT}
          className="sr-only"
          aria-label="Import background video"
          onChange={(e) => {
            void importFile(e.target.files?.[0]);
            e.currentTarget.value = '';
          }}
        />
      </div>
    </div>
  );
};
