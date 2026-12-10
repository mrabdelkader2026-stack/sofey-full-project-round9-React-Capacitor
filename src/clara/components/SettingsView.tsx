import React, { useEffect, useState } from 'react';
import { ChevronRight, Cpu, Download, Mail, MessageCircle, Moon, Plug, Plus, Puzzle, Search, Sliders, Watch } from 'lucide-react';
import type { AppTab, CompanionProfile } from '../types';
import { VOICE_TONES } from '../data/defaults';
import { SoonTag } from './SoonTag';
import { BackupCard } from './BackupCard';
import { VoiceLoudnessCard } from './VoiceLoudnessCard';
import { GeminiKeyCard } from './GeminiKeyCard';
import { AUTONOMY_MODES, SKILL_CATALOG, SKILLS_EVENT, loadEnabledSkills } from '../lib/skills';
import type { EngineRouting } from '../lib/engineRouting';
import { ROUTING_HELP } from '../lib/engineRouting';
import { cpuThreadsPref, setCpuThreadsPref } from '../lib/cpuThreads';

interface SettingsViewProps {
  engineLabel: string;
  routing: EngineRouting;
  onRoutingChange: (r: EngineRouting) => void;
  profile: CompanionProfile;
  onUpdateProfile: (patch: Partial<CompanionProfile>) => void;
  googleConnected: boolean;
  onExportData: () => void;
  onNavigate: (tab: AppTab) => void;
  onOpenSkills: () => void;
  onOpenEngine: () => void;
  onOpenHome: () => void;
  aiSlot?: React.ReactNode;
  learningSlot?: React.ReactNode;
  extrasSlot?: React.ReactNode;
  advancedSlot?: React.ReactNode;
}

const MODES: Array<{ id: EngineRouting; label: string }> = [
  { id: 'on-device', label: 'Local Offline' },
  { id: 'auto', label: 'Hybrid' },
  { id: 'online', label: 'Online API' },
];

const h3 = 'text-[11px] font-bold tracking-widest uppercase text-amber-600 dark:text-amber-400 mb-2';
const row =
  'w-full min-h-[52px] flex items-center gap-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-2 text-left';
const icon =
  'w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 grid place-items-center shrink-0';
const tileBase =
  'min-h-[88px] rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 text-left flex flex-col gap-1 min-w-0';

/**
 * Settings & Engine. One scrolling page: Connectors, AI model and connection
 * mode, Voice & loudness, Learning & memory, Hands-free, Back up, then an
 * Advanced divider (API key, CPU threads, voice pitch and speed).
 */
declare const __SOFEY_VERSION__: string;
declare const __SOFEY_CODE__: string;
declare const __SOFEY_BUILD__: string;

