import React from 'react';
import { Sparkles } from 'lucide-react';
import type { ConversationMemory } from '../lib/memory';

interface ConstellationCardProps {
  personaName: string;
  memory: ConversationMemory;
  prefLabels: string[];
}

/**
 * Stage 8 (market-ideas pass): a simplified "memory constellation" - the
 * mockup's node graph, rendered honestly as a chip cloud around her name.
 * A real vector-embedding graph is not in the app; this is a visual map of
 * the same facts and preferences the list below edits.
 */
export const ConstellationCard: React.FC<ConstellationCardProps> = ({
  personaName,
  memory,
  prefLabels,
}) => {
  const nodes = [
    ...prefLabels.map((label) => ({ label, kind: 'preference' as const })),
    ...(memory.facts || []).slice(0, 8).map((f) => ({
      label: f.length > 42 ? `${f.slice(0, 42)}…` : f,
      kind: 'fact' as const,
    })),
  ];
  if (nodes.length === 0) return null;

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5">
      <div className="flex items-center gap-2">
        <Sparkles className="w-4 h-4 text-indigo-500" />
        <h3 className="font-display font-semibold text-sm">Memory constellation</h3>
      </div>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        Everything {personaName} always remembers, at a glance. Edit or delete items in the lists below.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="px-3 py-1.5 rounded-full bg-indigo-600 text-white text-xs font-semibold shadow">
          {personaName}
        </span>
        {nodes.map((n, i) => (
          <span
            key={`${n.kind}-${i}`}
            dir="auto"
            className={`px-3 py-1.5 rounded-full text-[11px] border ${
              n.kind === 'preference'
                ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-300'
                : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
            }`}
          >
            {n.label}
          </span>
        ))}
      </div>
      <p className="mt-3 text-[11px] text-slate-400">
        {prefLabels.length} standing preference{prefLabels.length === 1 ? '' : 's'} · {(memory.facts || []).length} fact
        {(memory.facts || []).length === 1 ? '' : 's'}
        {(memory.moments || []).length ? ` · ${memory.moments.length} moments` : ''} · stored on this device
      </p>
    </section>
  );
};
