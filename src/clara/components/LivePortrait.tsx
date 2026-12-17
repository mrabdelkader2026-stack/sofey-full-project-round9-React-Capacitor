// @ts-nocheck -- ported verbatim from the original Clara app
import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus, X } from 'lucide-react';
import { partOfDay } from '../lib/rhythm';
import { resizePhoto } from '../lib/story';
import { EXPRESSION_LABEL, isVideoLook, useExpression, useLookId } from '../lib/looks';
import { IDLE_STILL, PART_SLOT } from '../lib/sofeyMedia';
import { SofeyFace } from './SofeyFace';
import { CustomLookMedia } from './CustomLookMedia';
import { isCustomLook, useCustomLooks } from '../lib/customLooks';

/**
 * A "living" portrait: gentle breathing and sway, natural blinks (a soft
 * eyelid shade), a speaking glow and voice bars while she talks, and a scene
 * that follows the time of day and her mood. You can also give her a
 * different photo (outfit) for morning, day, evening and night.
 */
const SCENES = {
  morning: 'from-amber-200 via-rose-100 to-sky-100',
  day: 'from-sky-200 via-white to-rose-100',
  evening: 'from-orange-300 via-rose-300 to-purple-300',
  night: 'from-indigo-900 via-purple-900 to-slate-900',
} as const;
const MOOD_TINT: Record<string, string> = {
  Cheerful: 'rgba(251,191,36,0.18)',
  Dreamy: 'rgba(196,181,253,0.22)',
  Playful: 'rgba(244,114,182,0.18)',
  Cozy: 'rgba(251,146,60,0.18)',
  Curious: 'rgba(56,189,248,0.16)',
  Affectionate: 'rgba(244,63,94,0.2)',
  Energetic: 'rgba(52,211,153,0.16)',
};
const OUTFIT_KEY = 'clara_outfits_v1';
type Part = keyof typeof SCENES;

export function loadOutfits(): Partial<Record<Part, string>> {
  try {
    return JSON.parse(localStorage.getItem(OUTFIT_KEY) || '{}');
  } catch {
    return {};
  }
}

interface Props {
  src: string | null;
  name: string;
  speaking: boolean;
  mood: string;
  size?: 'sm' | 'lg';
  editable?: boolean;
}