export const SettingsView: React.FC<SettingsViewProps> = ({
  engineLabel, routing, onRoutingChange, profile, onUpdateProfile, googleConnected, onExportData,
  onNavigate, onOpenSkills, onOpenEngine, onOpenHome, aiSlot, learningSlot, extrasSlot, advancedSlot,
}) => {
  const [enabled, setEnabled] = useState(loadEnabledSkills);
  const [threads, setThreads] = useState(cpuThreadsPref());
  useEffect(() => {
    const h = () => setEnabled(loadEnabledSkills());
    window.addEventListener(SKILLS_EVENT, h);
    return () => window.removeEventListener(SKILLS_EVENT, h);
  }, []);
  const skillsOn = SKILL_CATALOG.filter((s) => s.status !== 'soon' && enabled[s.id]).length;

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <h2 className="font-display text-xl font-bold">Settings &amp; Engine</h2>

      <section aria-label="Connectors">
        <h3 className={h3}>Connectors</h3>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => onNavigate('google')} className={tileBase}>
            <span className="flex items-center gap-1.5 text-sm font-semibold"><Mail className="w-4 h-4 text-amber-600 shrink-0" /> Email &amp; Calendar</span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Google sync of your schedule and contacts</span>
            <span className={`mt-auto self-start text-[10px] font-semibold rounded-full px-2 py-0.5 ${googleConnected ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300' : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'}`}>
              {googleConnected ? 'Connected' : 'Not connected'}
            </span>
          </button>
          <div className={`${tileBase} opacity-80`}>
            <span className="flex items-center gap-1.5 text-sm font-semibold"><Watch className="w-4 h-4 text-amber-600 shrink-0" /> Smartwatch</span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Wrist nudges. No watch app yet</span>
            <span className="mt-auto self-start"><SoonTag /></span>
          </div>
          <div className={`${tileBase} opacity-80`}>
            <span className="flex items-center gap-1.5 text-sm font-semibold"><MessageCircle className="w-4 h-4 text-amber-600 shrink-0" /> WhatsApp</span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Reply with your approval. Not built yet</span>
            <span className="mt-auto self-start"><SoonTag /></span>
          </div>
          <button type="button" onClick={onOpenSkills} className={`${tileBase} border-dashed items-center justify-center text-center`}>
            <Plus className="w-5 h-5 text-amber-600" />
            <span className="text-sm font-semibold">Add connector</span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Skills and abilities</span>
          </button>
        </div>
        <div className="mt-2 space-y-2">
          <button type="button" className={row} onClick={onOpenSkills}>
            <span className={icon}><Puzzle className="w-5 h-5" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">Skills</span>
              <span className="block text-xs text-slate-500 dark:text-slate-400">{skillsOn} on. Add abilities to Sofey</span>
            </span>
            <ChevronRight className="w-4 h-4 text-slate-400" />
          </button>
          <button type="button" className={row} onClick={() => onNavigate('connectors')}>
            <span className={icon}><Search className="w-5 h-5" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">Live web search and Gmail</span>
              <span className="block text-xs text-slate-500 dark:text-slate-400">Your own API key or Google sign-in. Needs internet</span>
            </span>
            <ChevronRight className="w-4 h-4 text-slate-400" />
          </button>
          <button type="button" className={row} onClick={() => onNavigate('home')}>
            <span className={icon}><Plug className="w-5 h-5" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">Smart home</span>
              <span className="block text-xs text-slate-500 dark:text-slate-400">Lights, thermostat and devices</span>
            </span>
            <ChevronRight className="w-4 h-4 text-slate-400" />
          </button>
        </div>
      </section>

      <section aria-label="AI model and connection mode" className="space-y-2">
        <h3 className={h3}>AI model &amp; connection mode</h3>
        <div className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-100 dark:bg-slate-900 p-1" role="group" aria-label="Connection mode">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => onRoutingChange(m.id)}
              aria-pressed={routing === m.id}
              className={`min-h-[44px] rounded-xl text-xs font-semibold px-1 ${routing === m.id ? 'bg-amber-500 text-[#2a1707]' : 'text-slate-600 dark:text-slate-300'}`}
            >
              {m.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {ROUTING_HELP[routing]} Now: {engineLabel}.
        </p>
        {aiSlot}
        <button type="button" className={row} onClick={onOpenEngine}>
          <span className={icon}><Cpu className="w-5 h-5" /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">Engine details</span>
            <span className="block text-xs text-slate-500 dark:text-slate-400">Loaded model, memory, GPU layers and context</span>
          </span>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>
      </section>

      <section aria-label="Voice and loudness" className="space-y-2">
        <h3 className={h3}>Voice &amp; loudness</h3>
        <VoiceLoudnessCard />
        <label className="flex items-center gap-3 min-h-[52px] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-2">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">Speak chat replies aloud</span>
            <span className="block text-xs text-slate-500 dark:text-slate-400">Automatically read her answers</span>
          </span>
          <input type="checkbox" checked={!!profile.autoSpeak} onChange={(e) => onUpdateProfile({ autoSpeak: e.target.checked })} className="w-5 h-5 accent-amber-500 shrink-0" />
        </label>
        <label className="block rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-3">
          <span className="block text-sm font-semibold">Read-aloud tone</span>
          <span className="block text-xs text-slate-500 dark:text-slate-400">Used by online voices. The phone voice changes pitch and speed only</span>
          <select
            value={profile.voiceTone}
            onChange={(e) => onUpdateProfile({ voiceTone: e.target.value as CompanionProfile['voiceTone'] })}
            className="mt-2 w-full min-h-[44px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          >
            {VOICE_TONES.map((t) => (
              <option key={t} value={t}>{t.length > 44 ? `${t.slice(0, 42)}…` : t}</option>
            ))}
          </select>
        </label>
        <button type="button" className={row} onClick={() => onNavigate('persona')}>
          <span className={icon}><Sliders className="w-5 h-5" /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">Pick her voice</span>
            <span className="block text-xs text-slate-500 dark:text-slate-400">Voice chips and previews are in Persona</span>
          </span>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>
      </section>

      <section aria-label="Learning and memory" className="space-y-2">
        <h3 className={h3}>Learning &amp; memory</h3>
        {learningSlot}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={`${row} justify-center`} onClick={() => onNavigate('memory')}>
            <span className="text-sm font-semibold">Edit memories</span>
          </button>
          <button type="button" className={`${row} justify-center gap-2`} onClick={onExportData}>
            <Download className="w-4 h-4" />
            <span className="text-sm font-semibold">Export data</span>
          </button>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">Our Story and her identity are in Persona.</p>
      </section>

      <section aria-label="Autonomy mode">
        <h3 className={h3}>Autonomy mode</h3>
        <div className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-100 dark:bg-slate-900 p-1">
          {AUTONOMY_MODES.map((m) => (
            <div
              key={m.id}
              className={`min-h-[40px] rounded-xl grid place-items-center text-xs font-medium text-center px-1 ${
                m.built ? 'bg-amber-500 text-[#2a1707]' : 'text-slate-400'
              }`}
            >
              {m.label}
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          Ask First is how Sofey works today. Smart Auto and Full Autopilot are not built yet <SoonTag />. Money and messages always ask first.
        </p>
      </section>

      <section aria-label="Hands-free and extras" className="space-y-2">
        <h3 className={h3}>Hands-free &amp; extras</h3>
        {extrasSlot}
        <button type="button" className={row} onClick={onOpenHome}>
          <span className={icon}><Moon className="w-5 h-5" /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">Living avatar home</span>
            <span className="block text-xs text-slate-500 dark:text-slate-400">Full-screen avatar, clock, gestures</span>
          </span>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>
      </section>

      <BackupCard />

      <div className="flex items-center gap-3 pt-2" role="separator" aria-label="Advanced">
        <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
        <span className="text-[11px] font-bold tracking-widest uppercase text-slate-500">Advanced</span>
        <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400 -mt-3">Online API key, CPU threads, voice pitch and speed.</p>
      <GeminiKeyCard />
      <section aria-label="CPU threads" className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold">CPU threads</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">For the on-device model. Takes effect the next time the model loads.</p>
          </div>
          <select
            value={threads}
            onChange={(e) => { const n = Number(e.target.value); setThreads(n); setCpuThreadsPref(n); }}
            aria-label="CPU threads"
            className="min-h-[44px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm shrink-0"
          >
            <option value={0}>Auto</option>
            {[2, 3, 4, 5, 6, 8].map((n) => (<option key={n} value={n}>{n}</option>))}
          </select>
        </div>
      </section>
      {advancedSlot}
      <button type="button" className={row} onClick={() => onNavigate('companion')}>
        <span className={icon}><Sliders className="w-5 h-5" /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">Call styles and personality calibration</span>
          <span className="block text-xs text-slate-500 dark:text-slate-400">Call voices, briefing voices, older controls</span>
        </span>
        <ChevronRight className="w-4 h-4 text-slate-400" />
      </button>
      <p className="pt-2 pb-1 text-center text-xs text-slate-500 dark:text-slate-400" aria-label="App version">
        Sofey {typeof __SOFEY_VERSION__ === 'string' ? __SOFEY_VERSION__ : '?'} (version code {typeof __SOFEY_CODE__ === 'string' ? __SOFEY_CODE__ : '?'}) · build {typeof __SOFEY_BUILD__ === 'string' ? __SOFEY_BUILD__ : 'dev'}
      </p>
    </div>
  );
};
