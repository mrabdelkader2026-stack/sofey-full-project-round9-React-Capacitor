import { describe, expect, it } from 'vitest';
import {
  BACKGROUND_KEY,
  DEFAULT_BACKGROUND_ID,
  backgroundLabel,
  isValidBackgroundId,
  loadBackgroundId,
  saveBackgroundId,
} from './stageBackground';

function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    map,
  };
}

describe('stage background selection', () => {
  it('defaults to Living Stage when nothing is stored', () => {
    expect(loadBackgroundId(fakeStorage())).toBe(DEFAULT_BACKGROUND_ID);
    expect(backgroundLabel(DEFAULT_BACKGROUND_ID)).toBe('Living Stage');
  });

  it('featured scenes are the Sameh candlelit posters, poster-only', async () => {
    const { FEATURED_BACKGROUNDS } = await import('./stageBackground');
    const byId = Object.fromEntries(FEATURED_BACKGROUNDS.map((b) => [b.id, b]));
    expect(byId['living-stage']!.poster.startsWith('data:image/jpeg;base64,')).toBe(true);
    expect(byId['dancing-together']!.poster.startsWith('data:image/jpeg;base64,')).toBe(true);
    expect(byId['candlelit-room']!.poster.startsWith('data:image/jpeg;base64,')).toBe(true);
    expect(byId['living-stage']!.video).toBeUndefined();
    expect(byId['dancing-together']!.video).toBeUndefined();
    expect(byId['candlelit-room']!.video).toBeUndefined();
  });

  it('persists a featured choice and reads it back', () => {
    const storage = fakeStorage();
    expect(saveBackgroundId('candlelit-room', storage)).toBe('candlelit-room');
    expect(storage.map.get(BACKGROUND_KEY)).toBe('candlelit-room');
    expect(loadBackgroundId(storage)).toBe('candlelit-room');
  });

  it('persists a user upload id', () => {
    const storage = fakeStorage();
    saveBackgroundId('custom:123456', storage);
    expect(loadBackgroundId(storage)).toBe('custom:123456');
    expect(backgroundLabel('custom:123456', 'My Video')).toBe('My Video');
  });

  it('rejects unknown ids instead of blanking the stage', () => {
    const storage = fakeStorage({ [BACKGROUND_KEY]: 'https://evil.example/x.mp4' });
    expect(loadBackgroundId(storage)).toBe(DEFAULT_BACKGROUND_ID);
    expect(saveBackgroundId('nope', storage)).toBe(DEFAULT_BACKGROUND_ID);
    expect(isValidBackgroundId('custom:abc')).toBe(false);
    expect(isValidBackgroundId(null)).toBe(false);
  });
});
