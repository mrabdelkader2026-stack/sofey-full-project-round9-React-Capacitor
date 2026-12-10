/**
 * voicePhase.ts — the ONE voice phase machine.
 *
 * Four surfaces in this app talk and listen: the offline call, chat dictation,
 * the live (Gemini) call and the "hey Sofey" wake word. Before this file each
 * one carried its own idea of what "listening" or "speaking" meant, so a fix in
 * one never reached the others.
 *
 * This module is pure TypeScript: no React, no Capacitor, no timers, no audio.
 * It holds the six phases every voice surface can be in and the transition
 * table between them. A surface reports events; the table decides the phase.
 *
 * Who uses it today (Phase B):
 *   - the offline call  (callLoop.ts reduces through this table)
 *   - chat dictation    (AssistantChatView.tsx)
 *
 * Still on their own models, deliberately, and next round's work:
 *   - the live call     (LivePhoneCallModal.tsx)
 *   - the wake word     (handsFree.ts: off / listening / awake / error)
 *
 * A transition that is not in the table is NOT applied: a late promise from a
 * torn-down turn can never knock a surface out of a newer turn's state.
 */

export type VoicePhase = 'idle' | 'listening' | 'thinking' | 'speaking' | 'interrupted' | 'error';

export const VOICE_PHASES: readonly VoicePhase[] = [
  'idle',
  'listening',
  'thinking',
  'speaking',
  'interrupted',
  'error',
];

export type VoiceEvent =
  | { type: 'open' }
  | { type: 'start-listening' }
  | { type: 'heard'; text?: string }
  | { type: 'silence' }
  | { type: 'listen-retry' }
  | { type: 'reply'; text?: string }
  | { type: 'think-failed' }
  | { type: 'speak-started' }
  | { type: 'speak-finished' }
  | { type: 'interrupt' }
  | { type: 'barge-in'; text?: string }
  | { type: 'mute'; muted: boolean }
  | { type: 'fail'; reason?: string }
  | { type: 'reset' };

/**
 * Where each event is allowed to happen. Everything not listed here is dropped.
 *
 * Notes that matter on a real phone:
 *  - `heard` only counts while we are actually listening, so a recogniser that
 *    resolves late cannot inject words into a turn that already ended.
 *  - only one surface speaks at a time: `speak-started` is legal in `idle`
 *    (the opening greeting) and in `speaking` (the next sentence).
 *  - a silent turn is normal: `silence` keeps the phase, it does not error.
 */
const LEGAL: Record<VoiceEvent['type'], readonly VoicePhase[]> = {
  open: ['idle', 'listening', 'thinking', 'speaking', 'interrupted', 'error'],
  'start-listening': ['idle', 'listening', 'thinking', 'speaking'],
  heard: ['listening'],
  silence: ['listening'],
  'listen-retry': ['idle', 'listening'],
  reply: ['thinking'],
  'think-failed': ['thinking'],
  'speak-started': ['idle', 'speaking'],
  'speak-finished': ['speaking'],
  interrupt: ['thinking', 'speaking'],
  'barge-in': ['speaking'],
  mute: ['listening', 'thinking', 'speaking'],
  fail: ['idle', 'listening', 'thinking', 'speaking', 'interrupted', 'error'],
  reset: ['idle', 'listening', 'thinking', 'speaking', 'interrupted', 'error'],
};

const NEXT: Record<VoiceEvent['type'], VoicePhase> = {
  open: 'idle',
  'start-listening': 'listening',
  heard: 'thinking',
  silence: 'listening',
  'listen-retry': 'listening',
  reply: 'speaking',
  'think-failed': 'listening',
  'speak-started': 'speaking',
  'speak-finished': 'listening',
  interrupt: 'interrupted',
  'barge-in': 'interrupted',
  mute: 'listening',
  fail: 'error',
  reset: 'idle',
};

