import React from 'react';
import { ArrowRight, Circle } from 'lucide-react';
import type { TaskItem } from '../types';

interface TodayFocusCardProps {
  tasks: TaskItem[];
  onToggle: (id: string) => void;
  onOpenTasks: () => void;
}

/**
 * Stage 8 (market-ideas pass): the "Today's Focus" card from the design
 * mockups - the next few open tasks, completable right from the chat.
 */
export const TodayFocusCard: React.FC<TodayFocusCardProps> = ({ tasks, onToggle, onOpenTasks }) => {
  const open = tasks.filter((t) => !t.completed);
  if (open.length === 0) return null;
  const shown = open.slice(0, 3);

  return (
    <section
      className="rounded-[20px] border border-white/60 bg-white/94 px-4 py-3 shadow"
      aria-label="Today's focus"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-slate-800">
          Today's Focus · {open.length} open
        </h3>
        <button
          type="button"
          onClick={onOpenTasks}
          className="min-h-[36px] inline-flex items-center gap-1 text-[11px] font-medium text-[#2563EB]"
        >
          View all <ArrowRight className="w-3 h-3" />
        </button>
      </div>
      <ul className="mt-2 space-y-1.5">
        {shown.map((t) => (
          <li key={t.id}>
            <button
              type="button"
              onClick={() => onToggle(t.id)}
              className="w-full min-h-[40px] flex items-center gap-2.5 text-left rounded-lg px-1 hover:bg-slate-100"
            >
              <Circle className="w-5 h-5 text-slate-400 shrink-0" />
              <span dir="auto" className="text-xs text-slate-700 truncate">
                {t.title}
                {t.dueTime ? ` · ${t.dueTime}` : ''}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
};
