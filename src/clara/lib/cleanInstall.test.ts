import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A clean install: the Android app with no server address baked in and no Gemini key.
 * This is the state Sameh's build ships in, and the state the offline promise is about.
 *
 * What must hold: the app knows it has no backend, every /api call refuses before touching
 * the network, and the health probe stays inert even with the online switch on.
 */
vi.mock('@capacitor/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@capacitor/core')>();
  return {
    ...actual,
    Capacitor: { ...actual.Capacitor, isNativePlatform: () => true, getPlatform: () => 'android' },
  };
});

import { authFetch, hasBackend, hasServer, isDirectMode } from '../lib/backend';
import { onlineFeaturesAllowed, refreshConnection } from '../lib/connectivity';

const fetchMock = vi.fn();

beforeEach(() => {
  localStorage.clear();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('clean install, no server, no key', () => {
  it('knows it has no backend', () => {
    expect(hasServer()).toBe(false);
    expect(isDirectMode()).toBe(false);
    expect(hasBackend()).toBe(false);
  });

  it('refuses an /api call before any network request is made', async () => {
    await expect(
      authFetch('/api/assistant/chat', { method: 'POST', body: '{"message":"hi"}' })
    ).rejects.toThrow(/no Clara server configured/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('never probes, even with the online switch on', async () => {
    localStorage.setItem('clara_online_fallback_enabled_v1', '1');
    refreshConnection();
    await new Promise((r) => setTimeout(r, 40));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(onlineFeaturesAllowed()).toBe(false); // no backend answered, so nothing is allowed
  });
});
