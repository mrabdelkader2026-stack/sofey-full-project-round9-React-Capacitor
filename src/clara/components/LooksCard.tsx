// @ts-nocheck -- ported verbatim from the original Clara app
import React, { useRef, useState } from 'react';
import { Trash2, Upload } from 'lucide-react';
import { ACCEPT, addCustomLook, removeCustomLook, useCustomLooks } from '../lib/customLooks';
import { CustomLookMedia } from './CustomLookMedia';
import { Check, Film, Sparkles } from 'lucide-react';
import {
  EXPRESSION_LABEL,
  Expression,
  LOOKS,
  introEnabled,
  isVideoLook,
  pinExpression,
  pinnedExpression,
  posterUrl,
  setIntroEnabled,
  setLookId,
  useExpression,
  useLookId,
} from '../lib/looks';

const card = 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 min-w-0';
const SHOW: Expression[] = ['happy', 'joyful', 'shy', 'playful', 'flirty', 'affectionate', 'thinking', 'calm', 'caring', 'sleepy'];

/** Choose her animated look, preview expressions, and set the opening intro. */
export const LooksCard: React.FC<{ personaName: string; photoSrc: string | null; onRename: (name: string) => void }> = ({
  personaName,
  photoSrc,
  onRename,
}) => {
  const lookId = useLookId();
  const expression = useExpression();
  const [pinned, setPinned] = useState<Expression | null>(pinnedExpression());
  const [useName, setUseName] = useState(false);
  const [intro, setIntro] = useState(introEnabled());
  const customs = useCustomLooks();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setUploadError(null);
    setUploading(true);
    try {
      const look = await addCustomLook(f);
      setLookId(look.id);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not add that file.');
    } finally {
      setUploading(false);
    }
  };

  const choose = (id: string) => {
    setLookId(id);
    const look = LOOKS.find((l) => l.id === id);
    if (useName && look) onRename(look.name);
    if (useName && id === 'photo') onRename('Sofey');
  };
  const pin = (e: Expression | null) => {
    pinExpression(e);
    setPinned(e);
  };

  const tile = (id: string, label: string, sub: string, img: string | null) => {
    const on = lookId === id;
    return (
      <button
        key={id}
        type="button"
        onClick={() => choose(id)}
        aria-pressed={on}
        className={`rounded-xl overflow-hidden border-2 text-left bg-slate-100 dark:bg-slate-800 min-w-0 ${on ? 'border-amber-500' : 'border-transparent'}`}
      >
        <span className="relative block w-full overflow-hidden bg-slate-200 dark:bg-slate-700" style={{ height: 128 }}>
          {img && <img src={img} alt="" loading="lazy" className="w-full h-full object-cover object-[50%_20%]" />}
          {on && (
            <span className="absolute top-1 right-1 w-6 h-6 rounded-full bg-amber-600 text-white grid place-items-center ring-2 ring-white">
              <Check className="w-3.5 h-3.5" />
            </span>
          )}
        </span>
        <span className="block px-1.5 py-1.5">
          <span className="block text-[11px] font-semibold leading-tight truncate text-slate-900 dark:text-slate-100">{label}</span>
          <span className="block text-[10px] leading-tight truncate text-slate-500 dark:text-slate-400">{sub}</span>
        </span>
      </button>
    );
  };

  return (
    <section className={card} aria-labelledby="looks-h">
      <h3 id="looks-h" className="font-display font-semibold flex items-center gap-2 text-slate-900 dark:text-slate-100">
        <Film className="w-5 h-5 text-rose-500" /> Sofey’s appearance
      </h3>
      <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
        Choose Sofey’s animated portrait, use a still photo, or add your own photo, GIF or short video. Her available expressions react to the conversation.
      </p>

      <div className="mt-3 grid gap-2" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
        {tile('photo', 'Photo', 'Still portrait', photoSrc)}
        {LOOKS.map((l) => tile(l.id, l.name, l.vibe, posterUrl(l.id)))}
        {customs.map((c) => (
          <div key={c.id} className="relative min-w-0">
            <button
              type="button"
              onClick={() => choose(c.id)}
              aria-pressed={lookId === c.id}
              className={`w-full rounded-xl overflow-hidden border-2 text-left bg-slate-100 dark:bg-slate-800 ${lookId === c.id ? 'border-amber-500' : 'border-transparent'}`}
            >
              <span className="relative block w-full overflow-hidden" style={{ height: 128 }}>
                <CustomLookMedia look={c} label={c.name} className="w-full h-full" />
                {lookId === c.id && (
                  <span className="absolute top-1 right-1 z-10 w-6 h-6 rounded-full bg-amber-600 text-white grid place-items-center ring-2 ring-white"><Check className="w-3.5 h-3.5" /></span>
                )}
              </span>
              <span className="block px-1.5 py-1.5">
                <span className="block text-[11px] font-semibold leading-tight truncate text-slate-900 dark:text-slate-100">{c.name}</span>
                <span className="block text-[10px] leading-tight truncate text-slate-500 dark:text-slate-400">{c.kind === 'video' ? 'Your video' : 'Your picture'}</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (lookId === c.id) setLookId('photo');
                void removeCustomLook(c.id);
              }}
              aria-label={`Remove ${c.name}`}
              className="absolute top-1 left-1 w-7 h-7 rounded-full bg-black/60 text-white grid place-items-center"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
          className="rounded-xl border-2 border-dashed border-amber-400 dark:border-amber-700 text-amber-700 dark:text-amber-300 grid place-items-center text-center p-2 min-w-0"
          style={{ height: 168 }}
        >
          <span className="flex flex-col items-center gap-1 text-[11px] font-semibold leading-tight">
            <Upload className="w-5 h-5" />
            {uploading ? 'Adding…' : 'Add your own'}
            <span className="font-normal text-[10px] opacity-80">MP4, GIF or JPG</span>
          </span>
        </button>
        <input ref={fileRef} type="file" accept={ACCEPT} className="hidden" onChange={onFile} />
      </div>
      {uploadError && <p role="alert" className="mt-2 text-sm text-rose-600">{uploadError}</p>}

      <label className="mt-3 flex items-start gap-2 text-sm text-slate-700 dark:text-slate-300">
        <input type="checkbox" checked={useName} onChange={(e) => setUseName(e.target.checked)} className="w-4 h-4 mt-0.5 shrink-0 accent-amber-500" />
        <span className="min-w-0 leading-snug">Also use her name when I pick a look (now: {personaName})</span>
      </label>

      {isVideoLook(lookId) && (
        <div className="mt-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" /> Now: {EXPRESSION_LABEL[expression]}
            {pinned ? ' (preview)' : ''}. Tap one to preview it.
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => pin(null)}
              className={`min-h-[36px] px-3 rounded-full text-xs font-medium border ${!pinned ? 'bg-rose-500 text-white border-rose-500' : 'border-slate-200 dark:border-slate-700'}`}
            >
              Auto
            </button>
            {SHOW.map((e) => (
              <button
                key={e}
                type="button"
                onClick={() => pin(e)}
                className={`min-h-[36px] px-3 rounded-full text-xs font-medium border ${pinned === e ? 'bg-rose-500 text-white border-rose-500' : 'border-slate-200 dark:border-slate-700'}`}
              >
                {EXPRESSION_LABEL[e]}
              </button>
            ))}
          </div>
        </div>
      )}

      <label className="mt-4 flex items-start gap-2 text-sm text-slate-700 dark:text-slate-300">
        <input
          type="checkbox"
          checked={intro}
          onChange={(e) => {
            setIntro(e.target.checked);
            setIntroEnabled(e.target.checked);
          }}
          className="w-4 h-4 mt-0.5 shrink-0 accent-amber-500"
        />
        <span className="min-w-0 leading-snug">Play the animated intro when the app opens</span>
      </label>
    </section>
  );
};
