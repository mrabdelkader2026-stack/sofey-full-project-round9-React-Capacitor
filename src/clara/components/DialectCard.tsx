import React, { useEffect, useState } from 'react';
import { Languages } from 'lucide-react';
import { DIALECT_EVENT, DIALECTS, loadDialect, saveDialect, type Dialect } from '../lib/dialect';

/** P5.25: dialect controls - Warm Arabic / Natural Mix AR-EN / Clear English. */
export const DialectCard: React.FC = () => {
  const [dialect, setDialect] = useState<Dialect>(() => loadDialect());

  useEffect(() => {
    const refresh = () => setDialect(loadDialect());
    window.addEventListener(DIALECT_EVENT, refresh);
    return () => window.removeEventListener(DIALECT_EVENT, refresh);
  }, []);

  const current = DIALECTS.find((d) => d.id === dialect) || DIALECTS[1];

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 min-w-0">
      <h3 className="font-display font-semibold flex items-center gap-2 text-sm">
        <Languages className="w-5 h-5 text-indigo-500" /> How she talks
      </h3>
      <div className="mt-3 grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800" role="group" aria-label="Dialect">
        {DIALECTS.map((d) => (
          <button
            key={d.id}
            type="button"
            aria-pressed={dialect === d.id}
            onClick={() => {
              saveDialect(d.id);
              setDialect(d.id);
            }}
            className={`min-h-[44px] rounded-lg text-xs font-medium transition-colors px-1 ${
              dialect === d.id
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {d.label}
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{current?.help ?? ''}</p>
    </section>
  );
};
