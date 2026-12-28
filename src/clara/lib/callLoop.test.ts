import { describe, expect, it, vi } from 'vitest';
import {
  CALL_PHASES,
  canInterrupt,
  isLegal,
  isRetryableListenError,
  isSilence,
  reduceCall,
  runCallLoop,
  stepCall,
  type CallEvent,
  type CallLoopDeps,
  type CallPhase,
} from './callLoop';

const events: CallEvent[] = [
  { type: 'open' },
  { type: 'listening-started' },
  { type: 'heard', text: 'hello' },
  { type: 'silence' },
  { type: 'listen-failed', retryable: true },
  { type: 'listen-failed', retryable: false },
  { type: 'reply', text: 'hi' },
  { type: 'think-failed' },
  { type: 'speak-started' },
  { type: 'speak-finished' },
  { type: 'interrupt' },
  { type: 'barge-in', text: '' },
  { type: 'mute-changed', muted: true },
];

describe('transition table', () => {
  it('covers every phase and event combination without throwing', () => {
    for (const p of CALL_PHASES) {
      for (const e of events) {
        expect(CALL_PHASES).toContain(reduceCall(p, e));
      }
    }
  });

  it('walks the documented cycle', () => {
    let p: CallPhase = 'starting';
    p = reduceCall(p, { type: 'open' });
    expect(p).toBe('starting');
    p = reduceCall(p, { type: 'listening-started' });
    expect(p).toBe('listening');
    p = reduceCall(p, { type: 'heard', text: 'hello' });
    expect(p).toBe('thinking');
    p = reduceCall(p, { type: 'reply', text: 'hi there' });
    expect(p).toBe('speaking');
    p = reduceCall(p, { type: 'speak-finished' });
    expect(p).toBe('listening');
  });

  it('rejects a transcript that nobody was listening for', () => {
    const r = stepCall('speaking', { type: 'heard', text: 'late resolve' });
    expect(r.ignored).toBe(true);
    expect(r.phase).toBe('speaking');
  });

  it('never allows a second speaker', () => {
    expect(isLegal('listening', { type: 'speak-started' })).toBe(false);
    expect(isLegal('thinking', { type: 'speak-started' })).toBe(false);
    expect(isLegal('speaking', { type: 'speak-started' })).toBe(true);
  });

  it('allows interrupt only while she talks or thinks', () => {
    expect(canInterrupt('speaking')).toBe(true);
    expect(canInterrupt('thinking')).toBe(true);
    expect(canInterrupt('listening')).toBe(false);
    expect(canInterrupt('starting')).toBe(false);
    expect(isLegal('listening', { type: 'interrupt' })).toBe(false);
    expect(reduceCall('speaking', { type: 'interrupt' })).toBe('listening');
    expect(reduceCall('thinking', { type: 'interrupt' })).toBe('listening');
  });

  it('treats fatal recogniser errors as terminal and retryable ones as not', () => {
    expect(reduceCall('listening', { type: 'listen-failed', retryable: true })).toBe('listening');
    expect(reduceCall('listening', { type: 'listen-failed', retryable: false })).toBe('error');
  });
});

describe('error classification', () => {
  it('retries silence-shaped errors', () => {
    for (const e of ['no-match', 'timeout', 'ERROR_NO_MATCH', 'ERROR_SPEECH_TIMEOUT', 'busy']) {
      expect(isRetryableListenError(e)).toBe(true);
    }
  });

  it('does not retry permission and unsupported-language errors', () => {
    for (const e of [
      'not-allowed',
      'ERROR_INSUFFICIENT_PERMISSIONS',
      'language-not-supported',
      'Speech recognition not available',
    ]) {
      expect(isRetryableListenError(e)).toBe(false);
    }
  });

  it('reads codes out of plugin error objects', () => {
    expect(isRetryableListenError({ code: 'ERROR_NO_MATCH', message: '' })).toBe(true);
    expect(isRetryableListenError({ code: 'ERROR_INSUFFICIENT_PERMISSIONS' })).toBe(false);
  });

  it('classifies silence separately from hard failures', () => {
    expect(isSilence('no-match')).toBe(true);
    expect(isSilence('timeout')).toBe(true);
    expect(isSilence({ code: 'ERROR_NO_MATCH' })).toBe(true);
    expect(isSilence('permission denied')).toBe(false);
  });
});

