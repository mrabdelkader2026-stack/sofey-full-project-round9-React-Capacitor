import { describe, expect, it } from 'vitest';
import {
  VOICE_PHASES,
  VOICE_PHASE_LABEL,
  beginListening,
  canBargeIn,
  canInterruptVoice,
  callFromVoice,
  isLegalVoiceEvent,
  reduceVoice,
  stepVoice,
  voiceEventFromCall,
  voiceFromCall,
  type VoiceEvent,
} from './voicePhase';

const events: VoiceEvent[] = [
  { type: 'open' },
  { type: 'start-listening' },
  { type: 'heard', text: 'hello' },
  { type: 'silence' },
  { type: 'listen-retry' },
  { type: 'reply', text: 'hi' },
  { type: 'think-failed' },
  { type: 'speak-started' },
  { type: 'speak-finished' },
  { type: 'interrupt' },
  { type: 'barge-in', text: 'wait' },
  { type: 'mute', muted: true },
  { type: 'fail', reason: 'denied' },
  { type: 'reset' },
];

describe('the one voice phase machine', () => {
  it('has a phase for every state the four surfaces need', () => {
    expect([...VOICE_PHASES]).toEqual(['idle', 'listening', 'thinking', 'speaking', 'interrupted', 'error']);
    for (const p of VOICE_PHASES) expect(VOICE_PHASE_LABEL[p]).toBeTruthy();
  });

  it('never produces a phase outside the set, for any phase and event', () => {
    for (const p of VOICE_PHASES) {
      for (const e of events) {
        expect(VOICE_PHASES).toContain(reduceVoice(p, e));
      }
    }
  });

  it('walks the documented cycle', () => {
    let p = reduceVoice('idle', { type: 'open' });
    expect(p).toBe('idle');
    p = reduceVoice(p, { type: 'start-listening' });
    expect(p).toBe('listening');
    p = reduceVoice(p, { type: 'heard', text: 'hello' });
    expect(p).toBe('thinking');
    p = reduceVoice(p, { type: 'reply', text: 'hi there' });
    expect(p).toBe('speaking');
    p = reduceVoice(p, { type: 'speak-finished' });
    expect(p).toBe('listening');
  });

  it('only counts a transcript while actually listening', () => {
    expect(isLegalVoiceEvent('speaking', { type: 'heard', text: 'late' })).toBe(false);
    expect(isLegalVoiceEvent('thinking', { type: 'heard', text: 'late' })).toBe(false);
    const r = stepVoice('speaking', { type: 'heard', text: 'late' });
    expect(r.ignored).toBe(true);
    expect(r.phase).toBe('speaking');
  });

  it('allows one speaker at a time', () => {
    expect(isLegalVoiceEvent('listening', { type: 'speak-started' })).toBe(false);
    expect(isLegalVoiceEvent('thinking', { type: 'speak-started' })).toBe(false);
    expect(isLegalVoiceEvent('idle', { type: 'speak-started' })).toBe(true);
    expect(isLegalVoiceEvent('speaking', { type: 'speak-started' })).toBe(true);
  });

  it('treats a silent turn as normal, not as a failure', () => {
    expect(reduceVoice('listening', { type: 'silence' })).toBe('listening');
    expect(reduceVoice('listening', { type: 'listen-retry' })).toBe('listening');
    expect(reduceVoice('listening', { type: 'fail' })).toBe('error');
  });

  it('lets the user cut in only while she speaks', () => {
    expect(canBargeIn('speaking')).toBe(true);
    expect(canBargeIn('listening')).toBe(false);
    expect(reduceVoice('speaking', { type: 'barge-in', text: 'stop' })).toBe('interrupted');
    expect(isLegalVoiceEvent('listening', { type: 'barge-in', text: 'x' })).toBe(false);
    expect(canInterruptVoice('speaking')).toBe(true);
    expect(canInterruptVoice('thinking')).toBe(true);
    expect(canInterruptVoice('listening')).toBe(false);
  });

  it('reaches listening from error when the user taps the mic again', () => {
    expect(reduceVoice('error', { type: 'start-listening' })).toBe('error'); // not legal as-is
    expect(beginListening('error')).toBe('listening');
    expect(beginListening('idle')).toBe('listening');
    expect(beginListening('speaking')).toBe('listening');
  });

  it('maps the offline call onto the shared machine without changing its behaviour', () => {
    expect(voiceFromCall('starting')).toBe('idle');
    expect(voiceFromCall('listening')).toBe('listening');
    expect(callFromVoice('idle')).toBe('starting');
    expect(callFromVoice('interrupted')).toBe('listening');
    expect(callFromVoice('speaking')).toBe('speaking');
    // round trip is identity for every call phase
    for (const p of ['starting', 'listening', 'thinking', 'speaking', 'error'] as const) {
      expect(callFromVoice(voiceFromCall(p))).toBe(p);
    }
  });

  it('translates every call event, including the retryable/fatal split', () => {
    expect(voiceEventFromCall({ type: 'listen-failed', retryable: true }).type).toBe('listen-retry');
    expect(voiceEventFromCall({ type: 'listen-failed', retryable: false }).type).toBe('fail');
    expect(voiceEventFromCall({ type: 'listening-started' }).type).toBe('start-listening');
    expect(voiceEventFromCall({ type: 'mute-changed', muted: true }).type).toBe('mute');
    expect(voiceEventFromCall({ type: 'interrupt' }).type).toBe('interrupt');
  });
});
