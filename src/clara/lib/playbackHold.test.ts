import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { waitFor } from '@testing-library/react';

/**
 * Same fake Android plugin as recognizerGate.test.tsx: ONE recogniser, and a second start()
 * while one is open destroys the first. It lets a test prove that hands-free is parked while
 * a playback holds the mic and resumes, with a single start and no collision, once it lets go.
 */
const plugin = vi.hoisted(() => {
  const state = {
    open: 0,
    maxOpen: 0,
    starts: 0,
    collisions: 0,
    pending: [] as Array<(r: { matches: string[] }) => void>,
    reset() {
      state.open = 0;
      state.maxOpen = 0;
      state.starts = 0;
      state.collisions = 0;
      state.pending = [];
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
        plugin.collisions += 1;
        plugin.pending.shift();
        plugin.open -= 1;
      }
      plugin.open += 1;
      plugin.maxOpen = Math.max(plugin.maxOpen, plugin.open);
      return new Promise<{ matches: string[] }>((resolve) => {
        plugin.pending.push((r) => {
          plugin.open = Math.max(0, plugin.open - 1);
          resolve(r);
        });
      });
    }),
    stop: vi.fn(async () => {
      plugin.pending.shift()?.({ matches: [] });
    }),
  },
}));

import { startHandsFree, stopHandsFree } from './handsFree';
import { PlaybackHold } from './playbackHold';

const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeEach(async () => {
  plugin.reset();
  await startHandsFree('Sofey', { onCommand: vi.fn(), onState: vi.fn() });
  await waitFor(() => expect(plugin.open).toBe(1));
});

afterEach(async () => {
  await stopHandsFree();
  await waitFor(() => expect(plugin.open).toBe(0));
});

describe('playback hold', () => {
  it('stopping cloud speech mid-playback ends the wait, frees the mic and hands-free resumes once', async () => {
    const hold = new PlaybackHold();
    hold.start();
    // The hold parks hands-free before any audio starts.
    await waitFor(() => expect(plugin.open).toBe(0));
    const parkedStarts = plugin.starts;

    // A paused <audio> element: neither 'ended' nor 'error' ever fires, which is exactly the
    // case that used to hang playSpeech() forever and leak the hold.
    let settled = false;
    const waiting = hold.wait(new Promise<void>(() => undefined)).then(() => {
      settled = true;
    });
    await tick(700);
    expect(settled).toBe(false); // the step really is stuck
    expect(plugin.starts).toBe(parkedStarts); // and hands-free stays parked meanwhile

    // The user stops her (or the next message replaces this one).
    hold.stop();
    await waiting;
    expect(settled).toBe(true); // the wait ended even though no media event ever fired
    hold.stop(); // the later finally calls it again; it must not release a second hold

    // Hands-free takes the mic back on its own: one start, no collision.
    await waitFor(() => expect(plugin.starts).toBeGreaterThan(parkedStarts), { timeout: 3000 });
    expect(plugin.collisions).toBe(0);
    expect(plugin.maxOpen).toBe(1);
  });

  it('a second message replacing the first leaks no hold', async () => {
    const first = new PlaybackHold();
    first.start();
    await waitFor(() => expect(plugin.open).toBe(0));
    const parkedStarts = plugin.starts;
    let firstEnded = false;
    const firstWait = first.wait(new Promise<void>(() => undefined)).then(() => {
      firstEnded = true;
    });
    await tick(300);
    expect(firstEnded).toBe(false);

    // What playSpeech() does when the next message arrives: take a new hold, then stop the
    // previous one. The old playback ends, the new hold keeps hands-free parked.
    const second = new PlaybackHold();
    second.start();
    first.stop();
    await firstWait;
    expect(firstEnded).toBe(true);

    await tick(700);
    expect(plugin.starts).toBe(parkedStarts); // still parked by the second hold

    const beforeRelease = plugin.starts;
    second.stop();
    await waitFor(() => expect(plugin.starts).toBeGreaterThan(beforeRelease), { timeout: 3000 });
    expect(plugin.collisions).toBe(0);
    expect(plugin.maxOpen).toBe(1);
  });

  it('a failing step still rejects, so the fallback to the phone voice keeps working', async () => {
    const hold = new PlaybackHold();
    hold.start();
    await expect(hold.wait(Promise.reject(new Error('Playback error')))).rejects.toThrow('Playback error');
    hold.stop();
  });

  it('a stop before the step starts means the step never starts', async () => {
    const hold = new PlaybackHold();
    hold.start();
    hold.stop();
    expect(hold.isStopped).toBe(true);
    await expect(hold.wait(new Promise<void>(() => undefined))).resolves.toBeUndefined();
    await waitFor(() => expect(plugin.open).toBe(1)); // hands-free is back
  });
});