/* ------------------------------------------------------------------ *
 * The loop, driven by fake plugin deps
 * ------------------------------------------------------------------ */

type Log = string[];

function harness(over: Partial<CallLoopDeps> = {}) {
  const log: Log = [];
  const phases: CallPhase[] = [];
  const transcripts = [...(over as { queue?: string[] }).queue ?? []];
  let speakStop = false;
  let muted = false;

  const deps: CallLoopDeps & { queue: string[]; barges: string[] } = {
    queue: transcripts,
    barges: [],
    lang: 'en',
    listen: async (opts?: { onSpeechStart?: () => void }): Promise<string> => {
      if (opts?.onSpeechStart) {
        // Barge-in probe: on a real phone this sits waiting for a voice while
        // she talks. It only resolves if the harness is told to barge in.
        const barge = (deps as unknown as { barges: string[] }).barges.shift();
        if (barge === undefined) return new Promise<string>(() => {});
        opts.onSpeechStart();
        return barge;
      }
      const next = deps.queue.shift();
      if (next === undefined) {
        // Nothing left to say: block forever, the loop should just sit listening.
        return new Promise<string>(() => {});
      }
      if (next.startsWith('!')) throw { code: next.slice(1) };
      return next;
    },
    stopListening: () => log.push('stopListening'),
    ask: async (t) => {
      log.push(`ask:${t}`);
      return `reply to ${t}`;
    },
    speak: async (chunk) => {
      log.push(`speak:${chunk}`);
      if (speakStop) throw new Error('stopped');
    },
    stopSpeaking: () => {
      speakStop = true;
      log.push('stopSpeaking');
    },
    split: (text, max) =>
      text.length <= max ? [text] : text.match(new RegExp(`[\\s\\S]{1,${max}}`, 'g')) ?? [text],
    isMuted: () => muted,
    onPhase: (p) => phases.push(p),
    sleep: async () => {},
    log: () => {},
    ...over,
  };

  return {
    deps,
    log,
    phases,
    setMuted: (v: boolean) => {
      muted = v;
    },
  };
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));
async function settle(n = 40) {
  for (let i = 0; i < n; i += 1) await tick();
}

