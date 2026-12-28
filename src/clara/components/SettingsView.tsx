import React, { useEffect, useState } from 'react';
import { ChevronRight, Cpu, Download, Mail, MessageCircle, Moon, Plus, Puzzle, Search, Sliders, Watch } from 'lucide-react';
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
import { ambientEnabled, setAmbientEnabled } from '../lib/ambientPref';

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

/* Espresso/terracotta system: one panel style, one tile style, one row style. */
const section = 'rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 min-w-0';
const h3 = 'font-display text-sm font-bold text-slate-900 dark:text-slate-100 mb-2';
const row =
  'w-full min-h-[52px] flex items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-start';
const icon =
  'w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 grid place-items-center shrink-0';
const tileBase =
  'min-h-[92px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 text-start flex flex-col gap-1 min-w-0';
const pill = 'mt-auto self-start text-[10px] font-semibold rounded-full px-2 py-0.5';
const onPill = `${pill} bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300`;
const offPill = `${pill} bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400`;
const field =
  'w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm';
const toggle = 'w-5 h-5 accent-amber-500 shrink-0';

/**
 * Settings & Engine. One scrolling page in the board order: Connectors, AI model
 * and connection mode (device memory, GGUF, provider key), Voice & loudness,
 * Learning & memory, Our story and companion identity, then Advanced.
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
  const [ambient, setAmbient] = useState(() => ambientEnabled());
  useEffect(() => {
    const h = () => setEnabled(loadEnabledSkills());
    window.addEventListener(SKILLS_EVENT, h);
    return () => window.removeEventListener(SKILLS_EVENT, h);
  }, []);
  const skillsOn = SKILL_CATALOG.filter((s) => s.status !== 'soon' && enabled[s.id]).length;

  return (
    <div className="max-w-2xl mx-auto space-y-4 pb-4">
      <h2 className="font-display text-xl font-bold">Settings &amp; Engine</h2>

      {/* Connectors: four tiles, two per row, dashed "add" tile last. */}
      <section aria-label="Connectors" className="sofey-cv space-y-2">
        <h3 className={h3}>Connectors</h3>
        <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2">
          <button type="button" onClick={() => onNavigate('google')} className={tileBase}>
            <span className="flex items-center gap-1.5 text-sm font-semibold"><Mail className="w-4 h-4 text-amber-600 shrink-0" /> Email &amp; Calendar</span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Sync daily schedule &amp; summaries</span>
            <span className={googleConnected ? onPill : offPill}>{googleConnected ? 'Connected' : 'Not connected'}</span>
          </button>
          <div className={`${tileBase} opacity-80`}>
            <span className="flex items-center gap-1.5 text-sm font-semibold"><Watch className="w-4 h-4 text-amber-600 shrink-0" /> Smartwatch</span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Apple/WearOS. Haptic nudges &amp; wrist controls</span>
            <span className="mt-auto self-start"><SoonTag /></span>
          </div>
          <div className={`${tileBase} opacity-80`}>
            <span className="flex items-center gap-1.5 text-sm font-semibold"><MessageCircle className="w-4 h-4 text-amber-600 shrink-0" /> WhatsApp &amp; Messaging</span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">@sofey incoming notifications, replies with your approval</span>
            <span className="mt-auto self-start"><SoonTag /></span>
          </div>
          <button type="button" onClick={onOpenSkills} className={`${tileBase} border-dashed items-center justify-center text-center`}>
            <Plus className="w-5 h-5 text-amber-600" />
            <span className="text-sm font-semibold">Add Connector</span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Webhooks, Home Assistant, Apps</span>
          </button>
        </div>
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
      </section>

      {/* AI model and connection mode: segmented control, then the board's two cards. */}
      <section aria-label="AI model and connection mode" className="sofey-cv space-y-2">
        <h3 className={h3}>AI Model &amp; Connection Mode</h3>
        <div className="grid grid-cols-[repeat(3,minmax(0,1fr))] gap-1 rounded-xl bg-slate-100 dark:bg-slate-950 p-1" role="group" aria-label="Connection mode">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => onRoutingChange(m.id)}
              aria-pressed={routing === m.id}
              className={`min-h-[44px] rounded-lg text-xs font-semibold px-1 ${routing === m.id ? 'bg-amber-500 text-[#2a1707]' : 'text-slate-600 dark:text-slate-300'}`}
            >
              {m.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">{ROUTING_HELP[routing]} Now: {engineLabel}.</p>
        {aiSlot}
        <div className="sofey-cv space-y-2">
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">Online AI Provider</p>
          <GeminiKeyCard />
        </div>
        <button type="button" className={row} onClick={onOpenEngine}>
          <span className={icon}><Cpu className="w-5 h-5" /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">Engine details</span>
            <span className="block text-xs text-slate-500 dark:text-slate-400">Loaded model, memory, GPU layers and context</span>
          </span>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>
      </section>

      {/* Voice and loudness: boost segments, then the phone voice controls. */}
      <section aria-label="Voice and loudness" className="sofey-cv space-y-2">
        <h3 className={h3}>Voice &amp; Loudness</h3>
        <VoiceLoudnessCard />
        <label className="flex items-center gap-3 min-h-[52px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">Automatically speak text chat replies aloud</span>
            <span className="block text-xs text-slate-500 dark:text-slate-400">Read her answers as they arrive</span>
          </span>
          <input type="checkbox" checked={!!profile.autoSpeak} onChange={(e) => onUpdateProfile({ autoSpeak: e.target.checked })} className={toggle} />
        </label>
        <label className="block rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-3">
          <span className="block text-sm font-semibold">Read-Aloud Tone</span>
          <select
            value={profile.voiceTone}
            onChange={(e) => onUpdateProfile({ voiceTone: e.target.value as CompanionProfile['voiceTone'] })}
            className={`mt-2 ${field}`}
          >
            {VOICE_TONES.map((t) => (
              <option key={t} value={t}>{t.length > 44 ? `${t.slice(0, 42)}…` : t}</option>
            ))}
          </select>
        </label>
        {advancedSlot}
        <button type="button" className={row} onClick={() => onNavigate('persona')}>
          <span className={icon}><Sliders className="w-5 h-5" /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">Her voice and tuning</span>
            <span className="block text-xs text-slate-500 dark:text-slate-400">Voice chips, mood clips and previews are in Persona</span>
          </span>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>
      </section>

      {/* Learning and memory */}
      <section aria-label="Learning and memory" className="sofey-cv space-y-2">
        <h3 className={h3}>Learning &amp; Memory</h3>
        <label className="flex items-center gap-3 min-h-[52px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">Adaptive learning</span>
            <span className="block text-xs text-slate-500 dark:text-slate-400">She remembers what you tell her and uses it later</span>
          </span>
          <input type="checkbox" checked={!!profile.learningEnabled} onChange={(e) => onUpdateProfile({ learningEnabled: e.target.checked })} className={toggle} />
        </label>
        {learningSlot}
        <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2">
          <button type="button" className={`${row} justify-center`} onClick={() => onNavigate('memory')}>
            <span className="text-sm font-semibold">Edit memories</span>
          </button>
          <button type="button" className={`${row} justify-center gap-2`} onClick={onExportData}>
            <Download className="w-4 h-4" />
            <span className="text-sm font-semibold">Export data</span>
          </button>
        </div>
        <button type="button" className={`${row} justify-center`} onClick={() => onNavigate('memory')}>
          <span className="text-sm font-semibold text-rose-600 dark:text-rose-400">Reset memory / forget everything</span>
        </button>
      </section>

      {/* Our story and companion identity */}
      <section aria-label="Our story and companion identity" className={section}>
        <h3 className={h3}>Our Story &amp; Companion Identity</h3>
        <label className="block">
          <span className="block text-xs text-slate-500 dark:text-slate-400">Companion name</span>
          <input
            value={profile.name}
            onChange={(e) => onUpdateProfile({ name: e.target.value })}
            className={`mt-1 ${field}`}
            aria-label="Companion name"
          />
        </label>
        <div className="mt-2 flex items-end gap-2">
          <label className="min-w-0 flex-1">
            <span className="block text-xs text-slate-500 dark:text-slate-400">Our story: milestones, photos, anniversaries</span>
            <button type="button" onClick={() => onNavigate('partner')} className={`mt-1 ${field} text-start`}>
              Open our story
            </button>
          </label>
          <button
            type="button"
            onClick={() => onNavigate('partner')}
            className="min-h-[44px] px-3 rounded-xl bg-amber-500 text-[#2a1707] text-sm font-semibold whitespace-nowrap"
          >
            Add a moment
          </button>
        </div>
      </section>

      {/* Hands-free and extras stay reachable, below the board's sections. */}
      <section aria-label="Hands-free and extras" className="sofey-cv space-y-2">
        <h3 className={h3}>Hands-free &amp; Extras</h3>
        {extrasSlot}
        <button type="button" className={row} onClick={onOpenHome}>
          <span className={icon}><Moon className="w-5 h-5" /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">Living avatar home</span>
            <span className="block text-xs text-slate-500 dark:text-slate-400">Full-screen avatar, clock, gestures</span>
          </span>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>
        <div className="grid grid-cols-[repeat(3,minmax(0,1fr))] gap-1 rounded-xl bg-slate-100 dark:bg-slate-950 p-1">
          {AUTONOMY_MODES.map((m) => (
            <div
              key={m.id}
              className={`min-h-[40px] rounded-lg grid place-items-center text-xs font-medium text-center px-1 ${
                m.built ? 'bg-amber-500 text-[#2a1707]' : 'text-slate-400'
              }`}
            >
              {m.label}
            </div>
          ))}
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Ask First is how Sofey works today. Smart Auto and Full Autopilot are not built yet <SoonTag />. Money and messages always ask first.
        </p>
      </section>

      <BackupCard />

      <div className="flex items-center gap-3 pt-2" role="separator" aria-label="Advanced">
        <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
        <span className="text-[11px] font-bold tracking-widest uppercase text-slate-500">Advanced</span>
        <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
      </div>
      <section aria-label="CPU threads" className={section}>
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
      <section aria-label="Ambient screen" className={section}>
        <label className="flex items-center justify-between gap-3">
          <span className="min-w-0">
            <span className="block text-sm font-semibold">Show the full-screen screen saver</span>
            <span className="block text-xs text-slate-500 dark:text-slate-400">
              Her living-avatar screen after the welcome page and when the app sits idle. Never over a chat or a call.
            </span>
          </span>
          <input
            type="checkbox"
            checked={ambient}
            onChange={(e) => {
              setAmbient(e.target.checked);
              setAmbientEnabled(e.target.checked);
            }}
            aria-label="Show the full-screen screen saver"
            className={toggle}
          />
        </label>
      </section>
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
