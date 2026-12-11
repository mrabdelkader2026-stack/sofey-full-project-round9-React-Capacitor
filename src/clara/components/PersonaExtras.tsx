import React, { useEffect, useState } from 'react';
import { Check, Play, RotateCcw, Trash2, Upload, Volume2 } from 'lucide-react';
import type { CompanionProfile } from '../types';
import { DEFAULT_PROFILE } from '../data/defaults';
import { EXPRESSION_LABEL, LOOKS, getLookId, pinExpression, react, setIntroEnabled, type Expression } from '../lib/looks';
import {
  CLIPS_EVENT,
  PERSONA_EVENT,
  PROACTIVE_EVENT,
  allPersonas,
  activePersonaId,
  loadClipOverrides,
  loadCustomPersonas,
  proactiveEnabled,
  saveCustomPersonas,
  setActivePersonaId,
  setClipOverride,
  setProactiveEnabled,
  type SavedPersona,
} from '../lib/personaExtras';
import { CLIP_ACCEPT, customClipUrl, removeCustomClip, setCustomClip, useCustomClips } from '../lib/customClips';

type Patch = (p: Partial<CompanionProfile>) => void;

const panel = 'rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 min-w-0';
const h3 = 'text-[11px] font-bold tracking-widest uppercase text-amber-600 dark:text-amber-400';
const SoonBadge = () => (
  <span className="ml-2 text-[9px] font-bold tracking-wide uppercase rounded bg-amber-400 text-[#2a1707] px-1.5 py-0.5">Coming soon</span>
);
const NoteTag = ({ children }: { children: React.ReactNode }) => (
  <span className="ml-2 text-[10px] font-semibold rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 px-2 py-0.5">{children}</span>
);

function useTick(events: string[]) {
  const [, setN] = useState(0);
  useEffect(() => {
    const h = () => setN((n) => n + 1);
    events.forEach((e) => window.addEventListener(e, h));
    return () => events.forEach((e) => window.removeEventListener(e, h));
  }, []);
}

/* ---------- Hear her now ---------- */
export const HearHerNow: React.FC<{ name: string; playing: boolean; onSpeak: (t: string, id: string) => void; onStop: () => void }> = ({ name, playing, onSpeak, onStop }) => (
  <section className={`${panel} flex flex-wrap items-center gap-2`} aria-label="Hear her now">
    <div className="basis-full">
      <p className="text-sm font-semibold">Hear her now</p>
      <p className="text-xs text-slate-500 dark:text-slate-400">Plays a short line with the voice and tone you picked.</p>
    </div>
    <button
      type="button"
      onClick={() => (playing ? onStop() : onSpeak(`Hi, it is ${name}. This is how I sound right now.`, 'hear-her-en'))}
      className="min-h-[44px] px-4 rounded-xl bg-amber-500 text-[#2a1707] text-sm font-semibold inline-flex items-center gap-2"
    >
      <Volume2 className="w-4 h-4" /> {playing ? 'Stop' : 'English'}
    </button>
    <button
      type="button"
      onClick={() => onSpeak(`مرحبا، أنا ${name}. هكذا يكون صوتي الآن.`, 'hear-her-ar')}
      className="min-h-[44px] px-4 rounded-xl border border-amber-500/60 text-sm font-semibold inline-flex items-center gap-2"
    >
      <Volume2 className="w-4 h-4" /> عربي
    </button>
  </section>
);

/* ---------- Tone sliders ---------- */
const SLIDERS = [
  { key: 'warmth', label: 'Warmth & Empathy' },
  { key: 'humor', label: 'Humor & Wit' },
  { key: 'playfulness', label: 'Playfulness & Charm' },
  { key: 'expressiveness', label: 'Expressiveness & Detail' },
  { key: 'conciseness', label: 'Short answers' },
] as const;

