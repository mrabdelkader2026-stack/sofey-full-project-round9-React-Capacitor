// @ts-nocheck -- ported verbatim from the original Clara app
import React, { useEffect, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { VoiceBoost, getVoiceBoost, mediaVolume, raiseMediaVolume, setVoiceBoost, toMediaSpeaker } from '../lib/audioOut';

const OPTS: { id: VoiceBoost; label: string; sub: string }[] = [
  { id: 'normal', label: 'Normal', sub: 'As recorded' },
  { id: 'loud', label: 'Loud', sub: 'Recommended' },
  { id: 'max', label: 'Max', sub: 'Noisy rooms' },
];

/** Voice loudness: boost level, speaker reset and media-volume check. */
export const VoiceLoudnessCard: React.FC = () => {
  const [boost, setBoost] = useState<VoiceBoost>(getVoiceBoost());
  const [media, setMedia] = useState<number | null>(null);
  const check = () => void mediaVolume().then(setMedia);
  useEffect(check, []);

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 min-w-0" aria-labelledby="loud-h">
      <h3 id="loud-h" className="font-display font-semibold flex items-center gap-2 text-slate-900 dark:text-slate-100">
        <Volume2 className="w-5 h-5 text-rose-500" /> Voice loudness
      </h3>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Makes her voice louder on the phone speaker without distortion.</p>
      <div className="mt-3 grid grid-cols-3 gap-2" role="radiogroup" aria-label="Voice boost">
        {OPTS.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={boost === o.id}
            onClick={() => {
              setBoost(o.id);
              setVoiceBoost(o.id);
            }}
            className={`min-h-[52px] rounded-xl border text-left px-3 py-2 ${boost === o.id ? 'border-rose-500 bg-rose-50 dark:bg-rose-500/10' : 'border-slate-200 dark:border-slate-700'}`}
          >
            <span className="block text-sm font-semibold">{o.label}</span>
            <span className="block text-[11px] text-slate-500 dark:text-slate-400">{o.sub}</span>
          </button>
        ))}
      </div>
      {media !== null && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span className={media < 0.4 ? 'text-amber-600 dark:text-amber-400 font-medium' : 'text-slate-600 dark:text-slate-400'}>
            Phone media volume: {Math.round(media * 100)}%{media < 0.4 ? ' (low)' : ''}
          </span>
          <button
            type="button"
            onClick={async () => {
              await toMediaSpeaker();
              await raiseMediaVolume(0.85);
              check();
            }}
            className="min-h-[36px] px-3 rounded-full bg-rose-500 text-white text-xs font-medium"
          >
            Fix sound
          </button>
        </div>
      )}
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">The phone's volume buttons now change media volume while Sofey is open.</p>
    </section>
  );
};