describe('runCallLoop', () => {
  it('walks listening -> thinking -> speaking -> listening driven by events', async () => {
    const h = harness();
    (h.deps as unknown as { queue: string[] }).queue.push('hello');
    const loop = runCallLoop(h.deps);
    await settle();
    expect(h.phases).toEqual(['starting', 'listening', 'thinking', 'speaking', 'listening']);
    expect(h.log).toContain('ask:hello');
    expect(h.log.some((l) => l.startsWith('speak:'))).toBe(true);
    loop.stop();
  });

  it('keeps looping for several turns without a timer', async () => {
    const h = harness();
    (h.deps as unknown as { queue: string[] }).queue.push('one', 'two', 'three');
    const loop = runCallLoop(h.deps);
    await settle(60);
    const asks = h.log.filter((l) => l.startsWith('ask:'));
    expect(asks).toEqual(['ask:one', 'ask:two', 'ask:three']);
    loop.stop();
  });

  it('survives a no-match and stays listening instead of parking on error', async () => {
    const h = harness();
    (h.deps as unknown as { queue: string[] }).queue.push('!ERROR_NO_MATCH', 'hello');
    const loop = runCallLoop(h.deps);
    await settle();
    expect(h.phases).not.toContain('error');
    expect(h.log).toContain('ask:hello');
    loop.stop();
  });

  it('gives up with error only when the failure is fatal', async () => {
    const h = harness();
    (h.deps as unknown as { queue: string[] }).queue.push('!ERROR_INSUFFICIENT_PERMISSIONS');
    const loop = runCallLoop(h.deps);
    await settle();
    expect(h.phases[0]).toBe('starting');
    expect(h.phases).toContain('error');
    expect(loop.phase()).toBe('error');
  });

  it('retries a flaky recogniser up to the limit then errors', async () => {
    const h = harness({ listenRetryLimit: 2 });
    (h.deps as unknown as { queue: string[] }).queue.push('!busy', '!busy', '!busy', 'later');
    const loop = runCallLoop(h.deps);
    await settle();
    expect(loop.phase()).toBe('error');
  });

  it('counts silence and reports it without dying', async () => {
    const silence: number[] = [];
    const h = harness({ onSilence: (n) => silence.push(n) });
    (h.deps as unknown as { queue: string[] }).queue.push('!no-match', '!no-match', '!no-match', 'hey');
    const loop = runCallLoop(h.deps);
    await settle();
    expect(silence).toEqual([1, 2, 3]);
    expect(h.log).toContain('ask:hey');
    loop.stop();
  });

  it('interrupt() during speaking stops the audio and returns to listening', async () => {
    const h = harness();
    let release: () => void = () => {};
    (h.deps as CallLoopDeps).speak = async (chunk) => {
      h.log.push(`speak:${chunk}`);
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    };
    (h.deps as unknown as { queue: string[] }).queue.push('hello');
    const loop = runCallLoop(h.deps);
    await settle();
    expect(loop.phase()).toBe('speaking');
    loop.interrupt();
    release();
    await settle();
    expect(h.log).toContain('stopSpeaking');
    expect(loop.phase()).toBe('listening');
    loop.stop();
  });

  it('interrupt() during thinking skips the reply entirely', async () => {
    const h = harness();
    let releaseThinking: () => void = () => {};
    (h.deps as CallLoopDeps).ask = async (t) => {
      h.log.push(`ask:${t}`);
      await new Promise<void>((resolve) => {
        releaseThinking = resolve;
      });
      return 'late answer';
    };
    (h.deps as unknown as { queue: string[] }).queue.push('hello');
    const loop = runCallLoop(h.deps);
    await settle();
    expect(loop.phase()).toBe('thinking');
    loop.interrupt();
    releaseThinking();
    await settle();
    expect(h.log.some((l) => l.startsWith('speak:'))).toBe(false);
    expect(loop.phase()).toBe('listening');
    loop.stop();
  });

  it('interrupt() while listening is ignored (hanging up is a different action)', async () => {
    const h = harness();
    (h.deps as unknown as { queue: string[] }).queue.push('hello');
    const loop = runCallLoop(h.deps);
    await settle(2);
    const before = loop.phase();
    loop.interrupt();
    await settle(2);
    expect(loop.phase()).toBe(before);
    loop.stop();
  });

  it('falls back with a short apology when the brain fails twice, then keeps listening', async () => {
    const replies: string[] = [];
    const h = harness({ onReply: (r) => replies.push(r) });
    let calls = 0;
    (h.deps as CallLoopDeps).ask = async () => {
      calls += 1;
      throw new Error('GGUF exploded');
    };
    (h.deps as unknown as { queue: string[] }).queue.push('hello');
    const loop = runCallLoop(h.deps);
    await settle();
    expect(calls).toBe(2); // one retry
    expect(replies[0]).toMatch(/say it again/i);
    expect(loop.phase()).toBe('listening');
    loop.stop();
  });

  it('stops her mid-sentence when the user talks over her, and uses what they said', async () => {
    const h = harness();
    const barges = (h.deps as unknown as { barges: string[] }).barges;
    (h.deps as unknown as { queue: string[] }).queue.push('hello', 'and another thing');
    (h.deps as CallLoopDeps).speak = async (chunk) => {
      h.log.push(`speak:${chunk}`);
      // Long chunk: while it "plays", the user starts talking.
      barges.push('wait, stop');
      await new Promise<void>((resolve) => setTimeout(resolve, 20));
    };
    const loop = runCallLoop({ ...h.deps, bargeIn: true });
    await settle(60);
    expect(h.log).toContain('stopSpeaking');
    // Her words became the next turn instead of being thrown away.
    expect(h.log.filter((l) => l.startsWith('ask:'))).toContain('ask:wait, stop');
    loop.stop();
  });

  it('speaks the opening line once, then starts listening', async () => {
    const h = harness({ opening: 'Hi Sam, go ahead.' });
    const loop = runCallLoop(h.deps);
    await settle();
    expect(h.log[0]).toBe('speak:Hi Sam, go ahead.');
    expect(h.phases.slice(0, 3)).toEqual(['starting', 'speaking', 'listening']);
    loop.stop();
  });

  it('does not speak at all while muted, and re-arms instead', async () => {
    const h = harness();
    h.setMuted(true);
    (h.deps as unknown as { queue: string[] }).queue.push('hello');
    const loop = runCallLoop(h.deps);
    await settle();
    expect(h.log.some((l) => l.startsWith('speak:'))).toBe(false);
    expect(loop.phase()).toBe('listening');
    loop.stop();
  });

  it('stop() silences TTS and TTS failure never kills the loop', async () => {
    const h = harness();
    (h.deps as CallLoopDeps).speak = async () => {
      throw new Error('tts engine died');
    };
    (h.deps as unknown as { queue: string[] }).queue.push('hello');
    const loop = runCallLoop(h.deps);
    await settle();
    expect(loop.phase()).toBe('listening');
    loop.stop();
    expect(h.log).toContain('stopSpeaking');
    expect(loop.phase()).toBe('listening');
  });

  it('ignores a late reply that arrives after the user already hung up', async () => {
    const h = harness();
    let release: () => void = () => {};
    (h.deps as CallLoopDeps).ask = async () => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return 'too late';
    };
    (h.deps as unknown as { queue: string[] }).queue.push('hello');
    const loop = runCallLoop(h.deps);
    await settle();
    loop.stop();
    release();
    await settle();
    expect(h.log.some((l) => l.startsWith('speak:'))).toBe(false);
  });
});

