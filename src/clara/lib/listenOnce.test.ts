import { beforeEach, describe, expect, it, vi } from 'vitest';

const plugin = vi.hoisted(() => ({
  requestPermissions: vi.fn(async () => ({ speechRecognition: 'granted' })),
  start: vi.fn(),
  stop: vi.fn(async () => undefined),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true },
}));
vi.mock('@capacitor-community/speech-recognition', () => ({
  SpeechRecognition: plugin,
}));

import { isListening, listenOnce, stopListening } from './listenOnce';

beforeEach(() => {
  vi.clearAllMocks();
  plugin.requestPermissions.mockResolvedValue({ speechRecognition: 'granted' });
  plugin.stop.mockResolvedValue(undefined);
});

describe('listenOnce single-instance guard', () => {
  it('concurrent callers join one session instead of double-starting', async () => {
    let release: (v: { matches: string[] }) => void = () => {};
    plugin.start.mockImplementation(
      () => new Promise((r) => { release = r; })
    );
    const a = listenOnce('ar-EG');
    const b = listenOnce('ar-EG');
    await Promise.resolve();
    await Promise.resolve();
    expect(plugin.start).toHaveBeenCalledTimes(1);
    expect(isListening()).toBe(true);
    release({ matches: ['  أهلا  '] });
    await expect(a).resolves.toBe('أهلا');
    await expect(b).resolves.toBe('أهلا');
    expect(isListening()).toBe(false);
  });

  it('a later call after the session ends starts a fresh session', async () => {
    plugin.start.mockResolvedValue({ matches: ['one'] });
    await expect(listenOnce('en-US')).resolves.toBe('one');
    plugin.start.mockResolvedValue({ matches: ['two'] });
    await expect(listenOnce('en-US')).resolves.toBe('two');
    expect(plugin.start).toHaveBeenCalledTimes(2);
  });

  it('logs the raw recogniser error and rethrows it for classification', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    plugin.start.mockRejectedValue(new Error('ERROR_CLIENT'));
    await expect(listenOnce('ar-EG')).rejects.toThrow('ERROR_CLIENT');
    expect(warn).toHaveBeenCalledWith(
      '[listenOnce] recogniser error (raw):',
      expect.any(Error)
    );
    warn.mockRestore();
  });

  it('stopListening stops the plugin even with no listenOnce session open (barge probe)', async () => {
    await stopListening();
    expect(plugin.stop).toHaveBeenCalledTimes(1);
  });
});
