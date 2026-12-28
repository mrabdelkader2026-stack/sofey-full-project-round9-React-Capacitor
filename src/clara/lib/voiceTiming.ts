/**
 * voiceTiming.ts — the numbers, measured instead of guessed.
 *
 * The handoff document has two pass lines for the offline call:
 *   - barge-in: 200 ms from the user starting to talk to her audio stopping
 *   - first audio: 800 ms from the tap to her first sound
 *
 * This module records what can actually be observed from JavaScript, per turn,
 * and writes it to a file the user can send on. It does not decide whether a
 * line is met, and nothing in the app claims a number was reached.
 *
 * What IS measured:
 *   - barge: the moment the recogniser handed us the first partial transcript
 *     -> the moment `TextToSpeech.stop()` resolved (native) or `cancel()`
 *     returned (web). That second part is the real platform cost of silencing
 *     her, which is the part that used to be invisible.
 *   - first audio: the moment of the tap (or of the call opening)
 *     -> the moment the TTS call was dispatched with the text.
 *
 * What is NOT measured, and cannot be from here: the actual acoustic onset
 * (the first sample leaving the speaker), and whether the platform's stop()
 * promise resolves before or after the speaker goes quiet. On Android both are
 * inside the native plugin. So a "first audio" number below is a floor, not the
 * true latency, and the barge number is an upper bound on the JS side of the
 * work. Judge the pass lines on his phone, not from this file.
 *
 * The toggle is off by default: with it off, nothing is recorded at all.
 */
import { Capacitor } from '@capacitor/core';

export const BARGE_PASS_MS = 200;
export const FIRST_AUDIO_PASS_MS = 800;

const ENABLED_KEY = 'sofey_voice_timing_v1';
const LOG_KEY = 'sofey_voice_timing_log_v1';
const MAX_ROWS = 40;

export interface TurnTiming {
  /** Wall clock when the turn finished, for ordering in the file. */
  at: number;
  kind: 'barge' | 'first-audio' | 'first-token';
  /** barge: first speech callback. first-audio: the tap. */
  fromMs: number;
  /** barge: audio actually stopped. first-audio: TTS dispatched. */
  toMs: number;
  latencyMs: number;
  note?: string | undefined;
}

