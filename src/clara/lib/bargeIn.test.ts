import { beforeEach, describe, expect, it, vi } from 'vitest';

const platform = vi.hoisted(() => ({
  native: false,
  handles: [] as Array<{ remove: ReturnType<typeof vi.fn> }>,
  start: vi.fn(async () => ({ matches: [] as string[] })),
  stop: vi.fn(async () => undefined),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => platform.native },
}));
vi.mock('@capacitor-community/speech-recognition', () => ({
  SpeechRecognition: {
    addListener: vi.fn(async () => {
      const handle = { remove: vi.fn(async () => undefined) };
      platform.handles.push(handle);
      return handle;
    }),
    start: platform.start,
    stop: platform.stop,
  },
}));
import { DUCK_VOLUME, isDucked, resetAudioFocus, speechVolume } from './audioFocus';
import { isLikelyEcho, startBargeProbe, type BargeDeps, type BargeHandlers, type BargeSession } from './bargeIn';

beforeEach(() => {
  resetAudioFocus();
});

/** A fake platform: the test decides when a partial, a final or a failure arrives. */
function fakePlatform(opts: { throwOnOpen?: boolean } = {}) {
  let handlers: BargeHandlers | null = null;
  const stop = vi.fn();
  const deps: BargeDeps = {
    open: (h) => {
      if (opts.throwOnOpen) throw new Error('recogniser busy');
      handlers = h;
      const session: BargeSession = { stop };
      return session;
    },
  };
  return {
    deps,
    stop,
    partial: (t: string) => handlers?.onPartial(t),
    final: (t: string) => handlers?.onFinal(t),
    fail: (e: unknown) => handlers?.onFail(e),
    opened: () => handlers !== null,
  };
}

describe('barge-in probe', () => {
  it('stops her on the FIRST partial word, without waiting for a final transcript', () => {
    const p = fakePlatform();
    const heard: string[] = [];
    const probe = startBargeProbe({ lang: 'en-US', deps: p.deps, onSpeech: (t) => heard.push(t) });
    expect(probe.available).toBe(true);
    p.partial('wait');
    expect(heard).toEqual(['wait']);
    probe.stop();
  });

  it('ducks her voice for exactly as long as the probe is open', () => {
    const p = fakePlatform();
    expect(speechVolume()).toBe(1);
    const probe = startBargeProbe({ lang: 'en-US', deps: p.deps, onSpeech: () => {} });
    expect(isDucked()).toBe(true);
    expect(speechVolume()).toBe(DUCK_VOLUME);
    probe.stop();
    expect(isDucked()).toBe(false);
    expect(speechVolume()).toBe(1);
  });

  it('is safe to stop twice, and stops the platform session once', () => {
    const p = fakePlatform();
    const probe = startBargeProbe({ lang: 'en-US', deps: p.deps, onSpeech: () => {} });
    probe.stop();
    probe.stop();
    probe.stop();
    expect(p.stop).toHaveBeenCalledTimes(1);
    expect(isDucked()).toBe(false);
  });

  it('resolves with the best transcript it heard, and prefers the final', async () => {
    const p = fakePlatform();
    const probe = startBargeProbe({ lang: 'en-US', deps: p.deps, onSpeech: () => {} });
    p.partial('stop');
    p.final('stop that please');
    await expect(probe.done).resolves.toBe('stop that please');
  });

  it('reports unavailable instead of throwing when the platform refuses to open', async () => {
    const p = fakePlatform({ throwOnOpen: true });
    const reasons: Array<string | undefined> = [];
    const probe = startBargeProbe({
      lang: 'ar-EG',
      deps: p.deps,
      onSpeech: () => {},
      onUnavailable: (r) => reasons.push(r),
    });
    expect(probe.available).toBe(false);
    await expect(probe.done).resolves.toBe('');
    expect(reasons[0]).toMatch(/busy/);
    expect(isDucked()).toBe(false); // the duck must not leak on failure
    expect(() => probe.stop()).not.toThrow();
  });

  it('reports unavailable when the recogniser dies mid-way, and releases the duck', () => {
    const p = fakePlatform();
    const reasons: Array<string | undefined> = [];
    startBargeProbe({ lang: 'en-US', deps: p.deps, onSpeech: () => {}, onUnavailable: (r) => reasons.push(r) });
    expect(isDucked()).toBe(true);
    p.fail(new Error('recogniser stopped'));
    expect(reasons.length).toBe(1);
    expect(isDucked()).toBe(false);
  });

  it('is inert, not broken, on a platform with no second recogniser', async () => {
    const probe = startBargeProbe({ lang: 'en-US', deps: null, onSpeech: () => {} });
    expect(probe.available).toBe(false);
    await expect(probe.done).resolves.toBe('');
    probe.stop();
    expect(isDucked()).toBe(false);
  });
});

describe('echo guard', () => {
  it('treats her own words coming back through the speaker as echo', () => {
    expect(isLikelyEcho('good evening i missed you', 'Good evening, I missed you. How are you?')).toBe(true);
    expect(isLikelyEcho('evening', 'Good evening, I missed you.')).toBe(true);
  });

  it('treats a new phrase as the user talking', () => {
    expect(isLikelyEcho('wait stop a second', 'Good evening, I missed you.')).toBe(false);
    expect(isLikelyEcho('what is the weather', 'Good evening, I missed you.')).toBe(false);
  });

  it('never blocks a barge-in on an empty or unknown line', () => {
    expect(isLikelyEcho('', 'anything')).toBe(false);
    expect(isLikelyEcho('hello', '')).toBe(false);
    expect(isLikelyEcho('hi', 'hi there')).toBe(false); // too short to judge: let the user through
  });
});


describe('native listener cleanup', () => {
  it('actually removes both plugin listener handles on stop (no leak per turn)', async () => {
    platform.native = true;
    platform.handles.length = 0;
    try {
      const probe = startBargeProbe({ lang: 'ar-EG', onSpeech: () => {} });
      expect(platform.handles).toHaveLength(2);
      probe.stop();
      // remove() is called on the resolved handles, asynchronously.
      await Promise.resolve();
      await Promise.resolve();
      for (const h of platform.handles) expect(h.remove).toHaveBeenCalledTimes(1);
      expect(platform.stop).toHaveBeenCalled();
    } finally {
      platform.native = false;
    }
  });
});
