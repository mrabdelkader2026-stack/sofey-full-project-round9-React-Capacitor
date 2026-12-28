/**
 * bargeIn.ts — talking over her, while she talks.
 *
 * The old behaviour: `bargeIn: false` on the offline call, so the only way to
 * stop her was the speaker button. Turning the flag on was not enough either,
 * because the loop reused `listenOnce()` as its "probe": that call asks for a
 * single result with no partials, so nothing fires until the user stops talking
 * and the recogniser finishes a whole utterance. By then she had finished the
 * sentence. On top of that, the probe and the next listening turn fought over
 * the one Android recogniser.
 *
 * What this module does instead:
 *  - opens its OWN recogniser session with partial results, so the very first
 *    partial word is enough to stop her. That is the "no round trip" part: the
 *    decision happens in the partial callback, not after a final transcript and
 *    not after the brain.
 *  - holds the audio-focus duck (audioFocus.ts) for exactly as long as it is
 *    open, so her voice is quieter in the mic than the user's.
 *  - never throws into the loop. A platform that refuses to start (recogniser
 *    busy, service missing, permission) reports `onUnavailable` once and the
 *    call carries on with tap-to-interrupt. A leaked hold or a stuck loop is
 *    worse than no barge-in.
 *  - is stoppable more than once, synchronously, and always releases the duck.
 *
 * Everything is injected through `deps` so the whole thing is testable without
 * a phone: tests hand in a fake session and drive partial/final/fail.
 */
import { Capacitor } from '@capacitor/core';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';
import { armSpeakingDuck } from './audioFocus';

export interface BargeHandlers {
  /** Called for every partial transcript, as soon as it exists. */
  onPartial: (text: string) => void;
  /** Called once when the platform returns a final transcript. */
  onFinal: (text: string) => void;
  /** Called when the platform refuses or drops the session. */
  onFail: (err: unknown) => void;
}

export interface BargeSession {
  stop: () => void;
}

export interface BargeDeps {
  open: (handlers: BargeHandlers, lang: string) => BargeSession;
}

export interface BargeProbe {
  /** False when the platform has no second recogniser to offer. */
  available: boolean;
  /** Idempotent, synchronous, releases the duck. Safe before the session starts. */
  stop: () => void;
  /** Best transcript heard, resolving on stop or on the platform's final. */
  done: Promise<string>;
}

export interface BargeProbeOptions {
  /** Full BCP-47 tag, passed to the recogniser untouched. */
  lang: string;
  onSpeech: (partial: string) => void;
  onUnavailable?: (reason?: string) => void;
  /** Test seam. `undefined` = use the platform, `null` = pretend there is none. */
  deps?: BargeDeps | null;
}

/**
 * Would this transcript just be her own voice coming back through the speaker?
 * Heuristic on purpose: the phone's mic hears the loudspeaker, and an echo that
 * is accepted as a barge-in cuts her off mid-sentence for no reason. A single
 * long word or most of a short phrase taken from what she is saying counts as
 * echo; anything else counts as the user.
 */
export function isLikelyEcho(heard: string, spoken: string): boolean {
  const words = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
      .split(/\s+/)
      .filter(Boolean);
  const h = words(heard);
  if (!h.length) return false;
  const said = new Set(words(spoken));
  if (!said.size) return false;
  const hits = h.filter((w) => said.has(w)).length;
  if (h.length === 1) return h[0]!.length >= 3 && said.has(h[0]!);
  return hits / h.length >= 0.6;
}

