import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/listenOnce', () => ({ listenOnce: vi.fn(), stopListening: vi.fn(async () => undefined) }));
vi.mock('../lib/deviceSpeech', () => ({ speakOnDevice: vi.fn(), stopDeviceSpeech: vi.fn(async () => undefined) }));
vi.mock('../lib/looks', async (importOriginal) => ({ ...(await importOriginal<typeof import('../lib/looks')>()), setSpeaking: vi.fn() }));
vi.mock('../lib/bargeIn', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/bargeIn')>()),
  startBargeProbe: vi.fn(() => ({ available: false, stop: () => {}, done: Promise.resolve('') })),
}));

import { OfflineVoiceCall } from './OfflineVoiceCall';
import type { LiveTranscriptEntry } from '../types';
import { listenOnce, stopListening } from '../lib/listenOnce';
import { speakOnDevice, stopDeviceSpeech } from '../lib/deviceSpeech';
import { startBargeProbe } from '../lib/bargeIn';
import { readCallSession, saveCallSession } from '../lib/callSession';

const listenMock = vi.mocked(listenOnce);
const speakMock = vi.mocked(speakOnDevice);

/** Recogniser that stays open until the test feeds it a sentence. */
function recogniser() {
  const pending: Array<(t: string) => void> = [];
  listenMock.mockImplementation(() => new Promise<string>((resolve) => { pending.push(resolve); }));
  return {
    say: async (t: string) => { await act(async () => { pending.shift()?.(t); }); },
    waiting: () => pending.length,
  };
}

/** TTS that finishes only when the test says so, like real playback. */
function audio() {
  const done: Array<() => void> = [];
  speakMock.mockImplementation(() => new Promise<void>((resolve) => { done.push(resolve); }));
  return { finish: async () => { await act(async () => { done.shift()?.(); }); }, playing: () => done.length };
}

const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

function mount(over: Partial<React.ComponentProps<typeof OfflineVoiceCall>> = {}) {
  const props = {
    open: true,
    name: 'Sofey',
    avatarSrc: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' as string | null,
    greeting: 'Good evening, I missed you.',
    onAsk: vi.fn(async (t: string) => `answer to ${t}` as string | undefined),
    onHangUp: vi.fn<(t: LiveTranscriptEntry[]) => void>(),
    ...over,
  };
  const view = render(<OfflineVoiceCall {...props} />);
  return { props, view };
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  // Default: this test platform has no second recogniser (tap-to-interrupt only).
  vi.mocked(startBargeProbe).mockImplementation(() => ({ available: false, stop: () => {}, done: Promise.resolve('') }));
});

