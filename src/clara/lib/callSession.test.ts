import { beforeEach, describe, expect, it } from 'vitest';
import {
  RESTORE_MAX_AGE_MS,
  clearCallSession,
  lastTurns,
  newCallId,
  readCallSession,
  restorableCallSession,
  saveCallSession,
  type CallSessionPatch,
} from './callSession';

const patch = (over: Partial<CallSessionPatch> = {}): CallSessionPatch => ({
  id: 'call-test-1',
  open: true,
  phase: 'listening',
  voicePhase: 'listening',
  lang: 'ar-EG',
  muted: false,
  startedAt: 1_000,
  transcript: [
    { role: 'assistant', text: 'Good evening, I missed you.' },
    { role: 'user', text: 'I had a long day' },
  ],
  ...over,
});

beforeEach(() => {
  window.localStorage.clear();
});

describe('call session persistence', () => {
  it('keeps that a call was open, its phase, language and the conversation', () => {
    saveCallSession(patch());
    const s = readCallSession();
    expect(s).toMatchObject({ id: 'call-test-1', open: true, phase: 'listening', lang: 'ar-EG', muted: false });
    expect(s?.transcript).toHaveLength(2);
    expect(s?.version).toBe(1);
  });

  it('offers back an open call that has something in it', () => {
    saveCallSession(patch());
    expect(restorableCallSession()?.id).toBe('call-test-1');
  });

  it('never offers back a call that was hung up', () => {
    saveCallSession(patch({ open: false }));
    expect(restorableCallSession()).toBeNull();
  });

  it('never offers back a call that ended with nothing said', () => {
    saveCallSession(patch({ transcript: [], phase: 'listening' }));
    expect(restorableCallSession()).toBeNull();
  });

  it('drops a call that is too old to be the same call', () => {
    saveCallSession(patch());
    const later = Date.now() + RESTORE_MAX_AGE_MS + 1000;
    expect(restorableCallSession(later)).toBeNull();
    expect(readCallSession()).toBeNull(); // and it is cleaned up, not left to reappear
  });

  it('survives corrupt storage without throwing', () => {
    window.localStorage.setItem('sofey_call_session_v1', '{not json');
    expect(readCallSession()).toBeNull();
    expect(restorableCallSession()).toBeNull();
  });

  it('clears on hang-up', () => {
    saveCallSession(patch());
    clearCallSession();
    expect(readCallSession()).toBeNull();
  });

  it('keeps the last turns for the restored screen', () => {
    saveCallSession(
      patch({
        transcript: Array.from({ length: 10 }, (_, i) => ({ role: i % 2 ? 'user' : 'assistant', text: `line ${i}` })),
      })
    );
    const s = readCallSession()!;
    expect(lastTurns(s, 6).map((t) => t.text)).toEqual(['line 4', 'line 5', 'line 6', 'line 7', 'line 8', 'line 9']);
  });

  it('makes a fresh id per call', () => {
    expect(newCallId()).not.toBe(newCallId());
  });
});