export function isLegalVoiceEvent(phase: VoicePhase, event: VoiceEvent): boolean {
  return LEGAL[event.type].includes(phase);
}

export function reduceVoice(phase: VoicePhase, event: VoiceEvent): VoicePhase {
  if (!isLegalVoiceEvent(phase, event)) return phase;
  return NEXT[event.type];
}

/** Tells you whether the event did anything, and where it landed. */
export function stepVoice(
  phase: VoicePhase,
  event: VoiceEvent
): { phase: VoicePhase; changed: boolean; ignored: boolean } {
  const legal = isLegalVoiceEvent(phase, event);
  const next = legal ? NEXT[event.type] : phase;
  return { phase: next, changed: legal && next !== phase, ignored: !legal };
}

/** True while she is talking: the only phase where being talked over makes sense. */
export function canBargeIn(phase: VoicePhase): boolean {
  return phase === 'speaking';
}

/** True while a tap on the speaker button should stop her. */
export function canInterruptVoice(phase: VoicePhase): boolean {
  return phase === 'speaking' || phase === 'thinking';
}

/**
 * Start listening from wherever we are, including from `error`: a tap on the
 * mic is always an attempt to listen again, and it must not need a special case
 * at every call site.
 */
export function beginListening(phase: VoicePhase): VoicePhase {
  if (isLegalVoiceEvent(phase, { type: 'start-listening' })) {
    return reduceVoice(phase, { type: 'start-listening' });
  }
  return reduceVoice(reduceVoice(phase, { type: 'reset' }), { type: 'start-listening' });
}

/** The offline call's own phase names, kept because its UI and tests use them. */
export type CallPhaseLike = 'starting' | 'listening' | 'thinking' | 'speaking' | 'error';

export function voiceFromCall(phase: CallPhaseLike): VoicePhase {
  switch (phase) {
    case 'listening':
    case 'thinking':
    case 'speaking':
    case 'error':
      return phase;
    default:
      return 'idle';
  }
}

/**
 * `interrupted` maps back to `listening`: on the call screen she is listening
 * again the moment she is cut off, so the label is truthful right away.
 */
export function callFromVoice(phase: VoicePhase): CallPhaseLike {
  switch (phase) {
    case 'listening':
    case 'thinking':
    case 'speaking':
    case 'error':
      return phase;
    case 'interrupted':
      return 'listening';
    default:
      return 'starting';
  }
}

/** The call's event names, structurally typed so this module never imports callLoop. */
export type CallLikeEvent =
  | { type: 'open' }
  | { type: 'listening-started' }
  | { type: 'heard'; text: string }
  | { type: 'silence' }
  | { type: 'listen-failed'; retryable: boolean }
  | { type: 'reply'; text: string }
  | { type: 'think-failed' }
  | { type: 'speak-started' }
  | { type: 'speak-finished' }
  | { type: 'interrupt' }
  | { type: 'barge-in'; text: string }
  | { type: 'mute-changed'; muted: boolean };

export function voiceEventFromCall(ev: CallLikeEvent): VoiceEvent {
  switch (ev.type) {
    case 'listening-started':
      return { type: 'start-listening' };
    case 'listen-failed':
      return ev.retryable ? { type: 'listen-retry' } : { type: 'fail' };
    case 'mute-changed':
      return { type: 'mute', muted: ev.muted };
    case 'heard':
      return { type: 'heard', text: ev.text };
    case 'reply':
      return { type: 'reply', text: ev.text };
    case 'barge-in':
      return { type: 'barge-in', text: ev.text };
    default:
      return { type: ev.type } as VoiceEvent;
  }
}

/** What the user sees, in words, for a phase. One vocabulary for every surface. */
export const VOICE_PHASE_LABEL: Record<VoicePhase, string> = {
  idle: 'Ready',
  listening: 'Listening',
  thinking: 'Thinking',
  speaking: 'Speaking',
  interrupted: 'Listening',
  error: 'Issue',
};