describe('OfflineVoiceCall (round-1 loop, real interface)', () => {
  it('renders nothing while closed', () => {
    recogniser(); audio();
    const { view } = mount({ open: false });
    expect(view.container.firstChild).toBeNull();
  });

  it('shows the avatar and the real buttons when open', async () => {
    recogniser(); audio();
    mount();
    await flush();
    expect(screen.getByRole('dialog', { name: /Voice call with Sofey/ })).toBeTruthy();
    expect(document.querySelector('img')).toBeTruthy();
    for (const label of ['Hang up', 'Mute microphone', 'Interrupt her', 'Call settings']) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
  });

  it('passes the full BCP-47 language to both listenOnce and speakOnDevice', async () => {
    window.localStorage.setItem('clara_call_language', 'ar-EG');
    const rec = recogniser(); const tts = audio();
    const { props } = mount();
    await flush();
    expect(speakMock).toHaveBeenCalledWith('Good evening, I missed you.', { language: 'ar-EG' });
    await tts.finish();
    await waitFor(() => expect(listenMock).toHaveBeenCalledWith('ar-EG'));
    await rec.say('hello there');
    await waitFor(() => expect(props.onAsk).toHaveBeenCalledWith('hello there', expect.any(Function), expect.any(AbortSignal)));
    await waitFor(() => expect(speakMock).toHaveBeenCalledWith('answer to hello there', { language: 'ar-EG' }));
  });

  it('listens again after a reply and hands the transcript to onHangUp', async () => {
    const rec = recogniser(); const tts = audio();
    const { props } = mount();
    await flush(); await tts.finish();
    await waitFor(() => expect(rec.waiting()).toBe(1));
    await rec.say('what time is it');
    await waitFor(() => expect(tts.playing()).toBe(1));
    await tts.finish();
    await waitFor(() => expect(rec.waiting()).toBe(1));
    fireEvent.click(screen.getByLabelText('Hang up'));
    expect(props.onHangUp).toHaveBeenCalledTimes(1);
    const transcript = (props.onHangUp as ReturnType<typeof vi.fn>).mock.calls[0]![0] as Array<{ role: string; text: string }>;
    expect(transcript.map((t) => [t.role, t.text])).toEqual([
      ['assistant', 'Good evening, I missed you.'],
      ['user', 'what time is it'],
      ['assistant', 'answer to what time is it'],
    ]);
  });

  // Silence retries now sleep with backoff (600/1200/2400 ms, capped 4 s)
  // instead of re-opening the recogniser instantly, so this test runs in
  // real time and needs a longer budget.
  it('nudges on the third silent turn (counted once, by the loop) and again on the sixth', async () => {
    const rec = recogniser(); const tts = audio();
    mount({ greeting: '' });
    await flush();
    const NUDGE = "I'm still here whenever you want to talk.";
    const silentTurn = async () => {
      await waitFor(() => expect(rec.waiting()).toBe(1), { timeout: 8000 });
      await rec.say('');
      await flush();
    };
    await silentTurn();
    await silentTurn();
    await silentTurn();
    await waitFor(() => expect(speakMock).toHaveBeenCalledWith(NUDGE, { language: 'en-US' }), { timeout: 8000 });
    expect(speakMock.mock.calls.filter((c) => c[0] === NUDGE)).toHaveLength(1);
    await tts.finish();
    await flush();
    // Two more silent turns: no second nudge yet.
    await silentTurn();
    await silentTurn();
    expect(speakMock.mock.calls.filter((c) => c[0] === NUDGE)).toHaveLength(1);
    // The sixth silent turn nudges again.
    await silentTurn();
    await waitFor(() => expect(speakMock.mock.calls.filter((c) => c[0] === NUDGE)).toHaveLength(2), { timeout: 8000 });
  }, 40000);

  it('interrupt stops her audio and goes back to listening', async () => {
    const rec = recogniser(); const tts = audio();
    mount();
    await flush(); await tts.finish();
    await waitFor(() => expect(rec.waiting()).toBe(1));
    await rec.say('tell me a story');
    await waitFor(() => expect(tts.playing()).toBe(1));
    const btn = screen.getByLabelText('Interrupt her') as HTMLButtonElement;
    await waitFor(() => expect(btn.disabled).toBe(false));
    vi.mocked(stopDeviceSpeech).mockClear();
    await act(async () => { fireEvent.click(btn); });
    expect(stopDeviceSpeech).toHaveBeenCalled();
    await act(async () => { await tts.finish(); });
    await waitFor(() => expect(rec.waiting()).toBe(1));
    expect(screen.getByRole('status').textContent).toMatch(/Listening/);
  });

  it('mute keeps the microphone off until unmuted', async () => {
    const rec = recogniser(); const tts = audio();
    mount();
    await flush(); await tts.finish();
    await waitFor(() => expect(rec.waiting()).toBe(1));
    await act(async () => { fireEvent.click(screen.getByLabelText('Mute microphone')); });
    expect(stopListening).toHaveBeenCalled();
    await rec.say('');
    await act(async () => { await new Promise((r) => setTimeout(r, 600)); });
    expect(rec.waiting()).toBe(0);
    await act(async () => { fireEvent.click(screen.getByLabelText('Unmute microphone')); });
    await waitFor(() => expect(rec.waiting()).toBe(1), { timeout: 2000 });
  });

  it('shows a clear error for a fatal recogniser failure', async () => {
    const tts = audio();
    listenMock.mockRejectedValue(new Error('The phone speech-recognition service is unavailable.'));
    mount();
    await flush(); await tts.finish();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/unavailable/));
  });

  it('does not re-speak the greeting or tear down the loop when the parent re-renders with a different greeting', async () => {
    const rec = recogniser(); const tts = audio();
    const { props, view } = mount();
    await flush(); await tts.finish();
    await waitFor(() => expect(rec.waiting()).toBe(1));
    const spokenBefore = speakMock.mock.calls.length;
    const listensBefore = listenMock.mock.calls.length;
    view.rerender(<OfflineVoiceCall {...props} greeting="Good morning, a different line." />);
    view.rerender(<OfflineVoiceCall {...props} greeting="Good evening, I missed you." />);
    await flush();
    expect(speakMock.mock.calls.length).toBe(spokenBefore);
    expect(speakMock).not.toHaveBeenCalledWith('Good morning, a different line.', expect.anything());
    expect(listenMock.mock.calls.length).toBe(listensBefore);
    expect(rec.waiting()).toBe(1); // the same recogniser turn is still open
    await rec.say('still here');
    await waitFor(() => expect(props.onAsk).toHaveBeenCalledWith('still here', expect.any(Function), expect.any(AbortSignal)));
    fireEvent.click(screen.getByLabelText('Hang up'));
    const transcript = (props.onHangUp as ReturnType<typeof vi.fn>).mock.calls[0]![0] as Array<{ text: string }>;
    expect(transcript[0]!.text).toBe('Good evening, I missed you.');
    expect(transcript.some((e) => e.text === 'still here')).toBe(true);
  });

  it('hang-up stops speech and the recogniser before calling onHangUp', async () => {
    const rec = recogniser(); const tts = audio();
    const order: string[] = [];
    const { props } = mount({ onHangUp: vi.fn(() => { order.push('onHangUp'); }) });
    vi.mocked(stopDeviceSpeech).mockImplementation(async () => { order.push('stopSpeech'); });
    vi.mocked(stopListening).mockImplementation(async () => { order.push('stopListen'); });
    await flush(); await tts.finish();
    await waitFor(() => expect(rec.waiting()).toBe(1));
    await rec.say('hi');
    await waitFor(() => expect(tts.playing()).toBe(1)); // she is mid-sentence
    order.length = 0;
    fireEvent.click(screen.getByLabelText('Hang up'));
    expect(props.onHangUp).toHaveBeenCalledTimes(1);
    expect(order.indexOf('stopSpeech')).toBeGreaterThanOrEqual(0);
    expect(order.indexOf('stopListen')).toBeGreaterThanOrEqual(0);
    expect(order.indexOf('stopSpeech')).toBeLessThan(order.indexOf('onHangUp'));
    expect(order.indexOf('stopListen')).toBeLessThan(order.indexOf('onHangUp'));
  });

  it('after a fatal error, Try again restarts the loop and a language change also restarts it', async () => {
    const tts = audio();
    listenMock.mockRejectedValueOnce(new Error('The phone speech-recognition service is unavailable.'));
    const rec = recogniser();
    listenMock.mockRejectedValueOnce(new Error('The phone speech-recognition service is unavailable.'));
    mount();
    await flush(); await tts.finish();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/unavailable/));
    listenMock.mockReset();
    const rec2 = recogniser();
    await act(async () => { fireEvent.click(screen.getByText('Try again')); });
    await waitFor(() => expect(rec2.waiting()).toBe(1));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('status').textContent).toMatch(/Listening/);
    // greeting is not repeated on a restart
    expect(speakMock.mock.calls.filter((c) => c[0] === 'Good evening, I missed you.').length).toBe(1);
    void rec;
  });

  it('switching language while in error restarts the loop in the new language', async () => {
    const tts = audio();
    listenMock.mockRejectedValue(new Error('The phone speech-recognition service is unavailable.'));
    mount();
    await flush(); await tts.finish();
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    listenMock.mockReset();
    const rec = recogniser();
    await act(async () => { fireEvent.click(screen.getByText('AR')); });
    await waitFor(() => expect(listenMock).toHaveBeenCalledWith('ar-EG'));
    await waitFor(() => expect(rec.waiting()).toBe(1));
  });

  it('StrictMode: greeting reaches speakOnDevice exactly once and is recorded once', async () => {
    const rec = recogniser(); const tts = audio();
    const props = {
      open: true, name: 'Sofey', avatarSrc: null as string | null, greeting: 'Good evening, I missed you.',
      onAsk: vi.fn(async (t: string) => `answer to ${t}` as string | undefined),
      onHangUp: vi.fn<(t: LiveTranscriptEntry[]) => void>(),
    };
    render(<React.StrictMode><OfflineVoiceCall {...props} /></React.StrictMode>);
    await flush();
    expect(speakMock.mock.calls.filter((c) => c[0] === 'Good evening, I missed you.').length).toBe(1);
    await tts.finish();
    await waitFor(() => expect(rec.waiting()).toBe(1));
    expect(listenMock.mock.calls.length).toBe(1);
    fireEvent.click(screen.getByLabelText('Hang up'));
    const transcript = props.onHangUp.mock.calls[0]![0];
    expect(transcript.map((e) => e.text)).toEqual(['Good evening, I missed you.']);
  });

  it('close then reopen greets again (also in StrictMode)', async () => {
    const rec = recogniser(); const tts = audio();
    const props = {
      open: true, name: 'Sofey', avatarSrc: null as string | null, greeting: 'Good evening, I missed you.',
      onAsk: vi.fn(async (t: string) => `answer to ${t}` as string | undefined),
      onHangUp: vi.fn<(t: LiveTranscriptEntry[]) => void>(),
    };
    const view = render(<React.StrictMode><OfflineVoiceCall {...props} /></React.StrictMode>);
    await flush(); await tts.finish();
    await waitFor(() => expect(rec.waiting()).toBe(1));
    view.rerender(<React.StrictMode><OfflineVoiceCall {...props} open={false} /></React.StrictMode>);
    await flush();
    view.rerender(<React.StrictMode><OfflineVoiceCall {...props} open /></React.StrictMode>);
    await flush();
    expect(speakMock.mock.calls.filter((c) => c[0] === 'Good evening, I missed you.').length).toBe(2);
  });
});

