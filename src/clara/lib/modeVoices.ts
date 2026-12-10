/**
 * Stage 10: per-personality offline voice settings. Each assistant mode can
 * have its own phone voice, pitch and speed, used by the offline (device)
 * voice. Anything left unset falls back to the default offline voice chosen
 * in the Her tab. This only affects the phone's own TTS voices; the online
 * Gemini voices are untouched.
 */
import type { AssistantMode } from '../types';

export interface ModeVoice {
  /** null = use the default offline voice */
  voiceURI: string | null;
  pitch: number;
  rate: number;
}

export const VOICE_MODES: Array<{ id: AssistantMode; label: string; help: string }> = [
  { id: 'assistant', label: 'Assist', help: 'Clear and efficient' },
  { id: 'companion', label: 'Friend', help: 'Warm and relaxed' },
  { id: 'girlfriend', label: 'Her', help: 'Soft and affectionate' },
  { id: 'adaptive', label: 'Mix', help: 'Follows your default voice' },
];

/** Tone presets: just pitch and speed. Honest: the phone voice cannot change emotion, only these two knobs. */
export const TONE_PRESETS: Array<{ id: string; label: string; pitch: number; rate: number }> = [
  { id: 'professional', label: 'Professional', pitch: 0.95, rate: 1.05 },
  { id: 'calm', label: 'Calm', pitch: 0.98, rate: 0.88 },
  { id: 'warm', label: 'Warm', pitch: 1.05, rate: 0.95 },
  { id: 'bright', label: 'Bright', pitch: 1.2, rate: 1.05 },
  { id: 'soft', label: 'Soft', pitch: 1.1, rate: 0.82 },
];

export const MODE_DEFAULTS: Record<AssistantMode, ModeVoice> = {
  assistant: { voiceURI: null, pitch: 0.95, rate: 1.05 },
  companion: { voiceURI: null, pitch: 1.05, rate: 0.95 },
  girlfriend: { voiceURI: null, pitch: 1.1, rate: 0.85 },
  adaptive: { voiceURI: null, pitch: 1.05, rate: 0.95 },
};

const KEY = 'sofey_mode_voices_v1';
export const MODE_VOICE_EVENT = 'sofey-mode-voice-change';

type Saved = Partial<Record<AssistantMode, Partial<ModeVoice>>>;

function read(): Saved {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}') || {};
  } catch {
    return {};
  }
}

function clamp(n: unknown, lo: number, hi: number, fallback: number): number {
  const v = Number(n);
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
}

export function getModeVoice(mode: AssistantMode): ModeVoice {
  const d = MODE_DEFAULTS[mode] || MODE_DEFAULTS.adaptive;
  const s = read()[mode] || {};
  return {
    voiceURI: typeof s.voiceURI === 'string' && s.voiceURI ? s.voiceURI : null,
    pitch: clamp(s.pitch, 0.7, 1.4, d.pitch),
    rate: clamp(s.rate, 0.6, 1.3, d.rate),
  };
}

export function setModeVoice(mode: AssistantMode, patch: Partial<ModeVoice>): ModeVoice {
  const saved = read();
  saved[mode] = { ...getModeVoice(mode), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
    window.dispatchEvent(new Event(MODE_VOICE_EVENT));
  } catch {
    // storage full or non-DOM environment
  }
  return getModeVoice(mode);
}

export function resetModeVoice(mode: AssistantMode): ModeVoice {
  const saved = read();
  delete saved[mode];
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
    window.dispatchEvent(new Event(MODE_VOICE_EVENT));
  } catch {
    // ignore
  }
  return getModeVoice(mode);
}

/** The mode the chat is in right now; set by the app when the mode changes. */
let activeMode: AssistantMode | null = null;
export function setActiveVoiceMode(mode: AssistantMode): void {
  activeMode = mode;
}
export function getActiveVoiceMode(): AssistantMode | null {
  return activeMode;
}

/** True when the user has customised this mode (so it overrides the default offline voice). */
export function hasModeOverride(mode: AssistantMode): boolean {
  return Boolean(read()[mode]);
}
