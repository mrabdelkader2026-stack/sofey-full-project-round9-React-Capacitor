/**
 * callSession.ts — a call survives the app being killed.
 *
 * Before this file, Android could reclaim the app mid-call and everything about
 * that call was gone: it was not open any more, the phase was lost and so was
 * every line of the conversation. The user had to start over.
 *
 * What is stored: that a call was open, the phase it was in, the language, mute,
 * when it started, and the transcript so far. It is written while the call runs
 * (throttled) so a process kill, which gives no chance to save, still leaves the
 * last known state behind.
 *
 * What is NOT stored, deliberately: anything that could take the microphone on
 * relaunch. A restored call is a paused call: the component shows it with its
 * conversation and waits for the user to tap Resume before any recogniser or
 * TTS starts. A call that is only being displayed must never hold the mic or
 * keep hands-free parked.
 */
import type { VoicePhase } from './voicePhase';

export interface StoredCallTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface CallSessionState {
  version: 1;
  /** One call. A resumed call keeps its id so it is the same call, not a new one. */
  id: string;
  open: boolean;
  /** The call loop's phase when it was last saved. */
  phase: string;
  voicePhase: VoicePhase;
  lang: string;
  muted: boolean;
  startedAt: number;
  savedAt: number;
  transcript: StoredCallTurn[];
}

const KEY = 'sofey_call_session_v1';
export const CALL_SESSION_EVENT = 'sofey-call-session';

/** A call older than this is treated as ended, not restored. */
export const RESTORE_MAX_AGE_MS = 6 * 60 * 60 * 1000;

export type CallSessionPatch = Omit<CallSessionState, 'version' | 'savedAt'>;

function store(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

function emit(): void {
  try {
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(CALL_SESSION_EVENT));
  } catch {
    // no DOM: state is still written
  }
}

export function newCallId(): string {
  return `call-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Write the current state. Cheap enough to call on every turn. */
export function saveCallSession(patch: CallSessionPatch): CallSessionState | null {
  const s = store();
  if (!s) return null;
  const next: CallSessionState = { ...patch, version: 1, savedAt: Date.now() };
  try {
    s.setItem(KEY, JSON.stringify(next));
  } catch {
    return null; // storage full: the call keeps running, it just will not survive a kill
  }
  emit();
  return next;
}

export function readCallSession(): CallSessionState | null {
  const s = store();
  if (!s) return null;
  try {
    const raw = s.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CallSessionState;
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.transcript)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearCallSession(): void {
  try {
    store()?.removeItem(KEY);
  } catch {
    // nothing stored
  }
  emit();
}

/**
 * The call to offer back on relaunch, or null. Only an open call that was saved
 * recently and that actually has something in it.
 */
export function restorableCallSession(now = Date.now(), maxAgeMs = RESTORE_MAX_AGE_MS): CallSessionState | null {
  const s = readCallSession();
  if (!s || !s.open) return null;
  if (!Number.isFinite(s.savedAt) || now - s.savedAt > maxAgeMs) {
    clearCallSession();
    return null;
  }
  if (!s.transcript.length && s.phase !== 'speaking' && s.phase !== 'thinking') return null;
  return s;
}

/** The transcript as the call screen renders it, kept to the last N lines. */
export function lastTurns(session: CallSessionState, max = 6): StoredCallTurn[] {
  return session.transcript.filter((t) => t && typeof t.text === 'string' && t.text.trim()).slice(-max);
}