/* ------------------------------------------------------------------ *
 * Phase B: barge-in, timing, and a call that survives a kill
 * ------------------------------------------------------------------ */

describe('OfflineVoiceCall barge-in and call persistence', () => {
  const oldCall = () =>
    saveCallSession({
      id: 'call-old',
      open: true,
      phase: 'listening',
      voicePhase: 'listening',
      lang: 'en-US',
      muted: false,
      startedAt: Date.now() - 120_000,
      transcript: [
        { role: 'assistant', text: 'Good evening, I missed you.' },
        { role: 'user', text: 'I had a long day' },
      ],
    });

  // Voice barge-in is OFF by default (one Android recogniser, shared with
  // the listening turn): no probe is armed while she speaks, and the tap
  // is the interrupt. The opt-in probe path is covered in callLoop.test.ts.
  it('does not arm a voice barge-in probe by default; tap interrupts her', async () => {
    const rec = recogniser();
    const tts = audio();
    const { props } = mount();
    await flush();
    await tts.finish();
    await waitFor(() => expect(rec.waiting()).toBe(1));
    await rec.say('tell me a story');
    await waitFor(() => expect(tts.playing()).toBe(1));
    expect(startBargeProbe).not.toHaveBeenCalled();
    vi.mocked(stopDeviceSpeech).mockClear();
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Interrupt her'));
    });
    expect(stopDeviceSpeech).toHaveBeenCalled();
    await act(async () => {
      await tts.finish();
    });
    // Back to listening after the 400 ms mic settle.
    await waitFor(() => expect(rec.waiting()).toBe(1), { timeout: 3000 });
    await rec.say('wait stop');
    await waitFor(() => expect(props.onAsk).toHaveBeenCalledWith('wait stop', expect.any(Function), expect.any(AbortSignal)));
  });

  it('a call that survived a kill comes back paused, with its conversation and no microphone', async () => {
    recogniser();
    audio();
    oldCall();
    mount();
    await flush();
    expect(screen.getByText('Call restored')).toBeTruthy();
    expect(screen.getAllByRole('status').map((e) => e.textContent).join(' ')).toMatch(/Paused/);
    expect(screen.getByText(/I had a long day/)).toBeTruthy();
    expect(listenMock).not.toHaveBeenCalled();
    expect(speakMock).not.toHaveBeenCalled();
  });

  it('Resume makes it a real call again, continuing the same conversation without a second greeting', async () => {
    const rec = recogniser();
    const tts = audio();
    oldCall();
    const { props } = mount();
    await flush();
    await act(async () => {
      fireEvent.click(screen.getByText('Resume'));
    });
    await waitFor(() => expect(rec.waiting()).toBe(1));
    expect(speakMock.mock.calls.filter((c) => c[0] === 'Good evening, I missed you.')).toHaveLength(0);
    await rec.say('where were we');
    await waitFor(() => expect(props.onAsk).toHaveBeenCalledWith('where were we', expect.any(Function), expect.any(AbortSignal)));
    await tts.finish();
    fireEvent.click(screen.getByLabelText('Hang up'));
    const transcript = (props.onHangUp as ReturnType<typeof vi.fn>).mock.calls[0]![0] as Array<{ text: string }>;
    expect(transcript.map((t) => t.text)).toEqual([
      'Good evening, I missed you.',
      'I had a long day',
      'where were we',
      'answer to where were we',
    ]);
  });

  it('writes the call to storage while it runs, so a kill cannot lose it', async () => {
    const rec = recogniser();
    const tts = audio();
    mount();
    await flush();
    await tts.finish();
    await waitFor(() => expect(rec.waiting()).toBe(1));
    await rec.say('remember this');
    await waitFor(() => expect(tts.playing()).toBe(1));
    // The write is throttled to at most one every 300 ms, so give the trailing write its moment.
    await waitFor(() => expect(readCallSession()?.transcript.map((t) => t.text)).toContain('remember this'), { timeout: 3000 });
    expect(readCallSession()?.open).toBe(true);
    expect(readCallSession()?.lang).toBe('en-US');
  });

  it('hanging up clears the saved call so it is not offered back', async () => {
    const rec = recogniser();
    const tts = audio();
    mount();
    await flush();
    await tts.finish();
    await waitFor(() => expect(rec.waiting()).toBe(1));
    fireEvent.click(screen.getByLabelText('Hang up'));
    expect(readCallSession()).toBeNull();
  });

  it('says plainly when this phone can only be interrupted by tap', async () => {
    const rec = recogniser();
    const tts = audio();
    mount();
    await flush();
    await tts.finish();
    await waitFor(() => expect(rec.waiting()).toBe(1));
    await rec.say('hello');
    await waitFor(() => expect(tts.playing()).toBe(1));
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Call settings'));
    });
    expect(screen.getByText(/tap only on this phone/)).toBeTruthy();
  });
});
