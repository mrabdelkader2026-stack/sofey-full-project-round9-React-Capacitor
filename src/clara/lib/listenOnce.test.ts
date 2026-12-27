import { describe, expect, it, vi } from 'vitest';
import { LOCALE_COOLDOWN_MS, logListenFailure } from './listenOnce';

describe('listenOnce failure logging', () => {
  it('writes the phone\'s own words to the console, tagged with the locale', () => {
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    logListenFailure('en-US', 'No match');
    expect(spy).toHaveBeenCalledWith('[Sofey listen] en-US: No match');
    spy.mockRestore();
  });

  it('never throws when the console is missing', () => {
    const original = console.warn;
    // @ts-expect-error deliberately broken console
    console.warn = undefined;
    expect(() => logListenFailure('ar-EG', 'busy')).not.toThrow();
    console.warn = original;
  });
});

describe('locale retry cooldown', () => {
  it('is 400 ms, long enough for the previous session to close', () => {
    expect(LOCALE_COOLDOWN_MS).toBe(400);
  });
});
