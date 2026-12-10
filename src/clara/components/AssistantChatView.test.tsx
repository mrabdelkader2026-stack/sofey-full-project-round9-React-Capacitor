import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Only the chat-mic path is under test here: the one Android recogniser, the hold it takes,
 * and the two ways it used to go wrong (a second tap starting a second recogniser, and a
 * start() that never settles holding the gate forever). Everything else is stubbed.
 */
const plugin = vi.hoisted(() => {
  const state = {
    open: 0,
    starts: 0,
    collisions: 0,
    pending: [] as Array<(r: { matches: string[] }) => void>,
    reset() {
      state.open = 0; state.starts = 0; state.collisions = 0; state.pending = [];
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
      return new Promise<{ matches: string[] }>((resolve) => {
        plugin.pending.push((r) => { plugin.open = Math.max(0, plugin.open - 1); resolve(r); });
      });
    }),
    stop: vi.fn(async () => { plugin.pending.shift()?.({ matches: [] }); }),
  },
}));
vi.mock('../lib/backend', () => ({ authFetch: vi.fn(async () => ({ ok: true, json: async () => ({}) })) }));
vi.mock('../lib/audioOut', () => ({ toMediaSpeaker: async () => undefined }));
vi.mock('../lib/looks', async (importOriginal) => ({ ...(await importOriginal<typeof import('../lib/looks')>()), setSpeaking: vi.fn() }));

import { AssistantChatView } from './AssistantChatView';
import { startHandsFree, stopHandsFree } from '../lib/handsFree';

const tick = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

function props(over: Record<string, unknown> = {}) {
  return {
    profile: { name: 'Sofey', voiceName: 'Kore', warmth: 3, humor: 2 } as never,
    avatarSrc: null as string | null,
    mode: 'girlfriend' as never,
    onModeChange: vi.fn(),
    messages: [] as never[],
    sentiment: null as never,
    sending: false,
    chatError: null as string | null,
    approval: null as never,
    canRetry: false,
    onRetry: vi.fn(),
    onDismissError: vi.fn(),
    onSendMessage: vi.fn(async () => undefined),
    onPlaySpeech: vi.fn(),
    playingMessageId: null as string | null,
    onStopSpeech: vi.fn(),
    activeActivity: null as never,
    activityLoading: false,
    onLaunchActivity: vi.fn(),
    onCloseActivity: vi.fn(),
    onStartCall: vi.fn(),
    onOpenMultiVoice: vi.fn(),
    focusTasks: [] as never[],
    onToggleFocusTask: vi.fn(),
    onOpenTasks: vi.fn(),
    memoryHighlight: null as never,
    onOpenMemory: vi.fn(),
    engine: 'none' as never,
    onOpenEngine: vi.fn(),
    online: false,
    darkMode: false,
    onToggleDark: vi.fn(),
    ...over,
  };
}

const micButton = () => document.querySelector('[aria-label="Start voice command"]') as HTMLElement;

beforeEach(() => {
  plugin.reset();
  // jsdom has no scrollTo on elements; the transcript scrolls on every message.
  Element.prototype.scrollTo = () => undefined;
});
afterEach(async () => { await stopHandsFree(); });

describe('AssistantChatView chat mic', () => {
  it('two taps in the same tick start exactly one recogniser', async () => {
    render(<AssistantChatView {...props()} />);
    const mic = micButton();
    expect(mic).toBeTruthy();
    // Both taps land before React can disable the button on `transcribing`.
    await act(async () => {
      fireEvent.click(mic);
      fireEvent.click(mic);
    });
    await tick(50);
    expect(plugin.starts).toBe(1);
    expect(plugin.collisions).toBe(0);
  });

  it('a start that never settles releases the hold, so hands-free is not parked forever', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await startHandsFree('Sofey', { onCommand: vi.fn(), onState: vi.fn() });
      await waitFor(() => expect(plugin.open).toBe(1)); // hands-free listening
      const startsBefore = plugin.starts;
      render(<AssistantChatView {...props()} />);
      await act(async () => { fireEvent.click(micButton()); });
      await vi.advanceTimersByTimeAsync(50);
      expect(plugin.starts).toBe(startsBefore + 1); // the chat mic's own start
      // The plugin never answers. Without the ceiling the hold leaks and hands-free stays
      // parked; with it, the hold is released and hands-free issues a new start.
      await vi.advanceTimersByTimeAsync(60000 + 300);
      await waitFor(() => expect(plugin.starts).toBeGreaterThanOrEqual(startsBefore + 2), { timeout: 3000 });
    } finally {
      vi.useRealTimers();
    }
  });
});