export const LivePortrait: React.FC<Props> = ({ src, name, speaking, mood, size = 'lg', editable = false }) => {
  const [part, setPart] = useState<Part>(partOfDay());
  const [blink, setBlink] = useState(false);
  const [outfits, setOutfits] = useState(loadOutfits);
  const [editing, setEditing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [target, setTarget] = useState<Part>('morning');

  useEffect(() => {
    const t = setInterval(() => setPart(partOfDay()), 60_000);
    let alive = true;
    const loopBlink = () => {
      if (!alive) return;
      setBlink(true);
      setTimeout(() => setBlink(false), 140);
      setTimeout(loopBlink, 2600 + Math.random() * 3800);
    };
    const first = setTimeout(loopBlink, 1800);
    return () => {
      alive = false;
      clearInterval(t);
      clearTimeout(first);
    };
  }, []);

  const lookId = useLookId();
  const customs = useCustomLooks();
  const custom = isCustomLook(lookId) ? customs.find((l) => l.id === lookId) : undefined;
  // Her scene follows the part of the day from the approved clips. A photo he
  // picked for that part of the day still wins over the bundled clip.
  const mapped = !custom && lookId === 'sofey' && !outfits[part];
  const video = mapped || isVideoLook(lookId) || !!custom;
  const expression = useExpression();
  const dim = size === 'lg' ? 'w-full aspect-[4/5] max-h-[420px]' : 'w-20 h-24';

  const pick = (p: Part) => {
    setTarget(p);
    fileRef.current?.click();
  };
  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const url = await resizePhoto(f, 700);
    const next = { ...outfits, [target]: url };
    setOutfits(next);
    localStorage.setItem(OUTFIT_KEY, JSON.stringify(next));
  };
  const clear = (p: Part) => {
    const next = { ...outfits };
    delete next[p];
    setOutfits(next);
    localStorage.setItem(OUTFIT_KEY, JSON.stringify(next));
  };

  return (
    <div className="min-w-0">
      <div
        className={`relative ${dim} mx-auto rounded-3xl overflow-hidden bg-gradient-to-br ${SCENES[part]} ${speaking ? 'clara-speaking clara-float' : 'clara-float-wide'}`}
        data-part={part}
        aria-label={`${name}, ${part} scene${speaking ? ', speaking' : ''}`}
      >
        {custom ? (
          <CustomLookMedia look={custom} label={`${name} portrait`} className="absolute inset-0 w-full h-full" />
        ) : mapped ? (
          <SofeyFace slot={PART_SLOT[part]} label={`${name}, ${part}`} sizeClass="absolute inset-0 w-full h-full" poster={IDLE_STILL} />
        ) : src ? (
          <img
            src={src}
            alt={`${name} portrait`}
            className="clara-breathe absolute inset-0 w-full h-full object-cover"
            referrerPolicy="no-referrer"
          />
        ) : (
          <div className="absolute inset-0 grid place-items-center text-5xl font-display text-white/80">{name.slice(0, 1)}</div>
        )}
        {/* soft light that follows the time of day */}
        <div className={`absolute inset-0 pointer-events-none mix-blend-soft-light bg-gradient-to-t ${SCENES[part]} ${video ? 'opacity-20' : 'opacity-40'}`} />
        {!video && <div className="absolute inset-0 pointer-events-none" style={{ background: MOOD_TINT[mood] || 'transparent' }} />}
        {/* blink: a quick soft shade across the eye line (the videos blink for real) */}
        {!video && <div
          className="absolute inset-x-0 pointer-events-none transition-opacity duration-75"
          style={{ top: '30%', height: '9%', background: 'linear-gradient(transparent, rgba(60,30,40,0.35), transparent)', opacity: blink ? 1 : 0 }}
        />}
        {part === 'night' && <div className="absolute inset-0 pointer-events-none clara-stars" />}
        {speaking && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-end gap-1 h-6 px-3 py-1 rounded-full bg-black/35 backdrop-blur">
            {[0, 1, 2, 3, 4].map((i) => (
              <span key={i} className="clara-bar w-1 rounded-full bg-white" style={{ animationDelay: `${i * 0.11}s` }} />
            ))}
          </div>
        )}
        {size === 'lg' && (
          <div className="absolute top-3 left-3 text-[11px] px-2 py-0.5 rounded-full bg-black/35 text-white backdrop-blur capitalize">
            {part} · {video ? EXPRESSION_LABEL[expression] : mood}
          </div>
        )}
      </div>
      {editable && (
        <div className="mt-2 text-center">
          <button type="button" onClick={() => setEditing((v) => !v)} className="text-xs text-rose-600 dark:text-rose-300 underline">
            {editing ? 'Done' : 'Change her outfit for each time of day'}
          </button>
          {editing && (
            <div className="mt-2 grid grid-cols-4 gap-2">
              {(Object.keys(SCENES) as Part[]).map((p) => (
                <div key={p} className="text-[11px] capitalize">
                  <button
                    type="button"
                    onClick={() => pick(p)}
                    className={`relative w-full aspect-square rounded-xl overflow-hidden border ${p === part ? 'border-rose-500' : 'border-slate-200 dark:border-slate-700'} bg-gradient-to-br ${SCENES[p]} grid place-items-center`}
                    aria-label={`Choose ${p} photo`}
                  >
                    {outfits[p] ? <img src={outfits[p]} alt="" className="absolute inset-0 w-full h-full object-cover" /> : <ImagePlus className="w-4 h-4 text-slate-700" />}
                  </button>
                  <span className="inline-flex items-center gap-0.5">
                    {p}
                    {outfits[p] && (
                      <button type="button" onClick={() => clear(p)} aria-label={`Remove ${p} photo`}>
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </span>
                </div>
              ))}
            </div>
          )}
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onFile} />
        </div>
      )}
    </div>
  );
};
