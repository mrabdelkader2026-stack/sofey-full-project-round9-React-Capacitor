import React, { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { MemoryCard } from './MemoryCard';
import { ConstellationCard } from './ConstellationCard';
import { deletePref, loadPrefs, PREFS_CHANGED_EVENT, type PrefEntry } from '../lib/prefs';
import type { ConversationMemory } from '../lib/memory';

interface MemoryViewProps {
  personaName: string;
  memory: ConversationMemory;
  busy: boolean;
  online: boolean;
  onChange: (patch: Partial<ConversationMemory>) => void;
  onForget: () => void;
  onRefresh: () => void;
}

/**
 * Layout F: the memory view - the editable facts list (with toggles and
 * delete) plus the standing preferences store, so everything she remembers
 * is inspectable in one place.
 */
export const MemoryView: React.FC<MemoryViewProps> = (props) => {
  const [prefs, setPrefs] = useState<Record<string, PrefEntry>>(() => loadPrefs());

  useEffect(() => {
    const refresh = () => setPrefs(loadPrefs());
    window.addEventListener(PREFS_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(PREFS_CHANGED_EVENT, refresh);
  }, []);

  const entries = Object.values(prefs).sort((a, b) => b.savedAt.localeCompare(a.savedAt));

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      {/* Stage 8: simplified memory constellation from the design mockups */}
      <ConstellationCard
        personaName={props.personaName}
        memory={props.memory}
        prefLabels={entries.map((e) => e.label)}
      />

      <MemoryCard {...props} />

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 min-w-0">
        <h3 className="font-display font-semibold text-sm">Standing preferences</h3>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Saved when you ask her to remember how to treat you ("call me ...", "from now on ..."). These live
          outside the chat and apply to every reply and call.
        </p>
        {entries.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">Nothing saved yet.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {entries.map((entry) => (
              <li
                key={entry.key}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2"
              >
                <div className="min-w-0">
                  <p dir="auto" className="text-sm truncate">{entry.label}</p>
                  <p className="text-[11px] text-slate-400">
                    Saved {new Date(entry.savedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={`Delete preference: ${entry.label}`}
                  onClick={() => deletePref(entry.key)}
                  className="min-h-[40px] px-3 rounded-full text-rose-600 dark:text-rose-400 inline-flex items-center gap-1 text-xs shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};
