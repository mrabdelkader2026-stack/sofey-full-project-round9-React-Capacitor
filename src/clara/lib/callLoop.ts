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
import { createClauseSplitter } from './speechText';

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
  'recognizer_busy',
  'recognizer busy',
  // ERROR_CLIENT (5) is what Android returns when the recogniser was
  // restarted too fast (our own churn, or the TTS tail). It is transient:
  // retry with a delay, capped by listenRetryLimit — never fatal on the
  // first occurrence.
  'error_client',
  'error client',
  'error_too_many_requests',
  'error_network_timeout',
  'busy',
  'aborted',
  'cancelled',
  'canceled',
];

const FATAL = [
  'not-allowed',
  'notallowed',
  'denied',
  'permission',
  'insufficient',
  'error_insufficient_permissions',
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
  // Fatal wins over retryable if both match (e.g. "permission denied, aborted").
  if (FATAL.some((k) => s.includes(k))) return false;
  if (RETRYABLE.some((k) => s.includes(k))) return true;
  return false; // unknown error text: do not spin forever
}

/** Silence is normal. This is the "nobody said anything" case. */
export function isSilence(err: unknown): boolean {
  const s = errorText(err).toLowerCase().replace(/[\s_-]+/g, ' ');
  return s.includes('no match') || s.includes('timeout') || s.includes('nothing heard');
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
  /**
   * Existing onAsk(): text -> reply. On-device: offlineReply() / GGUF brainReply().
   * Optional streaming plumbing (backward compatible): when `ask` forwards
   * cumulative tokens through `onToken` (brainReply's onToken already has
   * exactly this shape), the loop speaks each completed clause while the
   * rest is still generating instead of waiting for the whole reply.
   * `signal` aborts generation on interrupt/hang-up. An `ask` that ignores
   * both extra arguments behaves exactly as before.
   */
  ask: (text: string, onToken?: (soFar: string) => void, signal?: AbortSignal) => Promise<string>;
  /** Existing speakOnDevice(chunk). Resolves when that chunk finished playing. */
  speak: (chunk: string) => Promise<void>;
  /** Existing stopDeviceSpeech(). Bumps the speaking token so the await returns. */
  stopSpeaking: (reason?: 'barge' | 'tap' | 'stop') => void;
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
  /** Once per turn, with the complete reply (for the transcript). */
  onReply?: (text: string) => void;
  /** Cumulative partial reply while it streams (for captions only). */
  onReplyPartial?: (soFar: string) => void;
  /** Called when N consecutive empty turns happened (component shows its nudge). */
  onSilence?: (consecutive: number) => void;

  /** Max chars per TTS chunk. Component passes 220 today. */
  maxChunk?: number;
  /** Recogniser retries before we give up and show an error. */
  listenRetryLimit?: number;
  /** Re-asks the brain once before apologising. */
  thinkRetryLimit?: number;
  /** First retry delay in ms; doubles each attempt, capped. */
  retryBaseDelay?: number;
  /**
   * Settle before the mic opens after she has spoken (greeting, reply, or a
   * barge-in stop): the recogniser must not open on the TTS speaker tail.
   * One settle, in this loop only — listenOnce deliberately has none, so the
   * total is 400 ms, never 800 stacked. Default 400.
   */
  micSettleMs?: number;
  /** First silence/empty retry delay in ms; doubles, capped. Default 600. */
  silenceBaseDelay?: number;
  /**
   * How long one spoken chunk may take before the loop stops waiting for it.
   * A phone TTS that never settles after stop() must not park the call: a stuck
   * loop is worse than a cut sentence.
   */
  speakCeilingMs?: number;
  /**
   * Try to interrupt her by voice as well as by tap. Default FALSE: there is
   * one Android recogniser, and a probe sharing it with the listening turn
   * is a churn/echo source. Tap-to-interrupt is the default; voice barge-in
   * is opt-in only.
   */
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

/** The one mic settle: 400 ms between her last audio and the mic opening. */
export const MIC_SETTLE_MS = 400;
/** Retry delays never grow past this, however long the silence lasts. */
export const RETRY_BACKOFF_CAP_MS = 4000;

/** Exponential backoff for the n-th consecutive failure (n starts at 1). */
export function backoffMs(n: number, base: number, cap: number = RETRY_BACKOFF_CAP_MS): number {
  return Math.min(cap, base * 2 ** Math.max(0, n - 1));
}

const DEFAULTS = {
  maxChunk: 220,
  listenRetryLimit: 3,
  thinkRetryLimit: 1,
  retryBaseDelay: 350,
  micSettleMs: MIC_SETTLE_MS,
  silenceBaseDelay: 600,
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
  /** She has spoken since the mic last opened: settle before it opens again. */
  let micSettlePending = false;
  /** Aborts in-flight brain generation on interrupt / hang-up. */
  let generationAbort: AbortController | null = null;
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
    generationAbort?.abort();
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
    generationAbort?.abort();
    try {
      deps.stopListening();
    } catch {
      /* not listening */
    }
    try {
      deps.stopSpeaking('tap'); // bumps the token, so the pending speak() await returns
    } catch {
      /* not speaking */
    }
    log('interrupted by user');
  };

  /* ---------------- one listening turn ---------------- */

  const listenTurn = async (): Promise<{ kind: 'text'; text: string } | { kind: 'stop' }> => {
    let attempt = 0;
    let consecutiveSilence = 0;

    for (;;) {
      if (stopped) return { kind: 'stop' };

      // A carried transcript (from voice barge-in) is used immediately —
      // no second trip through the recogniser, no lost words.
      if (carriedText !== null) {
        const text = carriedText;
        carriedText = null;
        // No mic opens for a carried transcript, so no settle is owed; the
        // next spoken reply will arm a fresh one.
        micSettlePending = false;
        if (text.trim()) return { kind: 'text', text: text.trim() };
      }

      send({ type: 'listening-started' });

      // The one settle: after the greeting, a reply, or a barge-in stop,
      // wait 400 ms before opening the mic so the recogniser never starts
      // on the TTS speaker tail. Silence/error retries below sleep their
      // own backoff instead (never stacked on top of this).
      if (micSettlePending) {
        micSettlePending = false;
        await sleep(cfg.micSettleMs);
        if (stopped) return { kind: 'stop' };
      }

      let transcript = '';
      try {
        // No onSpeechStart here: this IS the listening turn. The barge-in
        // listener is the only place that needs the callback.
        transcript = await deps.listen();
      } catch (err) {
        if (stopped) return { kind: 'stop' };

        const retryable = isRetryableListenError(err);
        if (!retryable) {
          send({ type: 'listen-failed', retryable: false }, errorText(err));
          return { kind: 'stop' };
        }

        // Nothing was said: normal, keep the loop alive, nudge after 3.
        // Sleep with backoff before re-opening the mic: immediate re-starts
        // in a quiet room are exactly how Android returns ERROR_CLIENT /
        // ERROR_RECOGNIZER_BUSY. The recogniser gets a real cooldown.
        if (isSilence(err)) {
          consecutiveSilence += 1;
          deps.onSilence?.(consecutiveSilence);
          send({ type: 'silence' });
          attempt = 0;
          await sleep(backoffMs(consecutiveSilence, cfg.silenceBaseDelay));
          continue;
        }

        attempt += 1;
        if (attempt > cfg.listenRetryLimit) {
          send({ type: 'listen-failed', retryable: false }, errorText(err));
          return { kind: 'stop' };
        }
        log(`recogniser retry ${attempt}/${cfg.listenRetryLimit}: ${errorText(err)}`);
        await sleep(backoffMs(attempt, cfg.retryBaseDelay));
        continue;
      }

      if (stopped) return { kind: 'stop' };

      const text = (transcript ?? '').trim();
      if (!text) {
        // Resolved with an empty string: same as silence, not an error.
        // Same backoff as a silence error — no zero-delay re-open.
        consecutiveSilence += 1;
        deps.onSilence?.(consecutiveSilence);
        send({ type: 'silence' });
        attempt = 0;
        await sleep(backoffMs(consecutiveSilence, cfg.silenceBaseDelay));
        continue;
      }

      if (!send({ type: 'heard', text })) return { kind: 'stop' };
      deps.onHeard?.(text);
      return { kind: 'text', text };
    }
  };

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

  /* ---------------- barge-in arming (opt-in only) ---------------- */

  /** Shared by both probe paths: she is being talked over, keep the words. */
  const bargeNow = (heard: string) => {
    if (stopped || interrupted) return;
    if (heard.trim()) carriedText = heard.trim();
    interrupted = true;
    interruptAt = Date.now();
    generationAbort?.abort();
    try {
      deps.stopSpeaking('barge');
    } catch {
      /* nothing playing */
    }
    send({ type: 'barge-in', text: heard });
  };

  /**
   * Arm the voice barge-in probe for one speaking turn; returns its stop.
   * A no-op unless bargeIn was explicitly opted into: the probe shares the
   * one Android recogniser with the listening turn, so it stays off by
   * default and tap-to-interrupt carries the call.
   *
   * With a `bargeProbe` (the real path on a phone) the listener reports
   * PARTIAL results, so the first word the user says stops her immediately.
   * Without one, the old probe through `listen()` is used, which only fires
   * when the recogniser finishes an utterance. Whatever was heard becomes
   * the next turn, unless it looks like her own voice through the speaker.
   * A platform that refuses to listen while TTS plays reports unavailable
   * and the loop never waits on it.
   */
  const armBarge = (spokenSoFar: () => string): (() => void) => {
    if (!cfg.bargeIn || stopped) return () => {};
    if (cfg.bargeProbe) {
      let settled = false;
      try {
        const probe = cfg.bargeProbe({
          onSpeech: (partial) => {
            if (settled || stopped || interrupted) return;
            const clean = (partial || '').trim();
            if (!clean) return;
            if (cfg.isEcho?.(clean, spokenSoFar())) {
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
        return () => {
          settled = true;
          probe.stop();
        };
      } catch (err) {
        log(`barge-in probe threw: ${String(err)}`);
        deps.onBargeUnavailable?.(String(err));
        return () => {};
      }
    }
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
    void probe;
    return () => {
      settled = true;
      try {
        deps.stopListening();
      } catch {
        /* already gone */
      }
    };
  };

  /** Speak one clause/chunk. False when TTS threw (the call carries on). */
  const speakOne = async (chunk: string): Promise<boolean> => {
    send({ type: 'speak-started' });
    micSettlePending = true; // audio is playing: settle before the next mic open
    try {
      await awaitSpeak(deps.speak(chunk), cfg.speakCeilingMs);
      return true;
    } catch (err) {
      log(`speak failed: ${String(err)}`);
      return false;
    }
  };

  /* ---------------- one thinking + speaking turn ---------------- */

  /**
   * Ask the brain and speak the reply clause by clause AS IT STREAMS.
   *
   * `ask` may forward cumulative tokens through onToken (brainReply does);
   * each completed Arabic/English clause (>=4 words first, >=6 after, cap
   * 16, never mid-word — speechText.createClauseSplitter) is spoken
   * sequentially while generation continues, so first audio no longer
   * waits for the full GGUF reply. An `ask` that never calls onToken
   * simply delivers its whole reply at the end, which is then flushed
   * through the same splitter.
   *
   * Interrupt/hang-up aborts generation (AbortSignal), stops TTS, and
   * discards queued clauses. A brain failure before anything was spoken
   * retries once, then apologises via onReply and returns 'failed' (the
   * loop goes back to listening); a failure after some clauses were
   * spoken keeps the partial reply instead of repeating herself.
   */
  const streamTurn = async (
    text: string
  ): Promise<'done' | 'interrupted' | 'stop' | 'failed'> => {
    let attempt = 0;
    for (;;) {
      interrupted = false;
      const splitter = createClauseSplitter();
      const queue: string[] = [];
      const wakeRef: { current: (() => void) | null } = { current: null };
      let producerDone = false;
      let producerError: unknown = null;
      let finalText = '';
      let streamedText = '';
      const controller = new AbortController();
      generationAbort = controller;

      const producer = (async () => {
        try {
          finalText =
            (await deps.ask(
              text,
              (soFar) => {
                streamedText = soFar;
                try {
                  deps.onReplyPartial?.(soFar);
                } catch {
                  /* captions must not kill generation */
                }
                for (const clause of splitter.push(soFar)) queue.push(clause);
                wakeRef.current?.();
              },
              controller.signal
            )) ?? '';
        } catch (err) {
          producerError = err;
        } finally {
          producerDone = true;
          wakeRef.current?.();
        }
      })();
      void producer;

      let spokeAny = false;
      let speakFailed = false;
      let announced = false;
      const stopBargeRef: { current: (() => void) | null } = { current: null };
      const announce = (replyText: string) => {
        if (announced) return;
        announced = true;
        send({ type: 'reply', text: replyText });
      };
      const speakClause = async (clause: string): Promise<void> => {
        announce(streamedText || clause);
        if (!stopBargeRef.current) stopBargeRef.current = armBarge(() => streamedText || finalText);
        spokeAny = true;
        if (!(await speakOne(clause))) speakFailed = true;
      };

      try {
        // Consumer: speak clauses in order as the producer emits them.
        for (;;) {
          if (stopped || interrupted || speakFailed) break;
          const clause = queue.shift();
          if (clause === undefined) {
            if (producerDone) break;
            // Wait for the next token, but poll so an interrupt/hang-up is
            // honoured even if `ask` ignores its AbortSignal.
            await Promise.race([
              new Promise<void>((r) => {
                wakeRef.current = r;
              }),
              new Promise<void>((r) => setTimeout(r, 25)),
            ]);
            continue;
          }
          if (deps.isMuted()) continue; // muted: generate, but no audio
          await speakClause(clause);
        }

        if (stopped) return 'stop';
        if (interrupted) {
          if (phase !== 'listening') send({ type: 'interrupt' });
          return 'interrupted';
        }

        if (speakFailed) {
          // TTS died mid-reply: stop generating, keep the text for the
          // transcript, and re-arm listening. Never kill the call for TTS.
          controller.abort();
          await Promise.race([producer, new Promise<void>((r) => setTimeout(r, 5000))]);
          if (stopped) return 'stop';
          if (interrupted) {
            if (phase !== 'listening') send({ type: 'interrupt' });
            return 'interrupted';
          }
          const heard = (finalText || streamedText || '').trim();
          announce(heard);
          if (heard) deps.onReply?.(heard);
          send({ type: 'speak-finished' });
          return 'done';
        }

        // Producer finished (the consumer only exits early on
        // stop/interrupt/TTS failure, handled above).
        const clean = (finalText || '').trim();

        if (producerError !== null || !clean) {
          if (spokeAny) {
            // Partial reply already heard: keep it, do not retry/repeat.
            log(`brain failed mid-reply, keeping partial: ${String(producerError)}`);
            deps.onReply?.(streamedText.trim() || clean);
            send({ type: 'speak-finished' });
            return 'done';
          }
          if (attempt < cfg.thinkRetryLimit) {
            attempt += 1;
            log(`brain retry ${attempt}/${cfg.thinkRetryLimit}: ${String(producerError ?? 'empty reply')}`);
            continue;
          }
          // She stays in the call and invites a repeat instead of hanging.
          send({ type: 'think-failed' });
          deps.onReply?.(cfg.thinkFallback);
          return 'failed';
        }

        // Flush whatever the stream had not emitted yet (the whole reply,
        // when `ask` does not stream) and speak it in clause order.
        if (!speakFailed && !deps.isMuted()) {
          for (const clause of splitter.flush(clean)) {
            if (stopped) return 'stop';
            if (interrupted) {
              if (phase !== 'listening') send({ type: 'interrupt' });
              return 'interrupted';
            }
            await speakClause(clause);
            if (speakFailed) break;
          }
        } else {
          splitter.flush(clean);
        }

        if (stopped) return 'stop';
        if (interrupted) {
          if (phase !== 'listening') send({ type: 'interrupt' });
          return 'interrupted';
        }
        announce(clean);
        deps.onReply?.(clean);
        send({ type: 'speak-finished' });
        return 'done';
      } finally {
        stopBargeRef.current?.();
        if (generationAbort === controller) generationAbort = null;
      }
    }
  };

  /* ---------------- the cycle ---------------- */

  const speakOpening = async () => {
    const line = (deps.opening ?? '').trim();
    if (!line || stopped || deps.isMuted()) return;
    const parts = deps.split(line, cfg.maxChunk).filter((p) => p.trim().length > 0);
    for (const part of parts) {
      if (stopped || interrupted) break;
      // speakOne arms the 400 ms mic settle: the first listen must not
      // open on the greeting's speaker tail.
      if (!(await speakOne(part))) break;
    }
    if (!stopped) send({ type: 'speak-finished' });
  };

  const run = async () => {
    send({ type: 'open' });
    await speakOpening();
    while (!stopped) {
      const heard = await listenTurn();
      if (heard.kind === 'stop') break;

      // Thinking and speaking are one streaming turn: clauses are spoken
      // as the brain emits them. 'done', 'interrupted' and 'failed' (brain
      // apologised politely) all loop back to listening; the settle armed
      // by speakOne runs before the mic re-opens.
      const outcome = await streamTurn(heard.text);
      if (outcome === 'stop') break;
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
