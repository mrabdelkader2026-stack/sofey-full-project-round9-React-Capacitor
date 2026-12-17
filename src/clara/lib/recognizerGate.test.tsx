import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A fake of the Android plugin that behaves like the real one: ONE recogniser, and a
 * second start() while one is open destroys the first (whose promise then never settles).
 */
const plugin = vi.hoisted(() => {
  const state = {
    open: 0,
    maxOpen: 0,
    starts: 0,
    collisions: 0,
    stopSettles: true,
    pending: [] as Array<(r: { matches: string[] }) => void>,
    reset() {
      state.open = 0; state.maxOpen = 0; state.starts = 0; state.collisions = 0; state.stopSettles = true; state.pending = [];
    },
  };
  return state;
});

vi.mock('@capacitor/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@capacitor/core')>();
  return { ...actual, Capacitor: { ...actual.Capacitor, isNativePlatform: () => true } };
});
vi.mock('@capacitor-community/speech-recognition', () => ({
  SpeechRecognition: {
    checkPermissions: async () => ({ speechRecognition: 'granted' }),
    requestPermissions: async () => ({ speechRecognition: 'granted' }),
    start: vi.fn(() => {
      plugin.starts += 1;
      if (plugin.open > 0) {
        plugin.collisions += 1; // the older session is destroyed; its promise is lost
        plugin.pending.shift();
        plugin.open -= 1;
      }
      plugin.open += 1;
      plugin.maxOpen = Math.max(plugin.maxOpen, plugin.open);
      return new Promise<{ matches: string[] }>((resolve) => {
        plugin.pending.push((r) => { plugin.open = Math.max(0, plugin.open - 1); resolve(r); });
      });
    }),
    stop: vi.fn(async () => { if (plugin.stopSettles) plugin.pending.shift()?.({ matches: [] }); }),
  },
}));
vi.mock('./deviceSpeech', () => ({ speakOnDevice: vi.fn(async () => undefined), stopDeviceSpeech: vi.fn(async () => undefined) }));
vi.mock('./looks', async (importOriginal) => ({ ...(await importOriginal<typeof import('./looks')>()), setSpeaking: vi.fn() }));

import { OfflineVoiceCall } from '../components/OfflineVoiceCall';
import { startHandsFree, stopHandsFree, holdHandsFree, withRecognizer, handsFreeIdle } from './handsFree';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';

const startMock = vi.mocked(SpeechRecognition.start);
const tick = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

function callProps(over: Record<string, unknown> = {}) {
  return {
    open: true, name: 'Sofey', avatarSrc: null as string | null, greeting: '',
    onAsk: vi.fn(async () => 'ok' as string | undefined), onHangUp: vi.fn(), ...over,
  };
}

beforeEach(() => { plugin.reset(); startMock.mockClear(); });
afterEach(async () => { await stopHandsFree(); });