/* ------------------------------------------------------------------ *
 * Barge-in through a partial-results probe (the path the phone uses)
 * ------------------------------------------------------------------ */

describe('barge-in with a partial-results probe', () => {
  /** A loop that is already speaking, with a probe the test can fire. */
  async function speakingLoop(over: Partial<CallLoopDeps> = {}) {
    const h = harness();
    const fire: { onSpeech: ((t: string) => void) | null } = { onSpeech: null };
    const stopProbe = vi.fn();
    let unavailable: ((r?: string) => void) | null = null;
    (h.deps as unknown as { queue: string[] }).queue.push('hello', 'and another thing');
    (h.deps as CallLoopDeps).speak = async (chunk) => {
      h.log.push(`speak:${chunk}`);
      await new Promise<void>((r) => setTimeout(r, 40));
    };
    const loop = runCallLoop({
      ...h.deps,
      bargeIn: true,
      bargeProbe: (opts) => {
        fire.onSpeech = opts.onSpeech;
        unavailable = opts.onUnavailable ?? null;
        return { stop: stopProbe, done: Promise.resolve(''), available: true };
      },
      ...over,
    });
    await settle(20);
    return { h, loop, fire, stopProbe, unavailable: () => unavailable };
  }

  it('stops her on the first partial word and makes it the next turn', async () => {
    const { h, loop, fire, stopProbe } = await speakingLoop();
    expect(loop.phase()).toBe('speaking');
    fire.onSpeech?.('wait stop');
    await settle(60);
    expect(h.log).toContain('stopSpeaking');
    expect(h.log.filter((l) => l.startsWith('ask:'))).toContain('ask:wait stop');
    expect(stopProbe).toHaveBeenCalled();
    loop.stop();
  });

  it('ignores her own voice coming back through the speaker', async () => {
    const { h, loop, fire } = await speakingLoop({ isEcho: () => true });
    fire.onSpeech?.('good evening i missed you');
    await settle(60);
    expect(h.log).not.toContain('stopSpeaking');
    expect(h.log.filter((l) => l.startsWith('ask:'))).not.toContain('ask:good evening i missed you');
    loop.stop();
  });

  it('keeps the call alive and tappable when the platform refuses to listen while she speaks', async () => {
    const unavailable: Array<string | undefined> = [];
    const h = harness();
    (h.deps as unknown as { queue: string[] }).queue.push('hello');
    (h.deps as CallLoopDeps).speak = async (chunk) => {
      h.log.push(`speak:${chunk}`);
      await new Promise<void>((r) => setTimeout(r, 40));
    };
    const loop = runCallLoop({
      ...h.deps,
      bargeIn: true,
      bargeProbe: (opts) => {
        opts.onUnavailable?.('recogniser busy');
        return { stop: () => {}, done: Promise.resolve(''), available: false };
      },
      onBargeUnavailable: (r) => unavailable.push(r),
    });
    await settle(20);
    expect(unavailable[0]).toBe('recogniser busy');
    expect(loop.phase()).toBe('speaking');
    loop.interrupt(); // the tap still works
    await settle(40);
    expect(loop.phase()).toBe('listening');
    loop.stop();
  });

  it('a probe that throws does not take the loop down', async () => {
    const unavailable: Array<string | undefined> = [];
    const h = harness();
    (h.deps as unknown as { queue: string[] }).queue.push('hello');
    (h.deps as CallLoopDeps).speak = async (chunk) => {
      h.log.push(`speak:${chunk}`);
      await new Promise<void>((r) => setTimeout(r, 40));
    };
    const loop = runCallLoop({
      ...h.deps,
      bargeIn: true,
      bargeProbe: () => {
        throw new Error('no recogniser');
      },
      onBargeUnavailable: (r) => unavailable.push(r),
    });
    await settle(8);
    expect(unavailable.length).toBe(1);
    expect(loop.phase()).toBe('speaking');
    loop.stop();
  });

  it('is OFF by default: no probe is armed unless bargeIn is opted into', async () => {
    const h = harness();
    let asked = 0;
    (h.deps as unknown as { queue: string[] }).queue.push('hello');
    const loop = runCallLoop({
      ...h.deps,
      bargeProbe: () => {
        asked += 1;
        return { stop: () => {}, done: Promise.resolve(''), available: true };
      },
    });
    await settle(20);
    expect(asked).toBe(0);
    expect(h.log.some((l) => l.startsWith('speak:'))).toBe(true); // she still speaks
    loop.stop();
  });

  it('never stays stuck in speaking when the platform never settles its speak()', async () => {
    const h = harness();
    (h.deps as CallLoopDeps).speak = () => new Promise<void>(() => {});
    (h.deps as unknown as { queue: string[] }).queue.push('hello');
    const fire: { onSpeech: ((t: string) => void) | null } = { onSpeech: null };
    const loop = runCallLoop({
      ...h.deps,
      bargeIn: true,
      bargeProbe: (opts) => {
        fire.onSpeech = opts.onSpeech;
        return { stop: () => {}, done: Promise.resolve(''), available: true };
      },
    });
    await settle(10);
    expect(loop.phase()).toBe('speaking');
    fire.onSpeech?.('stop please');
    await settle(40);
    // She was cut off and the loop moved on instead of waiting on a promise that never comes.
    expect(h.log).toContain('stopSpeaking');
    expect(loop.phase()).toBe('listening');
    loop.stop();
  });

  it('gives up on a chunk that never settles rather than parking the call', async () => {
    const logs: string[] = [];
    const h = harness({ speakCeilingMs: 40, log: (m) => logs.push(m) });
    (h.deps as CallLoopDeps).speak = () => new Promise<void>(() => {});
    (h.deps as unknown as { queue: string[] }).queue.push('hello');
    const loop = runCallLoop(h.deps);
    await settle(60);
    expect(logs.some((l) => /did not settle/.test(l))).toBe(true);
    expect(loop.phase()).toBe('listening');
    loop.stop();
  });
});

