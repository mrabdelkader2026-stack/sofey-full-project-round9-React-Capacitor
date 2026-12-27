/**
 * callLoop.ts — the single source of truth for the offline call cycle.
 *
 * Pure TypeScript. No React, no JSX, no Capacitor imports, no network.
 * Every phase change is caused by a real event coming back from the
 * speech recogniser, the on-device brain, or the on-device TTS — never a timer.
 *
 *   starting -> listening -> thinking -> speaking -> listening -> ...
 *
 * The component (OfflineVoiceCall.tsx) only renders `phase` and forwards
 * user actions (interrupt / hang up). It owns no loop logic of its own.
 */

import { callFromVoice, isLegalVoiceEvent, reduceVoice, voiceEventFromCall, voiceFromCall } from './voicePhase';

/* ------------------------------------------------------------------ *
 * Phases — intentionally the SAME string set OfflineVoiceCall.tsx
 * already renders in its LABEL map, so no UI change is needed.
 * ------------------------------------------------------------------ */

export type CallPhase = 'starting' | 'listening' | 'thinking' | 'speaking' | 'error';

export const CALL_PHASES: readonly CallPhase[] = [
  'starting',
  'listening',
  'thinking',
  'speaking',
  'error',
];

/* ------------------------------------------------------------------ *
 * Events
 * ------------------------------------------------------------------ */

export type CallEvent =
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

/* ------------------------------------------------------------------ *
 * Transition table — one table, shared with every other voice surface.
 *
 * The call no longer keeps its own copy: it maps its phase and event names
 * onto the shared machine in voicePhase.ts (idle, listening, thinking,
 * speaking, interrupted, error) and maps the answer back. The call's own names
 * stay as they are, because its UI and its tests use them.
 *
 * `reduceCall(phase, event)` returns the next phase. An event that is not
 * legal from the current phase leaves the phase unchanged and is reported
 * as `ignored` by `stepCall`, so a late resolve from a torn-down turn can
 * never knock the UI out of a newer turn's state.
 * ------------------------------------------------------------------ */

export function isLegal(phase: CallPhase, event: CallEvent): boolean {
  return isLegalVoiceEvent(voiceFromCall(phase), voiceEventFromCall(event));
}

export function reduceCall(phase: CallPhase, event: CallEvent): CallPhase {
  return callFromVoice(reduceVoice(voiceFromCall(phase), voiceEventFromCall(event)));
}

/** Test/instrumentation helper: tells you *whether* the event did anything. */
export function stepCall(
  phase: CallPhase,
  event: CallEvent,
): { phase: CallPhase; changed: boolean; ignored: boolean } {
  const legal = isLegal(phase, event);
  const next = legal ? reduceCall(phase, event) : phase;
  return { phase: next, changed: legal && next !== phase, ignored: !legal };
}

/* ------------------------------------------------------------------ *
 * Error classification
 *
 * The Android SpeechRecognizer emits ERROR_NO_MATCH / ERROR_SPEECH_TIMEOUT
 * all the time in a quiet room. Those are NOT failures of the call — they
 * mean "nothing was said". Treating them as fatal is what parked the old
 * screen on "Voice problem" forever.
 * ------------------------------------------------------------------ */

const RETRYABLE = [
  'no-match',
  'nomatch',
  'no match',
  'timeout',
  'time-out',
  'no speech',
  'nothing heard',
  'error_no_match',
  'error_speech_timeout',
  'error_recognizer_busy',
  'error_too_many_requests',
  'error_network_timeout',
  'busy',
  'aborted',
  'cancelled',
  'canceled',
  // The Android plugin reports its own errors as English prose. These two are the
  // "nothing usable was heard" cases: "No speech input" (ERROR_SPEECH_TIMEOUT) and
  // "Didn't understand, please try again." (its catch-all for the error codes it
  // does not name, 10-13). Without them a quiet turn ended the call with a banner.
  "didn't understand",
  'no speech input',
];

