import { describe, expect, it, vi } from 'vitest';

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false },
}));
vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: { cancel: vi.fn(), schedule: vi.fn() },
}));

import {
  DEFAULT_ROUTINES,
  ROUTINES_KEY,
  loadRoutines,
  saveRoutines,
  syncRoutines,
  toggleRoutine,
} from './routines';

function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    map,
  };
}

describe('daily routines', () => {
  it('defaults Morning + Evening on, Learn off (reference)', () => {
    expect(loadRoutines(fakeStorage())).toEqual(DEFAULT_ROUTINES);
  });

  it('persists toggles and reads them back', () => {
    const storage = fakeStorage();
    const next = toggleRoutine(toggleRoutine(DEFAULT_ROUTINES, 'morning'), 'learn');
    saveRoutines(next, storage);
    expect(storage.map.get(ROUTINES_KEY)).toContain('"learn":true');
    expect(loadRoutines(storage)).toEqual({ morning: false, evening: true, learn: true });
  });

  it('survives corrupt storage', () => {
    expect(loadRoutines(fakeStorage({ [ROUTINES_KEY]: '{nope' }))).toEqual(DEFAULT_ROUTINES);
    expect(loadRoutines(fakeStorage({ [ROUTINES_KEY]: '{"morning":"yes"}' }))).toEqual(
      DEFAULT_ROUTINES,
    );
  });

  it('schedules nothing on web (persisted only, never faked)', async () => {
    await expect(syncRoutines(DEFAULT_ROUTINES)).resolves.toBe(0);
  });
});
