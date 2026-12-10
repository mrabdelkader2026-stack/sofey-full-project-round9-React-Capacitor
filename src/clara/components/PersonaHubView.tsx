import React from 'react';
import { Brain, Calendar, CheckSquare, ChevronRight, Heart, Home, Plug, Sliders } from 'lucide-react';
import type { AppTab } from '../types';
import { AvatarPortrait } from './AvatarPortrait';
import { DialectCard } from './DialectCard';

interface PersonaHubViewProps {
  personaName: string;
  avatarSrc: string | null;
  onNavigate: (tab: AppTab) => void;
  onOpenMemory: () => void;
}

/**
 * Layout B: the Persona tab - one hub that keeps every section reachable now
 * that the bottom bar has only Chat, Call, Persona and Engine.
 */
export const PersonaHubView: React.FC<PersonaHubViewProps> = ({
  personaName,
  avatarSrc,
  onNavigate,
  onOpenMemory,
}) => {
  const links: Array<{
    key: string;
    title: string;
    desc: string;
    Icon: React.ElementType;
    onClick: () => void;
  }> = [
    {
      key: 'partner',
      title: `${personaName} (Girlfriend mode)`,
      desc: 'Bond, her day, activities, story and moments together',
      Icon: Heart,
      onClick: () => onNavigate('partner'),
    },
    {
      key: 'memory',
      title: 'Memory',
      desc: 'What she remembers: edit, delete, or clear facts and standing preferences',
      Icon: Brain,
      onClick: onOpenMemory,
    },
    {
      key: 'companion',
      title: 'Voices & Avatar',
      desc: 'Her voice, device voice, looks and avatar',
      Icon: Sliders,
      onClick: () => onNavigate('companion'),
    },
    {
      key: 'tasks',
      title: 'Daily & Fitness',
      desc: 'Tasks, reminders, notes and activity',
      Icon: CheckSquare,
      onClick: () => onNavigate('tasks'),
    },
    {
      key: 'home',
      title: 'Smart Home',
      desc: 'Lights, thermostat and devices',
      Icon: Home,
      onClick: () => onNavigate('home'),
    },
    {
      key: 'google',
      title: 'Google Sync',
      desc: 'Calendar and contacts',
      Icon: Calendar,
      onClick: () => onNavigate('google'),
    },
    {
      key: 'connectors',
      title: 'Connectors & Search',
      desc: 'Gmail, live web search and connected apps',
      Icon: Plug,
      onClick: () => onNavigate('connectors'),
    },
  ];

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="flex items-center gap-3">
        <AvatarPortrait src={avatarSrc} name={personaName} sizeClass="w-12 h-12" />
        <div>
          <h2 className="font-display text-lg font-bold">{personaName}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">Personality, memory, voice and connected features</p>
        </div>
      </div>

      <DialectCard />

      <div className="space-y-2">
        {links.map(({ key, title, desc, Icon, onClick }) => (
          <button
            key={key}
            type="button"
            onClick={onClick}
            className="w-full min-h-[48px] flex items-center gap-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 text-left hover:border-indigo-400 transition-colors"
          >
            <span className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 grid place-items-center shrink-0">
              <Icon className="w-5 h-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">{title}</span>
              <span className="block text-xs text-slate-500 dark:text-slate-400 mt-0.5">{desc}</span>
            </span>
            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
          </button>
        ))}
      </div>
    </div>
  );
};