const FATAL = [
  'not-allowed',
  'notallowed',
  'denied',
  'permission',
  'insufficient',
  'error_insufficient_permissions',
  'error_client',
  'not available',
  'notavailable',
  'not supported',
  'unsupported',
  'unavailable',
  'language-not-supported',
  'error_language_not_supported',
  'missing',
];

function errorText(err: unknown): string {
  if (err == null) return '';
  if (typeof err === 'string') return err;
  if (typeof err === 'object') {
    const e = err as { code?: unknown; message?: unknown; error?: unknown };
    return [e.code, e.error, e.message]
      .filter((v) => typeof v === 'string')
      .join(' ')
      .toString();
  }
  return String(err);
}

export function isRetryableListenError(err: unknown): boolean {
  const s = errorText(err).toLowerCase();
  if (!s) return true; // unknown-but-empty failure: safe to retry once more
  // A recogniser refused because another session still holds the microphone reads
  // exactly like a permission error ("Insufficient permissions"). listenOnce tags
  // that case, and Android itself says it in those words: retry, never end the call.
  if (s.includes('mic-busy') || s.includes('insufficient permissions')) return true;
  if (s.includes('mic-denied')) return false;
  // Fatal wins over retryable if both match (e.g. "permission denied, aborted").
  if (FATAL.some((k) => s.includes(k))) return false;
  if (RETRYABLE.some((k) => s.includes(k))) return true;
  return false; // unknown error text: do not spin forever
}

/** The recogniser ran and matched nothing. Only listenOnce's own tag counts:
 *  a raw "no match" string is still the old silence path, so nothing else changes. */
export function isNoMatch(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && (err as { code?: unknown }).code === 'no-match');
}

/** Silence is normal. This is the "nobody said anything" case. */
export function isSilence(err: unknown): boolean {
  const s = errorText(err).toLowerCase().replace(/[\s_-]+/g, ' ');
  return (
    s.includes('no match') ||
    s.includes('timeout') ||
    s.includes('nothing heard') ||
    s.includes('no speech input') ||
    s.includes("didn't understand")
  );
}

/* ------------------------------------------------------------------ *
 * The loop
 * ------------------------------------------------------------------ */

export interface CallLoopDeps {
  /** BCP-47-ish tag the recogniser and the TTS already understand ('en', 'ar', …). */
  lang: string;
  /** Existing listenOnce(). Resolves with the transcript, rejects on recogniser error. */
  listen: (opts?: { onSpeechStart?: () => void; signal?: AbortSignal }) => Promise<string>;
  /** Existing stopListening(). */
  stopListening: () => void;
  /** Existing onAsk(): text -> reply. On-device: offlineReply() / GGUF brainReply(). */
  ask: (text: string, opts?: { onFirstSpoken?: () => void }) => Promise<string>;
  /**
   * How many characters of the current reply the caller already spoke while the
   * model was still generating (sentence streaming). The loop speaks only the
   * remainder, so nothing is said twice.
   */
  spokenSoFar?: () => number;
  /** Existing speakOnDevice(chunk). Resolves when that chunk finished playing. */
  speak: (chunk: string) => Promise<void>;
  /**
   * Existing stopDeviceSpeech(). Bumps the speaking token so the await returns.
   * Return the platform's stop promise when there is one: the loop waits for the
   * speaker to actually go quiet before it opens the microphone.
   */
  stopSpeaking: (reason?: 'barge' | 'tap' | 'stop') => void | Promise<void>;
  /** Existing splitForTts(). */
  split: (text: string, max: number) => string[];
  /** Mute is re-read every cycle, so muting mid-call does not deaden the loop. */
  isMuted: () => boolean;
  /**
   * Optional opening line, spoken once before the first listening turn
   * (the call greeting). Passed as a frozen string by the component so it
   * can never re-fire mid-call.
   */
  opening?: string;

