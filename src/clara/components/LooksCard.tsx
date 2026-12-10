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
        className={`relative text-left rounded-2xl overflow-hidden border-2 ${on ? 'border-transparent sofey-selected' : 'border-transparent'} bg-slate-100 dark:bg-slate-800 min-w-0`}
      >
        <div className="aspect-[3/4] w-full bg-slate-200 dark:bg-slate-700">
          {img && <img src={img} alt="" loading="lazy" className="w-full h-full object-cover object-[50%_20%]" />}
        </div>
        <div className="absolute inset-x-0 bottom-0 p-1.5 bg-gradient-to-t from-black/75 to-transparent text-white">
          <p className="text-xs font-semibold leading-tight truncate">{label}</p>
          <p className="text-[10px] leading-tight opacity-85 truncate">{sub}</p>
        </div>
        {on && (
          <span className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-amber-600 text-white grid place-items-center ring-2 ring-white">
            <Check className="w-3.5 h-3.5" />
          </span>
        )}
      </button>
    );
  };

  return (
    <section className={card} aria-labelledby="looks-h">
      <h3 id="looks-h" className="font-display font-semibold flex items-center gap-2 text-slate-900 dark:text-slate-100">
        <Film className="w-5 h-5 text-rose-500" /> Sofey’s appearance
      </h3>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
        Choose Sofey’s animated portrait, use a still photo, or add your own photo, GIF or short video. Her available expressions react to the conversation.
      </p>

      <div className="mt-3 grid grid-cols-4 gap-2">
        {tile('photo', 'Photo', 'Still portrait', photoSrc)}
        {LOOKS.map((l) => tile(l.id, l.name, l.vibe, posterUrl(l.id)))}
        {customs.map((c) => (
          <div key={c.id} className="relative min-w-0">
            <button
              type="button"
              onClick={() => choose(c.id)}
              aria-pressed={lookId === c.id}
              className={`relative w-full text-left rounded-2xl overflow-hidden border-2 ${lookId === c.id ? 'border-transparent sofey-selected' : 'border-transparent'} bg-slate-100 dark:bg-slate-800`}
            >
              {lookId === c.id && (
                <span className="absolute top-1.5 right-1.5 z-10 w-6 h-6 rounded-full bg-amber-600 text-white grid place-items-center ring-2 ring-white"><Check className="w-3.5 h-3.5" /></span>
              )}
              <div className="aspect-[3/4] w-full">
                <CustomLookMedia look={c} label={c.name} className="w-full h-full" />
              </div>
              <div className="absolute inset-x-0 bottom-0 p-1.5 bg-gradient-to-t from-black/75 to-transparent text-white">
                <p className="text-xs font-semibold leading-tight truncate">{c.name}</p>
                <p className="text-[10px] leading-tight opacity-85 truncate">{c.kind === 'video' ? 'Your video' : 'Your picture'}</p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => {
                if (lookId === c.id) setLookId('photo');
                void removeCustomLook(c.id);
              }}
              aria-label={`Remove ${c.name}`}
              className="absolute top-1.5 left-1.5 w-7 h-7 rounded-full bg-black/60 text-white grid place-items-center"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
          className="aspect-[3/4] rounded-2xl border-2 border-dashed border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-300 grid place-items-center text-center p-2 min-w-0"
        >
          <span className="flex flex-col items-center gap-1 text-xs font-semibold">
            <Upload className="w-5 h-5" />
            {uploading ? 'Adding…' : 'Add your own'}
            <span className="font-normal text-[10px] opacity-80">MP4, GIF or JPG</span>
          </span>
        </button>
        <input ref={fileRef} type="file" accept={ACCEPT} className="hidden" onChange={onFile} />
      </div>
      {uploadError && <p role="alert" className="mt-2 text-sm text-rose-600">{uploadError}</p>}

      <label className="mt-3 flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
        <input type="checkbox" checked={useName} onChange={(e) => setUseName(e.target.checked)} className="w-4 h-4 accent-rose-500" />
        Also use her name when I pick a look (now: {personaName})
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

      <label className="mt-4 flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
        <input
          type="checkbox"
          checked={intro}
          onChange={(e) => {
            setIntro(e.target.checked);
            setIntroEnabled(e.target.checked);
          }}
          className="w-4 h-4 accent-rose-500"
        />
        Play the animated intro when the app opens
      </label>
    </section>
  );
};
