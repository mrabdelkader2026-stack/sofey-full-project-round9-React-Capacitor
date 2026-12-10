import { beforeEach, describe, expect, it } from 'vitest';
import {
  BARGE_PASS_MS,
  FIRST_AUDIO_PASS_MS,
  clearTimingLog,
  describeTiming,
  formatTimingReport,
  recordBargeLatency,
  recordFirstAudio,
  saveTimingReport,
  setTimingEnabled,
  timingEnabled,
  timingLog,
  timingSummary,
} from './voiceTiming';

beforeEach(() => {
  window.localStorage.clear();
});

describe('voice timing harness', () => {
  it('records nothing at all until the debug toggle is on', () => {
    expect(timingEnabled()).toBe(false);
    expect(recordBargeLatency(1000, 1180)).toBeNull();
    expect(recordFirstAudio(0, 640)).toBeNull();
    expect(timingLog()).toEqual([]);
  });

  it('records the barge-in number the handoff asks for: first speech -> audio stopped', () => {
    setTimingEnabled(true);
    const row = recordBargeLatency(1000, 1180);
    expect(row?.latencyMs).toBe(180);
    expect(timingSummary().barge).toMatchObject({ count: 1, last: 180, best: 180, worst: 180 });
  });

  it('records tap -> first audio separately, and keeps turns in order', () => {
    setTimingEnabled(true);
    recordBargeLatency(0, 190);
    recordFirstAudio(0, 640);
    recordBargeLatency(0, 120);
    const rows = timingLog();
    expect(rows.map((r) => r.kind)).toEqual(['barge', 'first-audio', 'barge']);
    expect(timingSummary().firstAudio.last).toBe(640);
    expect(timingSummary().barge).toMatchObject({ count: 2, last: 120, best: 120, worst: 190 });
  });

  it('refuses a negative or non-finite measurement instead of writing nonsense', () => {
    setTimingEnabled(true);
    expect(recordBargeLatency(500, 400)).toBeNull();
    expect(recordBargeLatency(Number.NaN, 10)).toBeNull();
    expect(timingLog()).toEqual([]);
  });

  it('describes the last turns in one line for the call sheet', () => {
    setTimingEnabled(true);
    expect(describeTiming()).toMatch(/no turns yet/);
    recordBargeLatency(0, 150);
    recordFirstAudio(0, 700);
    expect(describeTiming()).toContain('Barge-in: last 150 ms');
    expect(describeTiming()).toContain('First audio: last 700 ms');
  });

  it('writes a report that states the pass lines and that the numbers are recorded, not claimed', () => {
    setTimingEnabled(true);
    recordBargeLatency(0, 150, 'partial');
    recordFirstAudio(0, 700);
    const text = formatTimingReport();
    expect(text).toContain('recorded, not claimed');
    expect(text).toContain(`pass line in the handoff: ${BARGE_PASS_MS} ms`);
    expect(text).toContain(`pass line in the handoff: ${FIRST_AUDIO_PASS_MS} ms`);
    expect(text).toContain('barge');
    expect(text).toContain('150');
    expect(text).toContain('700');
    expect(text).toContain('partial');
    expect(text).not.toMatch(/met\b/i);
  });

  it('says plainly when there is nothing recorded yet', () => {
    const text = formatTimingReport();
    expect(text).toMatch(/no turns recorded/);
  });

  it('hands back the text on web, where there is no Documents folder', async () => {
    setTimingEnabled(true);
    recordBargeLatency(0, 150);
    const res = await saveTimingReport();
    expect(res.path).toBeNull();
    expect(res.text).toContain('Sofey offline call - voice timings');
  });

  it('clears the log without touching the toggle', () => {
    setTimingEnabled(true);
    recordBargeLatency(0, 150);
    clearTimingLog();
    expect(timingLog()).toEqual([]);
    expect(timingEnabled()).toBe(true);
  });
});