  onPhase: (phase: CallPhase, detail?: string) => void;
  onHeard?: (text: string) => void;
  onReply?: (text: string) => void;
  /** Called when N consecutive empty turns happened (component shows its nudge). */
  onSilence?: (consecutive: number) => void;
  /**
   * Called when the recogniser opened and matched nothing (listenOnce code
   * 'no-match'), which is a different failure from a quiet room. Counted
   * separately so a recogniser that cannot do the language cannot hide behind
   * the silence nudge forever.
   */
  onNoMatch?: (consecutive: number, detail: string) => void;

  /** Max chars per TTS chunk. Component passes 220 today. */
  maxChunk?: number;
  /** Recogniser retries before we give up and show an error. */
  listenRetryLimit?: number;
  /** Consecutive "no match" turns before the call stops and says why. */
  noMatchLimit?: number;
  /** Wait between those turns, so a fast refusal cannot spin the loop. */
  noMatchBackoffMs?: number;
  /** Re-asks the brain once before apologising. */
  thinkRetryLimit?: number;
  /** First retry delay in ms; doubles each attempt. */
  retryBaseDelay?: number;
  /**
   * How long one spoken chunk may take before the loop stops waiting for it.
   * A phone TTS that never settles after stop() must not park the call: a stuck
   * loop is worse than a cut sentence.
   */
  speakCeilingMs?: number;
  /** Try to interrupt her by voice as well as by tap. Default true. */
  bargeIn?: boolean;
  /**
   * A dedicated barge-in listener with partial results (bargeIn.ts). When given it
   * replaces the old "reuse listen()" probe: the first partial word stops her, with
   * no final transcript and no round trip through the brain. When the platform
   * refuses to open it, the call carries on with tap-to-interrupt only.
   */
  bargeProbe?: (opts: {
    onSpeech: (partial: string) => void;
    onUnavailable?: (reason?: string) => void;
  }) => { stop: () => void; done: Promise<string>; available: boolean };
  /** Echo guard: true when the words are probably her own voice through the speaker. */
  isEcho?: (heard: string, spoken: string) => boolean;
  /** Called once if the platform cannot listen while she speaks (tap-only fallback). */
  onBargeUnavailable?: (reason?: string) => void;
  /** Line spoken/surfaced when the brain fails twice. */
  thinkFallback?: string;
  sleep?: (ms: number) => Promise<void>;
  log?: (msg: string) => void;
}

export interface CallLoopHandle {
  /** Hang up / component unmount. Idempotent, and it silences TTS. */
  stop: () => void;
  /** The tap-to-interrupt button. */
  interrupt: () => void;
  phase: () => CallPhase;
  /** Fires whenever the loop reaches a new phase (for tests + analytics-free logs). */
  subscribe: (fn: (phase: CallPhase) => void) => () => void;
}

/** How long the next listen waits for the platform's TTS stop to settle. */
const SPEECH_STOP_CEILING_MS = 400;
/** A short quiet gap after the stop, so the speaker is silent when the mic opens. */
// Her voice has to be gone from the room before the mic opens, not just from the
// engine: the speaker tail outlives the TTS promise by a few hundred milliseconds.
const SPEECH_SETTLE_MS = 400;
/** How long to wait for the barge probe's recogniser to close. */
const BARGE_STOP_CEILING_MS = 500;

const DEFAULTS = {
  maxChunk: 220,
  listenRetryLimit: 3,
  thinkRetryLimit: 1,
  retryBaseDelay: 350,
  speakCeilingMs: 60000,
  bargeIn: false,
  thinkFallback: 'Sorry, I did not catch that. Say it again for me.',
};

