import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * The language probe behind "this phone has no Arabic". It must answer false only
 * when the phone's own recogniser really does not list the language: a plugin that
 * cannot answer has to come back as null, never as "no".
 */
const langs = vi.hoisted(() => ({ list: [] as string[], fail: false }));

vi.mock('@capacitor/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@capacitor/core')>();
  return { ...actual, Capacitor: { ...actual.Capacitor, isNativePlatform: () => true } };
});

vi.mock('@capacitor-community/speech-recognition', () => ({
  SpeechRecognition: {
    getSupportedLanguages: async () => {
      if (langs.fail) throw new Error('no answer');
      return { languages: langs.list };
    },
  },
}));

import { phoneSupportsLanguage } from './listenOnce';

afterEach(() => {
  langs.list = [];
  langs.fail = false;
});

describe('phoneSupportsLanguage', () => {
  it('says yes when the phone lists a variant of the language', async () => {
    langs.list = ['en-US', 'ar-EG', 'fr-FR'];
    expect(await phoneSupportsLanguage('ar-EG')).toBe(true);
    expect(await phoneSupportsLanguage('ar')).toBe(true);
  });

  it('says no when the phone has no model for it', async () => {
    langs.list = ['en-US', 'en-GB'];
    expect(await phoneSupportsLanguage('ar-EG')).toBe(false);
  });

  it('says nothing when the plugin cannot answer', async () => {
    langs.fail = true;
    expect(await phoneSupportsLanguage('ar-EG')).toBeNull();
  });

  it('says nothing when the phone lists no languages at all', async () => {
    langs.list = [];
    expect(await phoneSupportsLanguage('ar-EG')).toBeNull();
  });
});