/** Opens a session on the platform's second recogniser, with partial results. */
function platformDeps(): BargeDeps | null {
  if (Capacitor.isNativePlatform()) {
    return {
      open: (handlers, lang) => {
        let stopped = false;
        // addListener resolves to a handle whose remove() unregisters the
        // listener. Awaiting the promises alone (the old code) leaked two
        // listeners per speaking turn, multiplying partial callbacks over
        // a long call. Keep the handles and actually remove them.
        const removers: Array<Promise<{ remove: () => Promise<void> }>> = [];
        const removeAll = () => {
          removers.splice(0).forEach((p) => {
            void p.then((handle) => handle.remove()).catch(() => undefined);
          });
        };
        try {
          removers.push(
            SpeechRecognition.addListener('partialResults', (data: { matches?: string[] }) => {
              const text = (data?.matches?.[0] || '').trim();
              if (text && !stopped) handlers.onPartial(text);
            })
          );
          removers.push(
            SpeechRecognition.addListener('listeningState', (data: { status?: string }) => {
              // A session the system closed on its own: report it, the loop must not sit waiting.
              if (!stopped && data?.status === 'stopped') handlers.onFail(new Error('recogniser stopped'));
            })
          );
        } catch (err) {
          handlers.onFail(err);
        }
        const started = SpeechRecognition.start({
          language: lang,
          maxResults: 1,
          partialResults: true,
          popup: false,
        });
        started.then(
          (res) => {
            const text = (res?.matches?.[0] || '').trim();
            if (!stopped && text) handlers.onFinal(text);
          },
          (err) => {
            if (!stopped) handlers.onFail(err);
          }
        );
        return {
          stop: () => {
            if (stopped) return;
            stopped = true;
            void SpeechRecognition.stop().catch(() => undefined);
            removeAll();
          },
        };
      },
    };
  }
  const w = typeof window !== 'undefined' ? (window as any) : null;
  const Ctor = w && (w.SpeechRecognition || w.webkitSpeechRecognition);
  if (!Ctor) return null;
  return {
    open: (handlers, lang) => {
      let stopped = false;
      const rec = new Ctor();
      rec.lang = lang;
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.onresult = (e: any) => {
        if (stopped) return;
        let interim = '';
        let final = '';
        for (let i = e.resultIndex ?? 0; i < e.results.length; i += 1) {
          const r = e.results[i];
          const text = r?.[0]?.transcript || '';
          if (r?.isFinal) final += ` ${text}`;
          else interim += ` ${text}`;
        }
        if (interim.trim()) handlers.onPartial(interim.trim());
        if (final.trim()) handlers.onFinal(final.trim());
      };
      rec.onerror = (e: any) => {
        if (stopped) return;
        if (e?.error === 'aborted' || e?.error === 'no-speech') return;
        handlers.onFail(e);
      };
      try {
        rec.start();
      } catch (err) {
        handlers.onFail(err);
      }
      return {
        stop: () => {
          if (stopped) return;
          stopped = true;
          try {
            rec.abort();
          } catch {
            // already gone
          }
        },
      };
    },
  };
}

/**
 * Open a barge-in probe for the duration of one speaking turn.
 * Never throws; if the platform has nothing to offer the probe is inert.
 */
export function startBargeProbe(opts: BargeProbeOptions): BargeProbe {
  const deps = opts.deps === undefined ? platformDeps() : opts.deps;
  let settled = false;
  let best = '';
  let release: (() => void) | null = null;
  let session: BargeSession | null = null;
  let resolveDone: (text: string) => void = () => {};
  const done = new Promise<string>((resolve) => {
    resolveDone = resolve;
  });

  if (!deps) {
    return { available: false, stop: () => {}, done: Promise.resolve('') };
  }

  const finish = (text: string) => {
    if (settled) return;
    settled = true;
    if (release) {
      release();
      release = null;
    }
    resolveDone(text);
  };

  const stop = () => {
    if (settled) return;
    try {
      session?.stop();
    } catch {
      // nothing to stop
    }
    finish(best);
  };

  let unavailable = false;
  const fail = (err: unknown) => {
    if (settled) return;
    unavailable = true;
    try {
      session?.stop();
    } catch {
      // nothing to stop
    }
    finish(best);
    if (best === '') opts.onUnavailable?.(err instanceof Error ? err.message : String(err ?? 'unavailable'));
  };

  try {
    release = armSpeakingDuck();
    session = deps.open(
      {
        onPartial: (text) => {
          if (settled) return;
          const clean = text.trim();
          if (!clean) return;
          best = clean;
          opts.onSpeech(clean);
        },
        onFinal: (text) => {
          if (settled) return;
          const clean = text.trim();
          if (clean) best = clean;
          // Tear the platform session down now (removes its listeners);
          // waiting for stop() would leak them, because finish() settles
          // the probe and stop() then no-ops.
          try {
            session?.stop();
          } catch {
            // nothing to stop
          }
          finish(best);
        },
        onFail: fail,
      },
      opts.lang
    );
  } catch (err) {
    fail(err);
  }

  return {
    get available() {
      return !unavailable;
    },
    stop,
    done,
  };
}