export function runCallLoop(deps: CallLoopDeps): CallLoopHandle {
  const cfg = { ...DEFAULTS, ...stripUndefined(deps) } as typeof DEFAULTS & CallLoopDeps;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const log = deps.log ?? (() => {});

  let phase: CallPhase = 'starting';
  let stopped = false;
  let interrupted = false;
  let interruptAt = 0;
  /** Transcript captured by voice barge-in — consumed by the next listen step. */
  let carriedText: string | null = null;
  /**
   * The platform's "she has stopped talking" promise. The next listening turn
   * waits for it (capped), so the recogniser is never opened on top of her own
   * voice leaving the speaker.
   */
  let speechStop: Promise<void> | null = null;
  /** A normal reply just finished: the next turn must wait before opening the mic. */
  let settlePending = false;
  const listeners = new Set<(p: CallPhase) => void>();

  const setPhase = (next: CallPhase, detail?: string) => {
    phase = next;
    try {
      deps.onPhase(next, detail);
    } catch (e) {
      log(`onPhase threw: ${String(e)}`);
    }
    listeners.forEach((fn) => {
      try {
        fn(next);
      } catch {
        /* a broken subscriber must not kill the call */
      }
    });
  };

  /** Push an event through the table. Illegal events are dropped, never applied. */
  const send = (ev: CallEvent, detail?: string): boolean => {
    if (ev.type === 'open') {
      setPhase('starting', detail);
      return true;
    }
    const res = stepCall(phase, ev);
    if (res.ignored) {
      log(`ignored event ${ev.type} in phase ${phase}`);
      return false;
    }
    if (res.changed) setPhase(res.phase, detail);
    return true;
  };

  const hardStop = () => {
    stopped = true;
    try {
      deps.stopListening();
    } catch {
      /* already stopped */
    }
    try {
      deps.stopSpeaking('stop');
    } catch {
      /* nothing was speaking */
    }
    carriedText = null;
    listeners.clear();
  };

  const interrupt = () => {
    if (stopped) return;
    if (!send({ type: 'interrupt' })) return;
    interrupted = true;
    interruptAt = Date.now();
    try {
      deps.stopListening();
    } catch {
      /* not listening */
    }
    try {
      // bumps the token, so the pending speak() await returns
      speechStop = Promise.resolve(deps.stopSpeaking('tap')).catch(() => undefined);
    } catch {
      /* not speaking */
    }
    log('interrupted by user');
  };

  /* ---------------- one listening turn ---------------- */

  const listenTurn = async (): Promise<{ kind: 'text'; text: string } | { kind: 'stop' }> => {
    let attempt = 0;
    let consecutiveSilence = 0;
    let consecutiveNoMatch = 0;

    for (;;) {
      if (stopped) return { kind: 'stop' };

      // A carried transcript (from voice barge-in) is used immediately —
      // no second trip through the recogniser, no lost words.
      if (carriedText !== null) {
        const text = carriedText;
        carriedText = null;
        if (text.trim()) return { kind: 'text', text: text.trim() };
      }

      // Wait for her voice to be actually gone before the mic opens: after a tap or
      // a barge-in the platform's stop() is still in flight for a moment, and the
      // recogniser hears her instead of him if we start too early.
      if (speechStop || settlePending) {
        const pendingStop = speechStop;
        speechStop = null;
        if (pendingStop) await Promise.race([pendingStop, sleep(SPEECH_STOP_CEILING_MS)]).catch(() => undefined);
        settlePending = false;
        // Exactly one settle, whether the turn ended with a tap, a barge-in or her
        // simply finishing: the speaker tail is still in the room either way.
        await sleep(SPEECH_SETTLE_MS);
      }

      send({ type: 'listening-started' });

      let transcript = '';
      try {
        // No onSpeechStart here: this IS the listening turn. The barge-in
        // listener is the only place that needs the callback.
        transcript = await deps.listen();
      } catch (err) {
        if (stopped) return { kind: 'stop' };

        // The recogniser ran and matched nothing. Counted apart from silence:
        // a phone with no model for this language answers every turn this way.
        if (isNoMatch(err)) {
          consecutiveNoMatch += 1;
          consecutiveSilence = 0;
          deps.onNoMatch?.(consecutiveNoMatch, errorText(err));
          // A recogniser that answers "no match" instantly turns the loop into a hot
          // retry: the screen never changes and the phone is hammered. Wait, and stop
          // after a few with the real error instead of listening for ever.
          if (consecutiveNoMatch >= (cfg.noMatchLimit ?? 5)) {
            send({ type: 'listen-failed', retryable: false }, errorText(err));
            return { kind: 'stop' };
          }
          await sleep(cfg.noMatchBackoffMs ?? 1200);
          send({ type: 'silence' });
          attempt = 0;
          continue;
        }

        // Nothing was said: normal, keep the loop alive, nudge after 3. Checked
        // before the fatal list, because "nothing heard" must never end a call.
        if (isSilence(err)) {
          consecutiveSilence += 1;
          deps.onSilence?.(consecutiveSilence);
          send({ type: 'silence' });
          attempt = 0;
          continue;
        }

        const retryable = isRetryableListenError(err);
        if (!retryable) {
          send({ type: 'listen-failed', retryable: false }, errorText(err));
          return { kind: 'stop' };
        }

        attempt += 1;
        if (attempt > cfg.listenRetryLimit) {
          send({ type: 'listen-failed', retryable: false }, errorText(err));
          return { kind: 'stop' };
        }
        log(`recogniser retry ${attempt}/${cfg.listenRetryLimit}: ${errorText(err)}`);
        await sleep(cfg.retryBaseDelay * 2 ** (attempt - 1));
        continue;
      }

      if (stopped) return { kind: 'stop' };

      const text = (transcript ?? '').trim();
      if (!text) {
        // Resolved with an empty string: same as silence, not an error.
        consecutiveSilence += 1;
        deps.onSilence?.(consecutiveSilence);
        send({ type: 'silence' });
        attempt = 0;
        continue;
      }

      consecutiveNoMatch = 0;
      if (!send({ type: 'heard', text })) return { kind: 'stop' };
      deps.onHeard?.(text);
      return { kind: 'text', text };
    }
  };

  /* ---------------- one thinking turn ---------------- */

  const thinkTurn = async (text: string): Promise<{ kind: 'reply'; text: string } | { kind: 'stop' }> => {
    let attempt = 0;
    for (;;) {
      try {
        const reply = await deps.ask(text, {
          // The first streamed sentence flips the machine to `speaking` honestly,
          // instead of showing `thinking` while audio is already playing.
          onFirstSpoken: () => { if (!stopped && !interrupted) send({ type: 'speak-started' }); },
        });
        if (stopped) return { kind: 'stop' };
        const clean = (reply ?? '').trim();
        if (!clean) throw new Error('empty reply');
        if (!send({ type: 'reply', text: clean })) return { kind: 'stop' };
        deps.onReply?.(clean);
        return { kind: 'reply', text: clean };
      } catch (err) {
        if (stopped) return { kind: 'stop' };
        if (attempt < cfg.thinkRetryLimit) {
          attempt += 1;
          log(`brain retry ${attempt}/${cfg.thinkRetryLimit}: ${String(err)}`);
          continue;
        }
        // She stays in the call and invites a repeat instead of hanging.
        send({ type: 'think-failed' });
        deps.onReply?.(cfg.thinkFallback);
        return { kind: 'stop' };
      }
    }
  };

  /* ---------------- one speaking turn ---------------- */

  /**
   * Await one spoken chunk, but stop waiting the moment she is interrupted, the
   * call is stopped, or the ceiling is reached. Without this, a TTS promise the
   * platform never settles (a stop() during speak is the usual cause) would keep
   * the loop inside `speaking` forever: no barge-in, no listening, no way out
   * except hang up.
   */
  const awaitSpeak = (p: Promise<void>, ceilingMs: number): Promise<void> =>
    new Promise<void>((resolve, reject) => {
      let done = false;
      const started = Date.now();
      const finish = (err?: unknown) => {
        if (done) return;
        done = true;
        if (err) reject(err);
        else resolve();
      };
      p.then(
        () => finish(),
        (err) => finish(err)
      );
      const tick = () => {
        if (done) return;
        if (stopped || interrupted) {
          log('speak did not settle after the interruption; moving on');
          finish();
          return;
        }
        if (Date.now() - started > ceilingMs) {
          log(`speak did not settle within ${ceilingMs} ms; moving on`);
          finish();
          return;
        }
        setTimeout(tick, 50);
      };
      setTimeout(tick, 50);
    });

  /**
   * Speaks every chunk in order. Returns 'done' | 'interrupted' | 'stop'.
   *
   * While she speaks, if bargeIn is on we keep a listener open. With a
   * `bargeProbe` (the real path on a phone) that listener reports PARTIAL
   * results, so the first word the user says stops her immediately: the stop
   * does not wait for a final transcript, for the brain, or for a round trip.
   * Without one, the old probe through `listen()` is used, which only fires when
   * the recogniser finishes an utterance.
   *
   * Whatever was heard becomes the next turn, unless it looks like her own voice
   * coming back through the speaker. On a device where the platform will not
   * listen while TTS plays, the probe reports unavailable and tap-to-interrupt
   * is unaffected: the loop never waits on it and never hangs.
   */
  const speakTurn = async (reply: string, spokenChars = 0): Promise<'done' | 'interrupted' | 'stop'> => {
    if (stopped) return 'stop';

    if (deps.isMuted()) {
      // Muted: no audio, but the loop must not go deaf. Re-arm immediately.
      deps.onReply?.(reply);
      send({ type: 'speak-finished' });
      return 'done';
    }

    // Skip whatever was already spoken during generation (sentence streaming).
    const remaining = spokenChars > 0 ? reply.slice(Math.min(spokenChars, reply.length)).replace(/^\s+/, '') : reply;
    const parts = deps.split(remaining, cfg.maxChunk).filter((p) => p.trim().length > 0);
    if (parts.length === 0) {
      send({ type: 'speak-finished' });
      return 'done';
    }

    interrupted = false;

    /** Stops the barge listener. Set before any audio starts, always cleared after. */
    let bargeStop: (() => Promise<void> | void) | null = null;

    /** Shared by both probe paths: she is being talked over, keep the words. */
    const bargeNow = (heard: string) => {
      if (stopped || interrupted) return;
      if (heard.trim()) carriedText = heard.trim();
      interrupted = true;
      interruptAt = Date.now();
      try {
        speechStop = Promise.resolve(deps.stopSpeaking('barge')).catch(() => undefined);
      } catch {
        /* nothing playing */
      }
      send({ type: 'barge-in', text: heard });
    };

    if (cfg.bargeIn && !stopped) {
      if (cfg.bargeProbe) {
        let settled = false;
        try {
          const probe = cfg.bargeProbe({
            onSpeech: (partial) => {
              if (settled || stopped || interrupted) return;
              const clean = (partial || '').trim();
              if (!clean) return;
              if (cfg.isEcho?.(clean, reply)) {
                log('barge-in ignored: sounds like her own voice');
                return;
              }
              bargeNow(clean);
            },
            onUnavailable: (reason) => {
              if (settled) return;
              log(`barge-in unavailable: ${reason || 'platform refused'}`);
              deps.onBargeUnavailable?.(reason);
            },
          });
          bargeStop = () => {
            settled = true;
            // Return the platform's stop(): the loop waits on it before opening
            // the microphone again, so two live sessions never overlap.
            return probe.stop();
          };
        } catch (err) {
          log(`barge-in probe threw: ${String(err)}`);
          deps.onBargeUnavailable?.(String(err));
        }
      } else {
        let settled = false;
        const probe = deps
          .listen({
            onSpeechStart: () => {
              if (settled || stopped || interrupted) return;
              bargeNow('');
            },
          })
          .then((t) => {
            settled = true;
            // Only a transcript captured *because* she was talked over is reused.
            // Anything else heard during playback is her own audio echoing back
            // into the mic, so it is dropped rather than fed to the brain.
            if (interrupted && t && t.trim()) carriedText = t.trim();
          })
          .catch(() => {
            settled = true;
            /* barge-in unavailable on this device — silent, tap still works */
          });
        bargeStop = () => {
          settled = true;
          try {
            deps.stopListening();
          } catch {
            /* already gone */
          }
        };
        void probe;
      }
    }

    let outcome: 'done' | 'interrupted' | 'stop' = 'done';
    for (let i = 0; i < parts.length; i += 1) {
      if (stopped) {
        outcome = 'stop';
        break;
      }
      if (interrupted) {
        outcome = 'interrupted';
        break;
      }
      send({ type: 'speak-started' });
      try {
        await awaitSpeak(deps.speak(parts[i] as string), cfg.speakCeilingMs);
      } catch (err) {
        // TTS threw: do not kill the call. Re-arm listening.
        log(`speak failed on chunk ${i}: ${String(err)}`);
        break;
      }
    }

    if (bargeStop) {
      // Await the probe's stop: two live recogniser sessions on one phone is how a
      // start fails with "busy" or "insufficient permissions".
      try {
        await Promise.race([Promise.resolve(bargeStop()), sleep(BARGE_STOP_CEILING_MS)]);
      } catch {
        /* already gone */
      }
    }

    if (stopped) return 'stop';
    if (interrupted) {
      // Leave the machine in `listening` so the UI is truthful right away.
      if (phase !== 'listening') send({ type: 'interrupt' });
      return 'interrupted';
    }

    // A normal reply just ended: the next listening turn must let the speaker tail
    // die before the mic opens.
    settlePending = true;
    send({ type: 'speak-finished' });
    return outcome;
  };

  /* ---------------- the cycle ---------------- */

  const speakOpening = async () => {
    const line = (deps.opening ?? '').trim();
    if (!line || stopped || deps.isMuted()) return;
    const parts = deps.split(line, cfg.maxChunk).filter((p) => p.trim().length > 0);
    for (const part of parts) {
      if (stopped || interrupted) break;
      send({ type: 'speak-started' });
      try {
        await awaitSpeak(deps.speak(part), cfg.speakCeilingMs);
      } catch {
        break;
      }
    }
    if (!stopped) {
      settlePending = true;
      send({ type: 'speak-finished' });
    }
  };

  const run = async () => {
    send({ type: 'open' });
    await speakOpening();
    while (!stopped) {
      const heard = await listenTurn();
      if (heard.kind === 'stop') break;

      const thought = await thinkTurn(heard.text);
      if (thought.kind === 'stop') {
        if (stopped) break;
        continue; // brain failed politely; back to listening
      }

      // Interrupted while thinking: skip speaking entirely.
      if (interrupted) {
        interrupted = false;
        send({ type: 'interrupt' });
        continue;
      }

      const spoke = await speakTurn(thought.text, deps.spokenSoFar?.() ?? 0);
      if (spoke === 'stop') break;
      // 'done' and 'interrupted' both loop back to listening.
    }

    if (!stopped) log(`loop ended in phase ${phase}`);
    stopped = true;
  };

  void run();

  return {
    stop: hardStop,
    interrupt,
    phase: () => phase,
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  const out: Partial<T> = {};
  (Object.keys(o) as (keyof T)[]).forEach((k) => {
    if (o[k] !== undefined) out[k] = o[k];
  });
  return out;
}

/* ------------------------------------------------------------------ *
 * Small helpers used by the component
 * ------------------------------------------------------------------ */

/** True when the user's tap should be treated as "stop her", not "hang up". */
export function canInterrupt(phase: CallPhase): boolean {
  return phase === 'speaking' || phase === 'thinking';
}

/** Milliseconds a turn has been in its current phase (for the halo animation key). */
export function turnKey(phase: CallPhase, heard: string, reply: string): string {
  return `${phase}|${heard.length}|${reply.length}`;
    }