/* ------------------------------------------------------------------ *
 * Mic settle, silence backoff, ERROR_CLIENT, clause streaming
 * ------------------------------------------------------------------ */

describe('mic settle and recogniser cooldown', () => {
  function recordingSleep() {
    const sleeps: number[] = [];
    return { sleeps, sleep: async (ms: number) => { sleeps.push(ms); } };
  }

  it('settles exactly 400 ms once after the greeting, before the mic opens', async () => {
    const { sleeps, sleep } = recordingSleep();
    const h = harness({ opening: 'Hi Sam, go ahead.', sleep });
    const order: string[] = [];
    const baseListen = h.deps.listen;
    h.deps.listen = async (opts) => { order.push('listen'); return baseListen(opts); };
    const loop = runCallLoop(h.deps);
    await settle();
    expect(sleeps).toEqual([400]);
    expect(h.log[0]).toBe('speak:Hi Sam, go ahead.');
    expect(order).toEqual(['listen']);
    loop.stop();
  });

  it('settles 400 ms after each spoken reply, not stacked with retry backoff', async () => {
    const { sleeps, sleep } = recordingSleep();
    const h = harness({ sleep });
    (h.deps as unknown as { queue: string[] }).queue.push('one', 'two');
    const loop = runCallLoop(h.deps);
    await settle(60);
    // No greeting: first listen has no settle. One settle per reply.
    expect(sleeps).toEqual([400, 400]);
    loop.stop();
  });

  it('silence retries sleep with capped backoff instead of churning', async () => {
    const { sleeps, sleep } = recordingSleep();
    const h = harness({ sleep });
    (h.deps as unknown as { queue: string[] }).queue.push(
      '!ERROR_NO_MATCH', '!ERROR_NO_MATCH', '', '!ERROR_SPEECH_TIMEOUT', 'hey'
    );
    const loop = runCallLoop(h.deps);
    await settle(60);
    expect(sleeps.slice(0, 4)).toEqual([600, 1200, 2400, 4000]); // doubling, capped
    expect(h.log).toContain('ask:hey');
    expect(h.phases).not.toContain('error');
    loop.stop();
  });

  it('ERROR_CLIENT / recognizer_busy are retryable with delay, not fatal', async () => {
    expect(isRetryableListenError('ERROR_CLIENT')).toBe(true);
    expect(isRetryableListenError({ code: 'error_client' })).toBe(true);
    expect(isRetryableListenError('ERROR_RECOGNIZER_BUSY')).toBe(true);
    const { sleeps, sleep } = recordingSleep();
    const h = harness({ sleep });
    (h.deps as unknown as { queue: string[] }).queue.push('!ERROR_CLIENT', '!ERROR_RECOGNIZER_BUSY', 'hello');
    const loop = runCallLoop(h.deps);
    await settle(60);
    expect(h.phases).not.toContain('error');
    expect(h.log).toContain('ask:hello');
    expect(sleeps.slice(0, 2)).toEqual([350, 700]); // retry backoff, never zero
    loop.stop();
  });

  it('gives up only after the capped number of consecutive client errors', async () => {
    const h = harness({ listenRetryLimit: 2 });
    (h.deps as unknown as { queue: string[] }).queue.push(
      '!ERROR_CLIENT', '!ERROR_CLIENT', '!ERROR_CLIENT', 'later'
    );
    const loop = runCallLoop(h.deps);
    await settle();
    expect(loop.phase()).toBe('error');
  });
});

