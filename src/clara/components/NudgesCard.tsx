// @ts-nocheck -- ported verbatim from the original Clara app
import React from 'react';
import { Droplets, Footprints, HeartHandshake, Moon, Coffee, X } from 'lucide-react';
import { Nudge } from '../lib/nudges';

interface Props {
  nudges: Nudge[];
  onAction: (n: Nudge) => void;
  onDismiss: (id: string) => void;
}
const ICON = { water: Droplets, walk: Footprints, friend: HeartHandshake, break: Coffee, sleep: Moon, workout: Footprints } as const;
const LABEL = { water: 'Done, I drank it', walk: 'Coach my walk', friend: 'Help me write a message', break: 'Taking a break', sleep: 'Bedtime story', workout: 'Start' } as const;

export const NudgesCard: React.FC<Props> = ({ nudges, onAction, onDismiss }) => {
  if (!nudges.length) return null;
  return (
    <section className="bg-gradient-to-br from-emerald-50 to-white dark:from-emerald-950/30 dark:to-slate-900 border border-emerald-200 dark:border-emerald-900 rounded-2xl p-4 sm:p-5 min-w-0" aria-label="Caring nudges">
      <h3 className="font-display font-semibold mb-3">Looking after you</h3>
      <ul className="space-y-2">
        {nudges.map((n) => {
          const Icon = ICON[n.action || 'water'];
          return (
            <li key={n.id} className="flex items-start gap-3 rounded-xl bg-white/70 dark:bg-slate-900/60 p-3">
              <Icon className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <p className="text-sm">{n.text}</p>
                {n.action && (
                  <button type="button" onClick={() => onAction(n)} className="sofey-btn-secondary mt-2 min-h-[44px] px-3.5 rounded-full text-xs font-semibold">
                    {LABEL[n.action]}
                  </button>
                )}
              </div>
              <button type="button" onClick={() => onDismiss(n.id)} aria-label="Dismiss" className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
};
