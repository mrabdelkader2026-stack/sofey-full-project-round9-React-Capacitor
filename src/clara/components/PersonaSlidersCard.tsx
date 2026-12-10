import React from 'react';
import type { CompanionProfile } from '../types';

interface Props {
  profile: CompanionProfile;
  onUpdateProfile: (patch: Partial<CompanionProfile>) => void;
}

const SLIDERS = [
  { key: 'warmth', label: 'Warmth' },
  { key: 'humor', label: 'Humor' },
  { key: 'conciseness', label: 'Conciseness' },
] as const;

/**
 * Stage 11: the personality sliders on the Persona tab. They are the same
 * profile values that Voices & Avatar edits, so both places stay in sync.
 */
export const PersonaSlidersCard: React.FC<Props> = ({ profile, onUpdateProfile }) => (
  <section
    aria-label="Personality sliders"
    className="max-w-2xl mx-auto mt-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4"
  >
    <h3 className="text-[11px] font-bold tracking-widest uppercase text-amber-600 dark:text-amber-400">Personality</h3>
    <div className="mt-3 space-y-3">
      {SLIDERS.map(({ key, label }) => (
        <label key={key} className="flex items-center gap-3 text-sm text-slate-700 dark:text-slate-200">
          <span className="w-28 shrink-0">{label}</span>
          <input
            type="range"
            min={1}
            max={10}
            value={profile[key]}
            onChange={(e) => onUpdateProfile({ [key]: Number(e.target.value) } as Partial<CompanionProfile>)}
            className="flex-1 accent-amber-500"
            aria-label={label}
          />
          <span className="w-5 text-right font-mono text-xs tabular-nums">{profile[key]}</span>
        </label>
      ))}
      <div className="flex items-center gap-3 text-sm text-slate-400 dark:text-slate-500 opacity-70">
        <span className="w-28 shrink-0">Creativity</span>
        <span className="text-[9px] font-bold tracking-wide uppercase rounded bg-amber-400 text-[#2a1707] px-1.5 py-0.5">Coming soon</span>
      </div>
    </div>
  </section>
);