describe('clause-streaming replies', () => {
  it('speaks the first clause while the brain is still generating', async () => {
    const h = harness();
    (h.deps as unknown as { queue: string[] }).queue.push('hello');
    let releaseBrain: () => void = () => {};
    (h.deps as CallLoopDeps).ask = async (_t, onToken) => {
      onToken?.('تمام يا حبيبي أنا هنا،');
      onToken?.('تمام يا حبيبي أنا هنا، ولسه بكمل كلامي معاك دلوقتي');
      await new Promise<void>((r) => { releaseBrain = r; });
      return 'تمام يا حبيبي أنا هنا، ولسه بكمل كلامي معاك دلوقتي حالا';
    };
    const loop = runCallLoop(h.deps);
    await settle(20);
    // First clause already spoken; brain has not returned yet.
    expect(h.log).toContain('speak:تمام يا حبيبي أنا هنا،');
    expect(loop.phase()).toBe('speaking');
    releaseBrain();
    await settle(40);
    expect(h.log).toContain('speak:ولسه بكمل كلامي معاك دلوقتي حالا');
    expect(loop.phase()).toBe('listening');
    loop.stop();
  });

  it('interrupt during streaming aborts generation and discards queued clauses', async () => {
    const h = harness();
    (h.deps as unknown as { queue: string[] }).queue.push('hello');
    let aborted = false;
    (h.deps as CallLoopDeps).ask = async (_t, onToken, signal) => {
      signal?.addEventListener('abort', () => { aborted = true; });
      onToken?.('one two three four five, six seven');
      await new Promise<void>((r) => setTimeout(r, 60));
      onToken?.('one two three four five, six seven eight nine ten eleven, twelve');
      return 'one two three four five, six seven eight nine ten eleven, twelve';
    };
    const loop = runCallLoop(h.deps);
    await settle(20);
    expect(h.log).toContain('speak:one two three four five,');
    loop.interrupt();
    await settle(80);
    expect(aborted).toBe(true);
    expect(h.log.some((l) => l.includes('twelve'))).toBe(false);
    expect(loop.phase()).toBe('listening');
    loop.stop();
  });

  it('a brain failure after clauses were spoken keeps the partial reply', async () => {
    const replies: string[] = [];
    const h = harness({ onReply: (r) => replies.push(r) });
    (h.deps as unknown as { queue: string[] }).queue.push('hello');
    let calls = 0;
    (h.deps as CallLoopDeps).ask = async (_t, onToken) => {
      calls += 1;
      onToken?.('one two three four five, six');
      throw new Error('GGUF died mid-reply');
    };
    const loop = runCallLoop(h.deps);
    await settle(40);
    expect(calls).toBe(1); // no retry: she already said part of it
    expect(h.log).toContain('speak:one two three four five,');
    expect(replies[0]).toContain('one two three four five');
    expect(loop.phase()).toBe('listening');
    loop.stop();
  });

  it('non-streaming ask still works: whole reply flushed as clauses', async () => {
    const h = harness();
    (h.deps as unknown as { queue: string[] }).queue.push('hello');
    (h.deps as CallLoopDeps).ask = async () =>
      'First part of the answer here. Second part follows right after it now.';
    const loop = runCallLoop(h.deps);
    await settle(40);
    const spoken = h.log.filter((l) => l.startsWith('speak:')).map((l) => l.slice(6));
    expect(spoken.join(' ')).toContain('First part of the answer here.');
    expect(spoken.join(' ')).toContain('Second part follows');
    expect(loop.phase()).toBe('listening');
    loop.stop();
  });
});