function store(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

export function timingEnabled(): boolean {
  return store()?.getItem(ENABLED_KEY) === '1';
}

export function setTimingEnabled(on: boolean): void {
  try {
    if (on) store()?.setItem(ENABLED_KEY, '1');
    else store()?.removeItem(ENABLED_KEY);
  } catch {
    // storage full: the toggle simply does not persist
  }
}

/** Monotonic-ish clock: performance.now when it exists, Date.now otherwise. */
export function nowMs(): number {
  try {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') return performance.now();
  } catch {
    // fall through
  }
  return Date.now();
}

function readLog(): TurnTiming[] {
  try {
    const raw = store()?.getItem(LOG_KEY);
    const parsed = raw ? (JSON.parse(raw) as TurnTiming[]) : [];
    return Array.isArray(parsed) ? parsed.filter((r) => r && typeof r.latencyMs === 'number') : [];
  } catch {
    return [];
  }
}

function writeLog(rows: TurnTiming[]): void {
  try {
    store()?.setItem(LOG_KEY, JSON.stringify(rows.slice(-MAX_ROWS)));
  } catch {
    // storage full: keep the turn in memory only (it is only a debug aid)
  }
}

function push(row: TurnTiming): TurnTiming | null {
  if (!timingEnabled()) return null;
  if (!Number.isFinite(row.latencyMs) || row.latencyMs < 0) return null;
  const rows = readLog();
  rows.push(row);
  writeLog(rows);
  return row;
}

/** First speech callback -> audio actually stopped. */
export function recordBargeLatency(detectedMs: number, stoppedMs: number, note?: string): TurnTiming | null {
  const row: TurnTiming = {
    at: Date.now(),
    kind: 'barge',
    fromMs: detectedMs,
    toMs: stoppedMs,
    latencyMs: Math.round(stoppedMs - detectedMs),
  };
  if (note) row.note = note;
  return push(row);
}

/** Tap (or call open) -> TTS dispatched with the first words. */
export function recordFirstAudio(tapMs: number, dispatchedMs: number, note?: string): TurnTiming | null {
  const row: TurnTiming = {
    at: Date.now(),
    kind: 'first-audio',
    fromMs: tapMs,
    toMs: dispatchedMs,
    latencyMs: Math.round(dispatchedMs - tapMs),
  };
  if (note) row.note = note;
  return push(row);
}

/** Tap (or call open) -> the model produced its first token. */
export function recordFirstToken(tapMs: number, firstTokenMs: number, note?: string): TurnTiming | null {
  const row: TurnTiming = {
    at: Date.now(),
    kind: 'first-token',
    fromMs: tapMs,
    toMs: firstTokenMs,
    latencyMs: Math.round(firstTokenMs - tapMs),
  };
  if (note) row.note = note;
  return push(row);
}

/* ------------------------------------------------------------------ *
 * Throughput: how fast the model actually generates, in tokens/second.
 * Kept apart from the latency rows because it is a rate, not a delay.
 * ------------------------------------------------------------------ */

const RATE_KEY = 'sofey_voice_rate_v1';

export interface RateRow {
  at: number;
  tokens: number;
  ms: number;
  perSecond: number;
}

function readRates(): RateRow[] {
  try {
    const raw = store()?.getItem(RATE_KEY);
    const parsed = raw ? (JSON.parse(raw) as RateRow[]) : [];
    return Array.isArray(parsed) ? parsed.filter((r) => r && Number.isFinite(r.perSecond)) : [];
  } catch {
    return [];
  }
}

/** Records one turn's generation speed. Ignored unless timings are on. */
export function recordThroughput(tokens: number, ms: number, note?: string): RateRow | null {
  if (!timingEnabled() || !Number.isFinite(tokens) || !Number.isFinite(ms) || ms <= 0 || tokens <= 0) return null;
  const row: RateRow = { at: Date.now(), tokens, ms: Math.round(ms), perSecond: Math.round((tokens / ms) * 1000 * 10) / 10 };
  try {
    const rows = readRates();
    rows.push(row);
    store()?.setItem(RATE_KEY, JSON.stringify(rows.slice(-MAX_ROWS)));
  } catch {
    // storage full: the turn is simply not recorded
  }
  return row;
}

/** Last and best generation speed, in tokens per second. */
export function throughputSummary(): { count: number; last: number | null; best: number | null } {
  const rows = readRates();
  if (!rows.length) return { count: 0, last: null, best: null };
  const values = rows.map((r) => r.perSecond);
  return { count: values.length, last: values[values.length - 1]!, best: Math.max(...values) };
}

export function clearThroughput(): void {
  try {
    store()?.removeItem(RATE_KEY);
  } catch {
    // nothing stored
  }
}

export function timingLog(): TurnTiming[] {
  return readLog();
}

export function clearTimingLog(): void {
  try {
    store()?.removeItem(LOG_KEY);
  } catch {
    // nothing stored
  }
}

export interface TimingSummary {
  count: number;
  last: number | null;
  best: number | null;
  worst: number | null;
}

export function summarise(kind: TurnTiming['kind'], rows = readLog()): TimingSummary {
  const values = rows.filter((r) => r.kind === kind).map((r) => r.latencyMs);
  if (!values.length) return { count: 0, last: null, best: null, worst: null };
  return {
    count: values.length,
    last: values[values.length - 1]!,
    best: Math.min(...values),
    worst: Math.max(...values),
  };
}

export function timingSummary(): { barge: TimingSummary; firstAudio: TimingSummary } {
  const rows = readLog();
  return { barge: summarise('barge', rows), firstAudio: summarise('first-audio', rows) };
}

/** One line for the call sheet: "barge last 180 ms · first audio last 640 ms". */
export function describeTiming(): string {
  const { barge, firstAudio } = timingSummary();
  const part = (label: string, s: TimingSummary) =>
    s.count === 0 ? `${label}: no turns yet` : `${label}: last ${s.last} ms (${s.count} turn${s.count === 1 ? '' : 's'})`;
  const firstToken = summarise('first-token');
  const rate = throughputSummary();
  const tokenPart = firstToken.count === 0 ? 'First token: no turns yet' : `First token: last ${firstToken.last} ms (${firstToken.count} turn${firstToken.count === 1 ? '' : 's'})`;
  const ratePart = rate.count === 0 ? 'Speed: not measured yet' : `Speed: last ${rate.last} tok/s, best ${rate.best}`;
  return `${part('Barge-in', barge)} · ${part('First audio', firstAudio)} · ${tokenPart} · ${ratePart}`;
}

function platformLine(): string {
  try {
    const nav = typeof navigator !== 'undefined' ? navigator : null;
    return `${Capacitor.getPlatform()} · ${nav?.userAgent || 'unknown'}`;
  } catch {
    return 'unknown';
  }
}

/** The file body. Plain text so he can read it and forward it. */
export function formatTimingReport(rows = readLog()): string {
  const barge = summarise('barge', rows);
  const first = summarise('first-audio', rows);
  const line = (label: string, s: TimingSummary, pass: number) =>
    `${label}: ${s.count} turn${s.count === 1 ? '' : 's'}` +
    (s.count ? `, last ${s.last} ms, best ${s.best} ms, worst ${s.worst} ms` : '') +
    ` (pass line in the handoff: ${pass} ms)`;
  const out: string[] = [
    'Sofey offline call - voice timings',
    `written ${new Date().toISOString()}`,
    `device ${platformLine()}`,
    '',
    'These are the numbers the app can observe from JavaScript. They are recorded, not claimed:',
    'the true moment sound leaves the speaker is inside the Android plugin and is not visible here.',
    `Barge-in is measured from the first partial transcript to TextToSpeech.stop() resolving.`,
    `First audio is measured from the tap to the TTS call being dispatched, so it is a floor.`,
    'Judge the pass lines on the phone, not from this file.',
    '',
    line('Barge-in', barge, BARGE_PASS_MS),
    line('First audio', first, FIRST_AUDIO_PASS_MS),
    line('First token', summarise('first-token', rows), 500),
    (() => {
      const rate = throughputSummary();
      return rate.count
        ? `Generation speed: ${rate.count} turn${rate.count === 1 ? '' : 's'}, last ${rate.last} tok/s, best ${rate.best} tok/s`
        : 'Generation speed: not measured yet';
    })(),
    '',
    'turn | kind | ms | at',
  ];
  rows.forEach((r, i) => {
    const when = new Date(r.at).toISOString().slice(11, 23);
    out.push(`${String(i + 1).padStart(3, ' ')} | ${r.kind.padEnd(11, ' ')} | ${String(r.latencyMs).padStart(5, ' ')} | ${when}${r.note ? ` | ${r.note}` : ''}`);
  });
  if (!rows.length) out.push('(no turns recorded - turn on "Record voice timings" in call settings first)');
  return `${out.join('\n')}\n`;
}

export const TIMING_FILE_NAME = 'sofey-voice-timing.txt';

/**
 * Write the report where the user can pick it up and send it on.
 * Native: the app's Documents folder. Web: nothing to write to, the text is returned.
 */
export async function saveTimingReport(): Promise<{ path: string | null; text: string }> {
  const text = formatTimingReport();
  if (!Capacitor.isNativePlatform()) return { path: null, text };
  try {
    const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
    const res = await Filesystem.writeFile({
      path: TIMING_FILE_NAME,
      data: text,
      directory: Directory.Documents,
      encoding: Encoding.UTF8,
      recursive: true,
    });
    return { path: res?.uri || `Documents/${TIMING_FILE_NAME}`, text };
  } catch {
    return { path: null, text };
  }
}