export const ToneCard: React.FC<{ profile: CompanionProfile; onUpdateProfile: Patch }> = ({ profile, onUpdateProfile }) => (
  <section aria-label="Conversation tone" className={panel}>
    <h3 className={h3}>Conversation tone</h3>
    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
      Shapes how she talks. Applies to the on-device model; online replies use Warmth, Humor and Short answers.
    </p>
    <div className="mt-3 space-y-3">
      {SLIDERS.map(({ key, label }) => (
        <label key={key} className="flex items-center gap-3 text-sm text-slate-700 dark:text-slate-200">
          <span className="w-[8.5rem] shrink-0 leading-tight">{label}</span>
          <input
            type="range"
            min={1}
            max={10}
            value={profile[key] ?? DEFAULT_PROFILE[key]}
            onChange={(e) => onUpdateProfile({ [key]: Number(e.target.value) } as Partial<CompanionProfile>)}
            className="flex-1 min-w-0 accent-amber-500"
            aria-label={label}
          />
          <span className="w-5 text-right font-mono text-xs tabular-nums">{profile[key] ?? DEFAULT_PROFILE[key]}</span>
        </label>
      ))}
    </div>
  </section>
);

/* ---------- Personas (built-in + your own). Each keeps its tone and voice. ---------- */
export const PersonasCard: React.FC<{ profile: CompanionProfile; onUpdateProfile: Patch }> = ({ profile, onUpdateProfile }) => {
  useTick([PERSONA_EVENT]);
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const list = allPersonas();
  const activeId = activePersonaId();

  // The active persona remembers edits to its own tone and voice.
  useEffect(() => {
    if (!activeId || activeId.startsWith('b-')) return;
    const cur = loadCustomPersonas();
    const i = cur.findIndex((p) => p.id === activeId);
    const existing = cur[i];
    if (!existing) return;
    const t = {
      warmth: profile.warmth, humor: profile.humor, playfulness: profile.playfulness ?? 7,
      expressiveness: profile.expressiveness ?? 6, conciseness: profile.conciseness,
    };
    const same =
      JSON.stringify(existing.tone) === JSON.stringify(t) &&
      existing.voiceName === profile.voiceName &&
      existing.voiceTone === profile.voiceTone;
    if (same) return;
    cur[i] = { ...existing, tone: t, voiceName: profile.voiceName, voiceTone: profile.voiceTone };
    saveCustomPersonas(cur);
  }, [profile.warmth, profile.humor, profile.playfulness, profile.expressiveness, profile.conciseness, profile.voiceName, profile.voiceTone, activeId]);

  const apply = (p: SavedPersona) => {
    onUpdateProfile({ ...p.tone, ...(p.voiceName ? { voiceName: p.voiceName } : {}), ...(p.voiceTone ? { voiceTone: p.voiceTone } : {}) });
    setActivePersonaId(p.id);
  };
  const create = () => {
    const nm = name.trim().slice(0, 24);
    if (!nm) return;
    const p: SavedPersona = {
      id: `p-${Date.now()}`, name: nm, note: note.trim().slice(0, 160),
      tone: { warmth: profile.warmth, humor: profile.humor, playfulness: profile.playfulness ?? 7, expressiveness: profile.expressiveness ?? 6, conciseness: profile.conciseness },
      voiceName: profile.voiceName, voiceTone: profile.voiceTone,
    };
    saveCustomPersonas([...loadCustomPersonas(), p]);
    setActivePersonaId(p.id);
    setName('');
    setNote('');
  };
  const remove = (id: string) => {
    saveCustomPersonas(loadCustomPersonas().filter((p) => p.id !== id));
    if (activeId === id) setActivePersonaId(null);
  };

  return (
    <section aria-label="Personas" className={panel}>
      <h3 className={h3}>Personas</h3>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        Pick one, or save your own. Each persona remembers its tone and voice.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {list.map((p) => {
          const on = activeId === p.id;
          return (
            <span key={p.id} className="inline-flex items-center">
              <button
                type="button"
                onClick={() => apply(p)}
                aria-pressed={on}
                className={`min-h-[40px] px-4 rounded-full text-xs font-semibold border inline-flex items-center gap-1.5 ${
                  on ? 'bg-amber-100 dark:bg-amber-950 border-transparent sofey-selected text-amber-900 dark:text-amber-100' : 'border-slate-300 dark:border-slate-700'
                } ${p.builtin ? '' : 'rounded-r-none'}`}
              >
                {on && <Check className="w-3.5 h-3.5" />} {p.name}
              </button>
              {!p.builtin && (
                <button
                  type="button"
                  onClick={() => remove(p.id)}
                  aria-label={`Delete ${p.name}`}
                  className="min-h-[40px] w-9 rounded-r-full border border-l-0 border-slate-300 dark:border-slate-700 grid place-items-center text-slate-500"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </span>
          );
        })}
      </div>
      <div className="mt-4 space-y-2">
        <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Save the current tone and voice as a new persona</p>
        <input
          value={name}
          maxLength={24}
          onChange={(e) => setName(e.target.value)}
          placeholder="Persona name"
          className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
        />
        <input
          value={note}
          maxLength={160}
          onChange={(e) => setNote(e.target.value)}
          placeholder="About her (optional), e.g. a calm study partner"
          className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
        />
        <button
          type="button"
          onClick={create}
          disabled={!name.trim()}
          className="min-h-[44px] px-4 rounded-xl bg-amber-500 text-[#2a1707] text-sm font-semibold disabled:opacity-50"
        >
          Save persona
        </button>
      </div>
    </section>
  );
};

/* ---------- Mood video pack ---------- */
const STATES: Array<{ key: string; label: string; expr?: Expression }> = [
  { key: 'idle', label: 'Idle', expr: 'idle' },
  { key: 'calm', label: 'Calm', expr: 'calm' },
  { key: 'happy', label: 'Happy', expr: 'happy' },
  { key: 'shy', label: 'Shy', expr: 'shy' },
  { key: 'listening', label: 'Listening' },
  { key: 'thinking', label: 'Thinking', expr: 'thinking' },
  { key: 'speaking', label: 'Speaking' },
];

const GESTURE_CLIPS: Array<{ key: string; label: string; expr: Expression }> = [
  { key: 'wave', label: 'Wave', expr: 'happy' },
  { key: 'think', label: 'Think', expr: 'thinking' },
  { key: 'nod', label: 'Nod', expr: 'calm' },
  { key: 'smile', label: 'Smile', expr: 'joyful' },
];

export const MoodPackCard: React.FC = () => {
  useTick([CLIPS_EVENT]);
  const clipsVersion = useCustomClips();
  const [clipBump, setClipBump] = React.useState(0);
  const bump = () => setClipBump((n) => n + 1);
  void clipsVersion;
  void clipBump;
  const look = LOOKS.find((l) => l.id === getLookId()) || LOOKS[0];
  if (!look) return null;
  const ov = loadClipOverrides();
  const bundled = look.clips;
  const hasAny = Object.keys(ov).length > 0;
  return (
    <section aria-label="Mood video pack" className={panel}>
      <h3 className={h3}>Mood video pack &amp; expressions</h3>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        {look.name} ships with {bundled.length} clips ({bundled.map((c) => EXPRESSION_LABEL[c]).join(', ')}). Other moods reuse the closest clip. Pick which clip each mood plays. Works offline.
      </p>
      <ul className="mt-3 space-y-2">
        {STATES.map((s) => {
          if (!s.expr) {
            return (
              <li key={s.key} className="flex items-center gap-2 min-h-[44px] text-sm text-slate-500 dark:text-slate-400">
                <span className="w-24 shrink-0 font-medium text-slate-700 dark:text-slate-200">{s.label}</span>
                <span className="text-xs">{s.key === 'listening' ? 'Uses the Calm clip' : 'Uses her current mood clip while she talks'}</span>
              </li>
            );
          }
          const cur = ov[s.expr] || '';
          return (
            <li key={s.key} className="flex items-center gap-2 min-h-[44px]">
              <span className="w-24 shrink-0 text-sm font-medium text-slate-700 dark:text-slate-200">{s.label}</span>
              <select
                value={cur}
                onChange={(e) => setClipOverride(s.expr as string, e.target.value || null)}
                aria-label={`${s.label} clip`}
                className="flex-1 min-w-0 min-h-[40px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              >
                <option value="">Automatic</option>
                {bundled.map((c) => (
                  <option key={c} value={c}>{EXPRESSION_LABEL[c]} clip</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => { pinExpression(null); react(s.expr as Expression, 6000); }}
                aria-label={`Play ${s.label}`}
                className="min-h-[40px] w-10 rounded-xl border border-slate-300 dark:border-slate-700 grid place-items-center"
              >
                <Play className="w-4 h-4" />
              </button>
            </li>
          );
        })}
      </ul>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
        <button
          type="button"
          disabled={!hasAny}
          onClick={() => Object.keys(ov).forEach((k) => setClipOverride(k, null))}
          className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 inline-flex items-center gap-1.5 disabled:opacity-50"
        >
          <RotateCcw className="w-3.5 h-3.5" /> Reset
        </button>
      </div>
      <div className="mt-3 space-y-2">
        <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">Your own clips from this phone</p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          MP4 or WebM, kept on the phone only. A clip you add here plays for that expression everywhere, including the Wave / Think / Nod / Smile buttons on the home screen.
        </p>
        {GESTURE_CLIPS.map(({ key, label, expr }) => (
          <div key={key} className="flex items-center gap-2 min-h-[44px]">
            <span className="w-24 shrink-0 text-sm font-medium text-slate-700 dark:text-slate-200">{label}</span>
            <span className="flex-1 min-w-0 text-xs text-slate-500 dark:text-slate-400 truncate">
              {customClipUrl(`expression:${expr}`) ? 'Your clip is set' : 'Bundled clip'}
            </span>
            <label className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 inline-flex items-center gap-1.5 text-xs cursor-pointer">
              <Upload className="w-3.5 h-3.5" /> Choose
              <input
                type="file"
                accept={CLIP_ACCEPT}
                className="hidden"
                onChange={(ev) => {
                  const file = ev.target.files?.[0];
                  ev.target.value = '';
                  if (!file) return;
                  void setCustomClip(`expression:${expr}`, file)
                    .then(() => bump())
                    .catch((err) => alert((err as Error).message));
                }}
              />
            </label>
            <button
              type="button"
              onClick={() => void removeCustomClip(`expression:${expr}`).then(() => bump())}
              aria-label={`Clear ${label} clip`}
              className="min-h-[40px] w-9 rounded-xl border border-slate-300 dark:border-slate-700 grid place-items-center"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </section>
  );
};

/* ---------- Companion behavior + reset ---------- */
const Toggle: React.FC<{ label: string; sub?: string; on: boolean; onChange: (v: boolean) => void }> = ({ label, sub, on, onChange }) => (
  <label className="flex items-center gap-3 min-h-[48px] py-1">
    <span className="min-w-0 flex-1">
      <span className="block text-sm font-medium text-slate-800 dark:text-slate-100">{label}</span>
      {sub && <span className="block text-xs text-slate-500 dark:text-slate-400">{sub}</span>}
    </span>
    <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="w-5 h-5 accent-amber-500 shrink-0" />
  </label>
);

export const BehaviorCard: React.FC<{ personaName: string; onUpdateProfile: Patch }> = ({ personaName, onUpdateProfile }) => {
  useTick([PROACTIVE_EVENT]);
  const [done, setDone] = useState(false);
  const reset = () => {
    if (!window.confirm('Reset her tone, voice choices, persona and behavior switches to the defaults? Her name, memory, chats and backups are not touched.')) return;
    onUpdateProfile({
      warmth: DEFAULT_PROFILE.warmth, humor: DEFAULT_PROFILE.humor, playfulness: DEFAULT_PROFILE.playfulness,
      expressiveness: DEFAULT_PROFILE.expressiveness, conciseness: DEFAULT_PROFILE.conciseness,
      voiceName: DEFAULT_PROFILE.voiceName, secondaryVoiceName: DEFAULT_PROFILE.secondaryVoiceName,
      voiceStyle: DEFAULT_PROFILE.voiceStyle, voiceTone: DEFAULT_PROFILE.voiceTone,
    });
    setActivePersonaId(null);
    setProactiveEnabled(true);
    setIntroEnabled(true);
    Object.keys(loadClipOverrides()).forEach((k) => setClipOverride(k, null));
    setDone(true);
    window.setTimeout(() => setDone(false), 3000);
  };
  return (
    <section aria-label="Companion behavior" className={panel}>
      <h3 className={h3}>Companion behavior</h3>
      <div className="mt-1 divide-y divide-slate-100 dark:divide-slate-800">
        <Toggle
          label="Proactive suggestions"
          sub={`${personaName} may offer check-ins and nudges in Tasks. Nothing is sent without you.`}
          on={proactiveEnabled()}
          onChange={setProactiveEnabled}
        />
      </div>
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
        Using her name with a look and the animated intro are in the appearance card above. Memory is in Settings.
      </p>
      <button
        type="button"
        onClick={reset}
        className="mt-3 min-h-[44px] px-4 rounded-xl border border-rose-300 text-rose-600 dark:text-rose-300 text-sm font-semibold inline-flex items-center gap-2"
      >
        <RotateCcw className="w-4 h-4" /> Reset her to default settings
      </button>
      {done && <p role="status" className="mt-2 text-xs text-emerald-600">Done. Persona settings are back to the defaults.</p>}
    </section>
  );
};