describe('shared recogniser gate (fake Android plugin)', () => {
  it('hands-free is parked while a call is open, only one start is ever in flight, and it resumes after hang-up', async () => {
    await startHandsFree('Sofey', { onCommand: vi.fn(), onState: vi.fn() });
    await waitFor(() => expect(plugin.open).toBe(1)); // hands-free is listening

    const props = callProps();
    const view = render(<OfflineVoiceCall {...props} />);
    // The call takes the hold, hands-free is stopped and parks, then the call listens.
    await waitFor(() => expect(plugin.collisions).toBe(0));
    await waitFor(() => expect(plugin.open).toBe(1));
    const startsWhenCallListening = plugin.starts;
    expect(plugin.maxOpen).toBe(1);

    // Hands-free stays parked for the whole call: no new starts from it.
    await tick(1200);
    expect(plugin.starts).toBe(startsWhenCallListening);
    expect(plugin.collisions).toBe(0);

    // Hang up (close): the hold is released and hands-free resumes on its own.
    view.rerender(<OfflineVoiceCall {...props} open={false} />);
    await waitFor(() => expect(plugin.starts).toBeGreaterThan(startsWhenCallListening), { timeout: 3000 });
    expect(plugin.collisions).toBe(0);
    expect(plugin.maxOpen).toBe(1);
  });

  it('control: without a hold the two recognisers collide (what the gate prevents)', async () => {
    await startHandsFree('Sofey', { onCommand: vi.fn(), onState: vi.fn() });
    await waitFor(() => expect(plugin.open).toBe(1));
    // A second start with no hold: the plugin destroys the first session. (Do not await:
    // the fake keeps both starts pending, exactly like a destroyed native session.)
    void SpeechRecognition.start({ language: 'en-US', maxResults: 1, partialResults: false, popup: false });
    expect(plugin.collisions).toBe(1);
  });

  it('chat mic path: withRecognizer parks hands-free during start and resumes after', async () => {
    await startHandsFree('Sofey', { onCommand: vi.fn(), onState: vi.fn() });
    await waitFor(() => expect(plugin.open).toBe(1));
    let micStart: Promise<{ matches: string[] }> | undefined;
    const done = withRecognizer('chat-mic', () => {
      micStart = SpeechRecognition.start({ language: 'en-US', maxResults: 1, partialResults: false, popup: false }) as Promise<{ matches: string[] }>;
      return micStart;
    });
    await waitFor(() => expect(plugin.open).toBe(1));
    expect(plugin.collisions).toBe(0);
    await tick(900);
    expect(plugin.collisions).toBe(0);
    await act(async () => { plugin.pending.shift()?.({ matches: ['hello'] }); });
    expect((await done).matches).toEqual(['hello']);
    const before = plugin.starts;
    await waitFor(() => expect(plugin.starts).toBeGreaterThan(before), { timeout: 3000 });
    expect(plugin.collisions).toBe(0);
  });

  it('holds are reference counted: playback plus call, one release does not resume hands-free', async () => {
    await startHandsFree('Sofey', { onCommand: vi.fn(), onState: vi.fn() });
    await waitFor(() => expect(plugin.open).toBe(1));
    const releasePlayback = holdHandsFree('playback');
    const releaseCall = holdHandsFree('call');
    await tick(600);
    const parkedStarts = plugin.starts;
    releasePlayback();
    releasePlayback(); // releasing twice must not drop the call's hold
    await tick(1000);
    expect(plugin.starts).toBe(parkedStarts);
    releaseCall();
    await waitFor(() => expect(plugin.starts).toBeGreaterThan(parkedStarts), { timeout: 3000 });
  });

  it('handsFreeIdle waits for a start in flight but never longer than its cap', async () => {
    plugin.stopSettles = false; // a start() the plugin destroyed: stop() never settles it
    await startHandsFree('Sofey', { onCommand: vi.fn(), onState: vi.fn() });
    await waitFor(() => expect(plugin.open).toBe(1));
    const release = holdHandsFree('call');
    const t0 = Date.now();
    await handsFreeIdle(300);
    const waited = Date.now() - t0;
    expect(waited).toBeGreaterThanOrEqual(250); // it really waited for the start
    expect(waited).toBeLessThan(900); // ...but the cap released it
    release();
    // Tear down and let the abandoned start settle, so no module state leaks into the next test.
    plugin.stopSettles = true;
    await act(async () => { await stopHandsFree(); });
    await waitFor(() => expect(plugin.open).toBe(0));
  });

  it('withRecognizer releases the hold when its start never settles (chat-mic ceiling)', async () => {
    await startHandsFree('Sofey', { onCommand: vi.fn(), onState: vi.fn() });
    await waitFor(() => expect(plugin.open).toBe(1));
    const startsBefore = plugin.starts;
    // The plugin never answers. Without the ceiling the hold would leak and hands-free
    // would stay parked until the app restarts.
    await expect(withRecognizer('chat-mic', () => new Promise<{ matches: string[] }>(() => undefined), 120)).rejects.toThrow('timeout');
    await waitFor(() => expect(plugin.starts).toBeGreaterThan(startsBefore), { timeout: 3000 });
  });

  it('a hold taken synchronously stops hands-free before any await (the playback pattern)', async () => {
    await startHandsFree('Sofey', { onCommand: vi.fn(), onState: vi.fn() });
    await waitFor(() => expect(plugin.open).toBe(1));
    const release = holdHandsFree('playback'); // no await between this and the stop being sent
    await waitFor(() => expect(plugin.open).toBe(0));
    const startsWhileHeld = plugin.starts;
    await tick(800);
    expect(plugin.starts).toBe(startsWhileHeld);
    release();
    await waitFor(() => expect(plugin.starts).toBeGreaterThan(startsWhileHeld), { timeout: 3000 });
  });

  it('a hung recogniser start cannot freeze the call: after the ceiling it says so plainly', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      render(<OfflineVoiceCall {...callProps()} />);
      await vi.advanceTimersByTimeAsync(50);
      await waitFor(() => expect(plugin.starts).toBe(1));
      // The plugin never answers. After the ceiling plus the grace the call must not
      // pretend it was a quiet room: it says the recogniser never answered, and offers
      // Try again. Silence here is how a dead microphone looked alive for a whole call.
      await vi.advanceTimersByTimeAsync(12000 + 1500 + 200);
      // Generous on purpose: this one runs on fake timers in CI, where a tight
      // default timeout turns a slow machine into a red build.
      await waitFor(() => expect(screen.getByText(/never answered this turn/i)).toBeTruthy(), { timeout: 5000 });
    } finally {
      vi.useRealTimers();
    }
  });
});
