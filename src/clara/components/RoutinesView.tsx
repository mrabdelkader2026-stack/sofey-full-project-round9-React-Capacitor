// @ts-nocheck -- ported verbatim from the original Clara app
import React, { useEffect, useState } from 'react';
import { CalendarCheck, ChevronRight, Heart, Mic, Sparkles, Star, Sun } from 'lucide-react';
import {
  ROUTINE_DEFS,
  loadRoutines,
  saveRoutines,
  syncRoutines,
  toggleRoutine,
  type RoutineState,
} from '../lib/routines';

const ICONS = {
  morning: { Icon: Sun, cls: 'bg-amber-100 text-amber-600' },
  evening: { Icon: Heart, cls: 'bg-rose-100 text-rose-500' },
  learn: { Icon: Star, cls: 'bg-violet-100 text-violet-600' },
} as const;

/**
 * Your Daily Routines (reference screen 6). Toggles persist and schedule
 * real local notifications on native (routines.ts); the Talk card opens
 * the voice call. Existing tasks/reminders render below via children.
 */
export const RoutinesView: React.FC<{
  personaName: string;
  onStartCall: () => void;
  children?: React.ReactNode;
}> = ({ personaName, onStartCall, children }) => {
  const [state, setState] = useState<RoutineState>(() => loadRoutines());
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void syncRoutines(state, personaName).then((n) => {
      if (alive) {
        setNote(
          n > 0
            ? `${n} routine reminder${n === 1 ? '' : 's'} scheduled on this device.`
            : 'Toggles are saved on this device. Reminders schedule in the Android app once notifications are allowed.',
        );
      }
    });
    return () => {
      alive = false;
    };
    // Sync once on mount; toggles sync themselves below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const flip = (id: keyof RoutineState) => {
    const next = saveRoutines(toggleRoutine(state, id));
    setState(next);
    void syncRoutines(next, personaName).then((n) => {
      setNote(
        n > 0
          ? `${n} routine reminder${n === 1 ? '' : 's'} scheduled on this device.`
          : 'Saved on this device. Reminders schedule in the Android app once notifications are allowed.',
      );
    });
  };

  return (
    <div className="mx-auto w-full max-w-2xl">
      <header className="sofey-routines-hero rounded-[24px] px-4 py-4 text-white">
        <h2 className="flex items-center gap-2 font-display text-[22px] font-bold leading-tight">
          Your Daily Routines
          <CalendarCheck className="w-6 h-6 text-amber-300" aria-hidden="true" />
        </h2>
        <p className="mt-0.5 text-[13px] text-white/85">Small steps, deeper bonds</p>
      </header>

      <div className="mt-3 space-y-2.5">
        {ROUTINE_DEFS.map((r) => {
          const { Icon, cls } = ICONS[r.id];
          const on = state[r.id];
          return (
            <div
              key={r.id}
              className="flex items-center gap-3 rounded-[20px] bg-white border border-[#E5EAF3] shadow-[0_2px_14px_rgba(15,35,80,0.06)] px-4 py-3.5"
            >
              <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${cls}`} aria-hidden="true">
                <Icon className="w-5 h-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-bold text-slate-900">{r.title}</span>
                <span className="block text-xs font-medium text-slate-600">{r.when}</span>
                <span className="block truncate text-xs text-slate-500">{r.detail}</span>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={on}
                aria-label={`${r.title} routine`}
                onClick={() => flip(r.id)}
                className={`sofey-switch ${on ? 'sofey-switch-on' : ''}`}
              >
                <span className="sofey-switch-knob" aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
      {note && (
        <p role="status" className="mt-2 px-1 text-xs text-slate-500 dark:text-slate-400">
          {note}
        </p>
      )}

      <div className="mt-3 rounded-[20px] bg-white border border-[#E5EAF3] shadow-[0_2px_14px_rgba(15,35,80,0.06)] px-4 py-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="flex items-center gap-1.5 text-[15px] font-bold text-[#1D4ED8]">
            <Sparkles className="w-4 h-4" aria-hidden="true" /> Talk
          </h3>
          <ChevronRight className="w-5 h-5 text-slate-400" aria-hidden="true" />
        </div>
        <p className="mt-0.5 text-center text-[13px] text-slate-600">
          Have a free conversation with {personaName} right now.
        </p>
        <div className="sofey-waveform mt-3" aria-hidden="true">
          {Array.from({ length: 28 }).map((_, i) => (
            <span key={i} style={{ height: `${18 + Math.round(26 * Math.abs(Math.sin(i * 0.9)))}px` }} />
          ))}
        </div>
        <button
          type="button"
          onClick={onStartCall}
          aria-label={`Talk to ${personaName} now`}
          className="sofey-press mx-auto -mt-7 grid h-[72px] w-[72px] place-items-center rounded-full bg-[#2563EB] text-white shadow-[0_10px_28px_rgba(37,99,235,0.45)] relative"
        >
          <Mic className="w-8 h-8" />
        </button>
      </div>

      {children}
    </div>
  );
};
