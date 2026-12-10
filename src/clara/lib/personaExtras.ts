import type { CompanionProfile } from '../types';

/* ----- custom personas: each remembers its own tone and voice ----- */
export interface SavedPersona {
  id: string;
  name: string;
  note: string;
  builtin?: boolean;
  tone: Pick<CompanionProfile, 'warmth' | 'humor' | 'playfulness' | 'expressiveness' | 'conciseness'>;
  // Explicitly `| undefined`: a persona with no chosen voice stores the property as
  // undefined, and exactOptionalPropertyTypes needs the type to say so.
  voiceName?: CompanionProfile['voiceName'] | undefined;
  voiceTone?: CompanionProfile['voiceTone'] | undefined;
}

const KEY = 'sofey_personas_v1';
const ACTIVE = 'sofey_persona_active_v1';
export const PERSONA_EVENT = 'sofey-persona-change';

export const BUILTIN_PERSONAS: SavedPersona[] = [
  { id: 'b-warm', name: 'Warm', note: '', builtin: true, tone: { warmth: 9, humor: 6, playfulness: 6, expressiveness: 7, conciseness: 4 } },
  { id: 'b-focused', name: 'Focused', note: '', builtin: true, tone: { warmth: 5, humor: 3, playfulness: 2, expressiveness: 3, conciseness: 9 } },
  { id: 'b-playful', name: 'Playful', note: '', builtin: true, tone: { warmth: 7, humor: 10, playfulness: 10, expressiveness: 8, conciseness: 5 } },
  { id: 'b-empathetic', name: 'Empathetic', note: '', builtin: true, tone: { warmth: 10, humor: 4, playfulness: 4, expressiveness: 8, conciseness: 6 } },
];

function emit() {
  try { window.dispatchEvent(new Event(PERSONA_EVENT)); } catch { /* no DOM */ }
}

export function loadCustomPersonas(): SavedPersona[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch { return []; }
}
export function saveCustomPersonas(list: SavedPersona[]) {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* full */ }
  emit();
}
export function activePersonaId(): string | null {
  try { return localStorage.getItem(ACTIVE); } catch { return null; }
}
export function setActivePersonaId(id: string | null) {
  try { id ? localStorage.setItem(ACTIVE, id) : localStorage.removeItem(ACTIVE); } catch { /* full */ }
  emit();
}
export function allPersonas(): SavedPersona[] {
  return [...BUILTIN_PERSONAS, ...loadCustomPersonas()];
}
export function activePersonaNote(): string {
  const id = activePersonaId();
  if (!id) return '';
  const p = loadCustomPersonas().find((x) => x.id === id);
  return p?.note?.trim().slice(0, 160) || '';
}

/* ----- proactive suggestions switch ----- */
const PRO = 'sofey_proactive_v1';
export const PROACTIVE_EVENT = 'sofey-proactive-change';
export function proactiveEnabled(): boolean {
  try { return localStorage.getItem(PRO) !== 'off'; } catch { return true; }
}
export function setProactiveEnabled(on: boolean) {
  try { localStorage.setItem(PRO, on ? 'on' : 'off'); } catch { /* full */ }
  try { window.dispatchEvent(new Event(PROACTIVE_EVENT)); } catch { /* no DOM */ }
}

/* ----- mood pack: which bundled clip each state plays ----- */
const CLIPS = 'sofey_clip_overrides_v1';
export const CLIPS_EVENT = 'sofey-clip-overrides-change';
export function loadClipOverrides(): Record<string, string> {
  try {
    const raw = JSON.parse(localStorage.getItem(CLIPS) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch { return {}; }
}
export function setClipOverride(state: string, clip: string | null) {
  const cur = loadClipOverrides();
  if (clip) cur[state] = clip; else delete cur[state];
  try { localStorage.setItem(CLIPS, JSON.stringify(cur)); } catch { /* full */ }
  try { window.dispatchEvent(new Event(CLIPS_EVENT)); } catch { /* no DOM */ }
}
