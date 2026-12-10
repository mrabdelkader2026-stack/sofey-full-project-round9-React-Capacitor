import React from 'react';
import { act, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Focused on the recogniser gate only: the Gemini audio/WebSocket layer is stubbed out,
 * so nothing here tests Gemini behaviour. What is tested is that opening this modal parks
 * hands-free (one Android recogniser, one owner) and closing it hands the mic back.
 */
const plugin = vi.hoisted(() => {
  const state = {
    open: 0,
    maxOpen: 0,
    starts: 0,
    collisions: 0,
    stopDelayMs: 0,
    stopResolvedAt: 0,
    pending: [] as Array<(r: { matches: string[] }) => void>,
    reset() {
      state.open = 0; state.maxOpen = 0; state.starts = 0; state.collisions = 0;
      state.stopDelayMs = 0; state.stopResolvedAt = 0; state.pending = [];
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
        plugin.pending.push((r) => { plugin.open = Math.max(0, plugin.open - 1); resolve(r); });
      });
    }),
    stop: vi.fn(async () => {
      if (plugin.stopDelayMs) await new Promise((r) => setTimeout(r, plugin.stopDelayMs));
      plugin.stopResolvedAt = Date.now();
      plugin.pending.shift()?.({ matches: [] });
    }),
  },
}));
vi.mock('../lib/looks', async (importOriginal) => ({ ...(await importOriginal<typeof import('../lib/looks')>()), setSpeaking: vi.fn() }));
vi.mock('../lib/audioOut', () => ({
  boostChain: () => ({ connect: () => undefined, gain: { value: 1 } }),
  toCallSpeaker: async () => undefined,
  toMediaSpeaker: async () => undefined,
}));
vi.mock('../lib/directApi', () => ({ directAi: vi.fn(async () => '') }));
vi.mock('../lib/offlineCompanion', () => ({ parseReminder: () => null }));
// The socket never opens, so the audio path (script processor, buffers) never runs.
vi.mock('../lib/backend', () => ({
  openLiveSocket: vi.fn(async () => ({
    readyState: 0, onopen: null, onmessage: null, onerror: null, onclose: null,
    send: () => undefined, close: () => undefined,
  })),
}));

import { LivePhoneCallModal } from './LivePhoneCallModal';
import { startHandsFree, stopHandsFree } from '../lib/handsFree';

const tick = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
// When the modal actually opened the microphone.
const mic = vi.hoisted(() => ({ openedAt: 0 }));

class FakeAudioContext {
  sampleRate = 24000;
  state = 'running';
  currentTime = 0;
  destination = { connect: () => undefined };
  resume = async () => undefined;
  close = async () => undefined;
  createMediaStreamSource() { return { connect: () => undefined }; }
  createScriptProcessor() { return { connect: () => undefined, disconnect: () => undefined, onaudioprocess: null }; }
  createGain() { return { connect: () => undefined, gain: { value: 1 } }; }
  createBuffer() { return { copyToChannel: () => undefined, duration: 0.1 }; }
  createBufferSource() { return { connect: () => undefined, start: () => undefined, stop: () => undefined, buffer: null }; }
}

function props(over: Record<string, unknown> = {}) {
  return {
    open: true,
    profile: { name: 'Sofey', voiceName: 'Kore', voiceStyle: 'warm', warmth: 3, humor: 2 } as never,
    avatarSrc: null as string | null,
    mode: 'girlfriend' as never,
    devices: [] as never[],
    tasks: [] as never[],
    preferences: [] as never[],
    onUpdateProfile: vi.fn(),
    onExecuteAction: vi.fn(() => null),
    onHangUp: vi.fn(),
    ...over,
  };
}

beforeEach(() => {
  plugin.reset();
  mic.openedAt = 0;
  vi.stubGlobal('AudioContext', FakeAudioContext);
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: async () => {
        mic.openedAt = Date.now();
        return { getTracks: () => [{ stop: () => undefined }] };
      },
    },
  });
});
afterEach(async () => {
  await stopHandsFree();
  vi.unstubAllGlobals();
});

describe('LivePhoneCallModal holds the shared recogniser', () => {
  it('parks hands-free while the Gemini call is open and hands the mic back on close', async () => {
    await startHandsFree('Sofey', { onCommand: vi.fn(), onState: vi.fn() });
    await waitFor(() => expect(plugin.open).toBe(1)); // hands-free is listening
    const startsBefore = plugin.starts;

    const p = props();
    const view = render(<LivePhoneCallModal {...p} />);

    // The hold stops hands-free's session and it stays parked: no new start, no collision.
    await waitFor(() => expect(plugin.open).toBe(0));
    await tick(1200);
    expect(plugin.starts).toBe(startsBefore);
    expect(plugin.collisions).toBe(0);
    expect(plugin.maxOpen).toBe(1);

    // Hang up: the hold is released and hands-free comes back on its own.
    view.rerender(<LivePhoneCallModal {...p} open={false} />);
    await waitFor(() => expect(plugin.starts).toBeGreaterThan(startsBefore), { timeout: 3000 });
    expect(plugin.collisions).toBe(0);
    expect(plugin.maxOpen).toBe(1);
  });

  it('opens the mic only after hands-free has actually stopped', async () => {
    await startHandsFree('Sofey', { onCommand: vi.fn(), onState: vi.fn() });
    await waitFor(() => expect(plugin.open).toBe(1));
    plugin.stopDelayMs = 300; // a recogniser that takes its time to let go
    render(<LivePhoneCallModal {...props()} />);
    await waitFor(() => expect(mic.openedAt).toBeGreaterThan(0), { timeout: 3000 });
    expect(plugin.stopResolvedAt).toBeGreaterThan(0);
    expect(mic.openedAt).toBeGreaterThanOrEqual(plugin.stopResolvedAt);
  });

  it('closing the modal releases the hold even if hands-free was not running when it opened', async () => {
    const p = props();
    const view = render(<LivePhoneCallModal {...p} />);
    await tick(50);
    view.rerender(<LivePhoneCallModal {...p} open={false} />);
    await tick(50);
    // Hands-free starts cleanly afterwards: the hold did not leak.
    await startHandsFree('Sofey', { onCommand: vi.fn(), onState: vi.fn() });
    await waitFor(() => expect(plugin.open).toBe(1));
    await tick(700);
    expect(plugin.collisions).toBe(0);
    expect(plugin.starts).toBe(1);
  });
});
