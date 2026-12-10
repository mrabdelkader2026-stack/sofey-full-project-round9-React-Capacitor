// @ts-nocheck -- ported verbatim from the original Clara app
import React, { useState } from 'react';
import { Brain, Loader2, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { ConversationMemory } from '../lib/memory';

interface MemoryCardProps {
  personaName: string;
  memory: ConversationMemory;
  busy: boolean;
  online: boolean;
  onChange: (patch: Partial<ConversationMemory>) => void;
  onForget: () => void;
  onRefresh: () => void;
}

/** Lets the user see, correct and erase what the companion remembers. */
export const MemoryCard: React.FC<MemoryCardProps> = ({
  personaName,
  memory,
  busy,
  online,
  onChange,
  onForget,
  onRefresh,
}) => {
  const [newFact, setNewFact] = useState('');
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingText, setEditingText] = useState('');
  const [confirmForget, setConfirmForget] = useState(false);

  // P1.3: plain-language memory usage ("Memory 27% used") instead of token counts.
  // Facts are capped at 80 and the rolling summary at roughly 1,200 characters;
  // whichever is fuller drives the percentage. Amber at 80%+.
  const usageRatio = Math.min(
    1,
    Math.max(memory.facts.length / 80, (memory.summary?.length || 0) / 1200)
  );
  const usagePct = Math.round(usageRatio * 100);
  const usageHigh = usageRatio >= 0.8;

  const addFact = (e: React.FormEvent) => {
    e.preventDefault();
    const fact = newFact.trim();
    if (!fact) return;
    if (memory.facts.some((item) => item.trim().toLocaleLowerCase() === fact.toLocaleLowerCase())) return;
    onChange({ facts: [fact, ...memory.facts].slice(0, 80) });
    setNewFact('');
  };

  const saveEditedFact = (index: number) => {
    const fact = editingText.trim();
    if (!fact) return;
    const duplicate = memory.facts.some((item, i) => i !== index && item.trim().toLocaleLowerCase() === fact.toLocaleLowerCase());
    if (duplicate) return;
    onChange({ facts: memory.facts.map((item, i) => (i === index ? fact : item)) });
    setEditingIndex(null);
    setEditingText('');
  };

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 min-w-0">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <Brain className="w-5 h-5 text-violet-500" />
          <h3 className="font-display font-semibold">What {personaName} remembers</h3>
        </div>
        <label className="text-xs text-slate-500 flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={memory.enabled}
            onChange={(e) => onChange({ enabled: e.target.checked })}
            className="accent-violet-500"
          />
          Learning on
        </label>
      </div>

      {memory.summary ? (
        <p dir="auto" className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">{memory.summary}</p>
      ) : (
        <p className="text-sm text-slate-500">
          Tell {personaName} what to remember, or ask her to remember it in chat. You can edit or delete saved facts here.
        </p>
      )}

      {memory.facts.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-2">
          {memory.facts.slice(0, 30).map((fact, i) => (
            <li
              key={`${fact}-${i}`}
              className="max-w-full inline-flex items-center gap-1 pl-3 pr-1 py-1 rounded-full bg-violet-50 dark:bg-violet-950/40 text-xs text-violet-800 dark:text-violet-200"
            >
              {editingIndex === i ? (
                <span className="flex items-center gap-1 min-w-0">
                  <input
                    autoFocus
                    value={editingText}
                    onChange={(e) => setEditingText(e.target.value)}
                    aria-label="Edit remembered fact"
                    className="w-full min-w-0 bg-white dark:bg-slate-900 text-xs rounded px-2 py-1 border border-violet-300"
                  />
                  <button type="button" onClick={() => saveEditedFact(i)} className="px-2 py-1 rounded bg-violet-600 text-white">Save</button>
                  <button type="button" onClick={() => { setEditingIndex(null); setEditingText(''); }} className="px-2 py-1 rounded border">Cancel</button>
                </span>
              ) : (
                <>
                  <button type="button" onClick={() => { setEditingIndex(i); setEditingText(fact); }} className="truncate text-left" aria-label={`Edit: ${fact}`}>{fact}</button>
                  <button
                    type="button"
                    aria-label={`Forget: ${fact}`}
                    onClick={() => onChange({ facts: memory.facts.filter((_, j) => j !== i) })}
                    className="w-6 h-6 shrink-0 rounded-full grid place-items-center hover:bg-violet-100 dark:hover:bg-violet-900"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {memory.moments.length > 0 && (
        <div className="mt-3">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">Moments</h4>
          <ul className="space-y-1">
            {memory.moments
              .slice(-4)
              .reverse()
              .map((m, i) => (
                <li key={i} className="text-xs text-slate-600 dark:text-slate-400">
                  <span className="font-medium text-slate-700 dark:text-slate-300">{m.date}</span> · {m.text}
                </li>
              ))}
          </ul>
        </div>
      )}

      <form onSubmit={addFact} className="mt-3 flex gap-2">
        <input
          value={newFact}
          onChange={(e) => setNewFact(e.target.value)}
          placeholder="Tell her something to remember"
          aria-label="New memory"
          className="flex-1 min-w-0 min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
        />
        <button
          type="submit"
          aria-label="Add memory"
          className="min-h-[40px] w-10 rounded-xl bg-violet-600 hover:bg-violet-700 text-white grid place-items-center"
        >
          <Plus className="w-4 h-4" />
        </button>
      </form>

      <div className="mt-3 flex items-center gap-2 text-xs">
        <span
          className={`font-medium ${usageHigh ? 'text-amber-700 dark:text-amber-300' : 'text-slate-500 dark:text-slate-400'}`}
          role="status"
        >
          Memory {usagePct}% used
        </span>
        {usageHigh && (
          <span className="text-amber-700 dark:text-amber-300">
            getting full — summarize or clear to keep replies sharp
          </span>
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        <button
          type="button"
          onClick={onRefresh}
          disabled={!online || busy}
          className="min-h-[36px] px-3 rounded-full border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1.5 disabled:opacity-50"
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
          Summarize recent chats
        </button>
        {confirmForget ? (
          <>
            <span className="text-slate-500">Erase all memories?</span>
            <button
              type="button"
              onClick={() => {
                onForget();
                setConfirmForget(false);
              }}
              className="min-h-[36px] px-3 rounded-full bg-rose-600 text-white"
            >
              Erase
            </button>
            <button type="button" onClick={() => setConfirmForget(false)} className="min-h-[36px] px-3 rounded-full border">
              Cancel
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmForget(true)}
            className="min-h-[36px] px-3 rounded-full border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1.5 text-rose-600"
          >
            <Trash2 className="w-3.5 h-3.5" /> Forget everything
          </button>
        )}
      </div>
      <p className="text-[11px] text-slate-400 mt-2">
        {memory.updatedAt
          ? `Last updated ${new Date(memory.updatedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}. `
          : ''}
        {online ? 'Synced to your account.' : 'Offline: new chats will be learned when you reconnect.'}
      </p>
    </section>
  );
};
