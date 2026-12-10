import React, { useEffect, useState } from 'react';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import type { AppTab } from '../types';
import { SoonTag } from './SoonTag';
import { SKILL_CATALOG, SKILLS_EVENT, loadEnabledSkills, setSkillEnabled } from '../lib/skills';

interface SkillsViewProps {
  onBack: () => void;
  onNavigate: (tab: AppTab) => void;
}

/**
 * Stage 9: Settings > Skills. Each ability is a skill in the registry. Skills
 * that are not built show Coming soon and cannot be switched on.
 */
export const SkillsView: React.FC<SkillsViewProps> = ({ onBack, onNavigate }) => {
  const [enabled, setEnabled] = useState(loadEnabledSkills);
  const [showAdd, setShowAdd] = useState(false);

  useEffect(() => {
    const h = () => setEnabled(loadEnabledSkills());
    window.addEventListener(SKILLS_EVENT, h);
    return () => window.removeEventListener(SKILLS_EVENT, h);
  }, []);

  const installed = SKILL_CATALOG.filter((s) => s.status !== 'soon' && enabled[s.id]);
  const available = SKILL_CATALOG.filter((s) => !installed.includes(s));

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <button type="button" onClick={onBack} className="min-h-[40px] inline-flex items-center gap-1.5 text-sm text-slate-500">
        <ArrowLeft className="w-4 h-4" /> Settings
      </button>
      <div>
        <h2 className="font-display text-lg font-bold">Skills</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">Each ability is a skill. Add more over time and Sofey can do more.</p>
      </div>

      <section className="space-y-2" aria-label="Installed skills">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-fuchsia-500">Installed</h3>
        {installed.length === 0 && <p className="text-sm text-slate-500">No skills on yet.</p>}
        {installed.map((s) => (
          <div key={s.id} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 flex items-center gap-3">
            <button type="button" className="min-w-0 flex-1 text-left" onClick={() => s.tab && onNavigate(s.tab)}>
              <span className="block text-sm font-semibold">
                {s.name}
                {s.sensitive && <span className="ml-1.5 text-[10px] text-rose-500 font-medium">asks first</span>}
              </span>
              <span className="block text-xs text-slate-500 dark:text-slate-400">{s.desc}</span>
            </button>
            <button
              type="button"
              role="switch"
              aria-checked="true"
              aria-label={`Turn off ${s.name}`}
              onClick={() => setEnabled(setSkillEnabled(s.id, false))}
              className="w-11 h-6 rounded-full bg-emerald-500 relative shrink-0"
            >
              <span className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-white" />
            </button>
          </div>
        ))}
      </section>

      <section className="space-y-2" aria-label="Available skills">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-fuchsia-500">Available</h3>
        {available.map((s) => (
          <div key={s.id} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">
                {s.name}
                {s.status === 'soon' && <SoonTag />}
                {s.sensitive && <span className="ml-1.5 text-[10px] text-rose-500 font-medium">asks first</span>}
              </span>
              <span className="block text-xs text-slate-500 dark:text-slate-400">{s.desc}</span>
            </div>
            {s.status !== 'soon' && (
              <button
                type="button"
                onClick={() => setEnabled(setSkillEnabled(s.id, true))}
                className="min-h-[36px] px-4 rounded-full bg-fuchsia-500 text-white text-xs font-semibold shrink-0"
              >
                Add
              </button>
            )}
          </div>
        ))}
      </section>

      <div className="rounded-2xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 p-3 flex gap-2">
        <ShieldCheck className="w-5 h-5 text-rose-500 shrink-0" />
        <p className="text-xs">
          <span className="font-semibold">Safety rule.</span> Anything involving money or messages to other people always asks you first. Skills cannot skip this, and no autonomy mode changes it.
        </p>
      </div>

      <button
        type="button"
        onClick={() => setShowAdd((v) => !v)}
        className="w-full min-h-[48px] rounded-2xl bg-gradient-to-r from-fuchsia-500 to-pink-500 text-white text-sm font-semibold"
      >
        + Add a skill
      </button>
      {showAdd && (
        <p className="text-xs text-slate-500 dark:text-slate-400 rounded-xl border border-slate-200 dark:border-slate-800 p-3">
          New skills are added to the registry in the app code (src/clara/lib/skills.ts) and then appear in this list. Installing skills from outside the app is not built yet, and for safety it will need your approval when it is.
        </p>
      )}
    </div>
  );
};
