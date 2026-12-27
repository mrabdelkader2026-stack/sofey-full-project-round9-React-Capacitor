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
    (h.deps as unknown as { queue: string[] }).queue.push('!no speech input', '!no speech input', '!no speech input', 'hey');
    const loop = runCallLoop(h.deps);
    await settle();
    expect(silence).toEqual([1, 2, 3]);
    expect(h.log).toContain('ask:hey');
    loop.stop();
  });

  it('counts a recogniser that matched nothing apart from silence, and resets on a transcript', async () => {
    const silence: number[] = [];
    const noMatch: Array<[number, string]> = [];
    const h = harness({
      onSilence: (n) => silence.push(n),
      onNoMatch: (n, detail) => noMatch.push([n, detail]),
    });
    // A phone with no model for the language answers every turn this way.
    (h.deps as unknown as { queue: string[] }).queue.push('!no-match', '!no-match', '!no-match', 'hello');
    const loop = runCallLoop(h.deps);
    await settle();
    expect(noMatch.map(([n]) => n)).toEqual([1, 2, 3]);
    expect(noMatch[0]?.[1]).toContain('no-match');
    // Not silence: the nudge counter must not be what reports this.
    expect(silence).toEqual([]);
    expect(h.log).toContain('ask:hello');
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

  it('is off by default: the loop opens no second recogniser unless told to', async () => {
    // The plugin keeps one recogniser for the whole app, and a second session stopped the
    // one that had just opened, so barge-in is off unless a caller asks for it.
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
    loop.stop();
  });

  it('opens a probe when the caller turns barge-in on', async () => {
    const h = harness();
    let asked = 0;
    (h.deps as unknown as { queue: string[] }).queue.push('hello');
    const loop = runCallLoop({
      ...h.deps,
      bargeIn: true,
      bargeProbe: () => {
        asked += 1;
        return { stop: () => {}, done: Promise.resolve(''), available: true };
      },
    });
    await settle(20);
    expect(asked).toBe(1);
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

describe('the settle before the mic opens', () => {
  it('waits 400 ms after a normal reply, not only after a tap', async () => {
    const sleeps: number[] = [];
    const h = harness({
      sleep: async (ms: number) => {
        sleeps.push(ms);
      },
    });
    (h.deps as unknown as { queue: string[] }).queue.push('hello', 'second');
    const loop = runCallLoop(h.deps);
    await settle();
    // One reply was spoken, so exactly one 400 ms settle belongs before the next turn.
    expect(sleeps).toContain(400);
    expect(h.log.filter((l) => l === 'speak:reply to hello').length).toBe(1);
    loop.stop();
  });

  it('does not stack a second settle on top of a stop', async () => {
    const sleeps: number[] = [];
    const h = harness({
      sleep: async (ms: number) => {
        sleeps.push(ms);
      },
    });
    (h.deps as unknown as { queue: string[] }).queue.push('hello');
    const loop = runCallLoop(h.deps);
    await settle();
    // However many turns ran, no single turn may sleep 400 twice in a row.
    let doubled = false;
    for (let i = 1; i < sleeps.length; i += 1) if (sleeps[i] === 400 && sleeps[i - 1] === 400) doubled = true;
    expect(doubled).toBe(false);
    loop.stop();
  });
});

describe('barge-in default', () => {
  it('is off unless a caller asks for it, so no probe ever starts', async () => {
    const probes: string[] = [];
    const h = harness({
      bargeProbe: () => {
        probes.push('started');
        return { stop: async () => {}, available: true } as never;
      },
    });
    (h.deps as unknown as { queue: string[] }).queue.push('hello');
    const loop = runCallLoop(h.deps);
    await settle();
    expect(probes).toEqual([]);
    loop.stop();
  });
});
