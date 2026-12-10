// @ts-nocheck -- ported verbatim from the original Clara app
import React, { useEffect, useRef, useState } from 'react';
import { Briefcase, Copy, ListPlus, Loader2, Save, Square, Volume2 } from 'lucide-react';
import { Engine, LANGUAGES, TASKS, TaskId, UsedEngine, pickEngine, runTask } from '../lib/offlineTasks';
import { onBrainChange } from '../lib/offlineBrain';
import { useOnline } from '../lib/connectivity';

const card = 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 min-w-0';

/** Work Studio: text tasks that also work with no internet. */
export const WorkStudio: React.FC<{
  onAddTasks?: (titles: string[]) => void;
  onSaveNote?: (title: string, content: string) => void;
  onSpeak?: (text: string) => void;
}> = ({ onAddTasks, onSaveNote, onSpeak }) => {
  const online = useOnline();
  const [task, setTask] = useState<TaskId>('summarize');
  const [input, setInput] = useState('');
  const [lang, setLang] = useState('English');
  const [engine, setEngine] = useState<Engine>('auto');
  const [out, setOut] = useState('');
  const [used, setUsed] = useState<UsedEngine | null>(null);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [, force] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => onBrainChange(() => force((n) => n + 1)), []);

  const def = TASKS.find((t) => t.id === task)!;
  const willUse = pickEngine(engine);

  const run = async () => {
    setError(null);
    setDone(null);
    setOut('');
    setBusy(true);
    setStage('');
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      const r = await runTask(task, input, { lang, engine, onToken: setOut, onStage: setStage, signal: ac.signal });
      setOut(r.text);
      setUsed(r.engine);
    } catch (e) {
      if (!ac.signal.aborted) setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setBusy(false);
      setStage('');
    }
  };

  const todoLines = out
    .split('\n')
    .map((l) => l.replace(/^\s*([-*•]|\d+[.)])\s*/, '').trim())
    .filter((l) => l.length > 2);

  return (
    <section className={card} aria-labelledby="work-h">
      <h2 id="work-h" className="font-display font-semibold flex items-center gap-2 text-slate-900 dark:text-slate-100">
        <Briefcase className="w-5 h-5 text-indigo-500" /> Work Studio
      </h2>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
        Summaries, emails, translations, to-do lists and more. Auto mode keeps your text on this phone; online AI is available only when explicitly selected.
      </p>

      <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1" role="tablist" aria-label="Task">
        {TASKS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={task === t.id}
            onClick={() => setTask(t.id)}
            className={`shrink-0 min-h-[36px] px-3 rounded-full text-xs font-medium border whitespace-nowrap ${task === t.id ? 'bg-indigo-600 text-white border-indigo-600' : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <label className="sr-only" htmlFor="work-in">Text for the task</label>
      <textarea
        id="work-in"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        rows={5}
        placeholder={def.hint}
        className="mt-3 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3 text-sm"
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {task === 'translate' && (
          <select value={lang} onChange={(e) => setLang(e.target.value)} aria-label="Translate to" className="min-h-[36px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm px-2">
            {LANGUAGES.map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        )}
        <select value={engine} onChange={(e) => setEngine(e.target.value as Engine)} aria-label="Engine" className="min-h-[36px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm px-2">
          <option value="auto">Auto (on-device only)</option>
          <option value="device">On-device (private)</option>
          <option value="online">Online (Gemini)</option>
        </select>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          {willUse === 'device' ? 'Runs on your phone' : willUse === 'online' ? 'Runs on Gemini' : online ? 'Add a Gemini key or download the on-device AI' : 'Download the on-device AI in Settings'}
        </span>
        <span className="text-xs text-slate-400 ml-auto tabular-nums">{input.length} chars</span>
      </div>
      <div className="mt-3 flex gap-2">
        {!busy ? (
          <button type="button" onClick={run} disabled={!input.trim()} className="flex-1 min-h-[44px] rounded-xl bg-indigo-600 text-white text-sm font-semibold disabled:opacity-50">
            {def.label}
          </button>
        ) : (
          <button type="button" onClick={() => abortRef.current?.abort()} className="flex-1 min-h-[44px] rounded-xl bg-slate-800 text-white text-sm font-semibold flex items-center justify-center gap-2">
            <Square className="w-4 h-4" /> Stop
          </button>
        )}
      </div>
      {error && <p className="mt-2 text-sm text-rose-600" role="alert">{error}</p>}

      {(out || busy) && (
        <div className="mt-4 rounded-xl border border-slate-200 dark:border-slate-700 p-3" aria-live="polite">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {busy ? stage || 'Working…' : used === 'device' ? 'Done on your phone' : 'Done with Gemini'}
          </div>
          <div className="mt-2 text-sm whitespace-pre-wrap text-slate-800 dark:text-slate-200 break-words">{out}</div>
          {!busy && out && (
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => void navigator.clipboard?.writeText(out).then(() => setDone('Copied'))} className="min-h-[36px] px-3 rounded-full border border-slate-200 dark:border-slate-700 text-xs flex items-center gap-1.5">
                <Copy className="w-3.5 h-3.5" /> Copy
              </button>
              {onSaveNote && (
                <button type="button" onClick={() => { onSaveNote(`${def.label}: ${input.slice(0, 40)}`, out); setDone('Saved to Notes'); }} className="min-h-[36px] px-3 rounded-full border border-slate-200 dark:border-slate-700 text-xs flex items-center gap-1.5">
                  <Save className="w-3.5 h-3.5" /> Save note
                </button>
              )}
              {onAddTasks && (task === 'todo' || task === 'meeting' || task === 'plan') && todoLines.length > 0 && (
                <button type="button" onClick={() => { onAddTasks(todoLines.slice(0, 15)); setDone(`Added ${Math.min(15, todoLines.length)} tasks`); }} className="min-h-[36px] px-3 rounded-full border border-slate-200 dark:border-slate-700 text-xs flex items-center gap-1.5">
                  <ListPlus className="w-3.5 h-3.5" /> Add to tasks
                </button>
              )}
              {onSpeak && (
                <button type="button" onClick={() => onSpeak(out)} className="min-h-[36px] px-3 rounded-full border border-slate-200 dark:border-slate-700 text-xs flex items-center gap-1.5">
                  <Volume2 className="w-3.5 h-3.5" /> Read aloud
                </button>
              )}
              {done && <span className="text-xs text-emerald-600 self-center">{done}</span>}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
