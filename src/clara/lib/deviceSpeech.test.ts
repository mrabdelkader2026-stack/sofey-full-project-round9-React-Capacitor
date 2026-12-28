import { beforeEach, describe, expect, it, vi } from 'vitest';

const tts = vi.hoisted(() => ({
  getSupportedVoices: vi.fn(async () => ({
    voices: [
      { voiceURI: 'ar-network-female', name: 'Arabic Female Network', lang: 'ar-EG' },
      { voiceURI: 'ar-local-male', name: 'Arabic Local', lang: 'ar-SA' },
      { voiceURI: 'ar-eg-local-female', name: 'Sara', lang: 'ar-EG' },
      { voiceURI: 'en-local', name: 'English Local', lang: 'en-US' },
    ],
  })),
  speak: vi.fn(async () => undefined),
  stop: vi.fn(async () => undefined),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true },
}));
vi.mock('@capacitor-community/text-to-speech', () => ({ TextToSpeech: tts }));
vi.mock('./audioOut', () => ({ toMediaSpeaker: vi.fn(async () => undefined) }));
vi.mock('./audioFocus', () => ({ speechVolume: () => 1 }));
vi.mock('./modeVoices', () => ({
  getActiveVoiceMode: () => null,
  getModeVoice: () => ({}),
  hasModeOverride: () => false,
}));
vi.mock('./nativeTts', () => ({
  speakNative: vi.fn(async () => false),
  stopNativeSpeech: vi.fn(async () => undefined),
}));

import {
  clearDeviceVoiceCache,
  isLocalVoice,
  listDeviceVoices,
  pickVoiceForLang,
  speakOnDevice,
} from './deviceSpeech';

beforeEach(() => {
  vi.clearAllMocks();
  clearDeviceVoiceCache();
  window.localStorage.clear();
});

describe('voice picking', () => {
  it('prefers a local ar-EG female voice over a network voice', () => {
    const voices = [
      { voiceURI: 'net', name: 'Arabic Female Network', lang: 'ar-EG' },
      { voiceURI: 'sa', name: 'Arabic Local', lang: 'ar-SA' },
      { voiceURI: 'eg', name: 'Sara', lang: 'ar-EG' },
    ];
    expect(pickVoiceForLang('ar', voices)?.voiceURI).toBe('eg');
  });

  it('a local voice beats a network voice even when the network one is female', () => {
    const voices = [
      { voiceURI: 'net', name: 'Samantha Network', lang: 'en-US', localService: false },
      { voiceURI: 'loc', name: 'Plain', lang: 'en-US', localService: true },
    ];
    expect(pickVoiceForLang('en', voices)?.voiceURI).toBe('loc');
  });

  it('detects network voices by name when localService is absent', () => {
    expect(isLocalVoice({ name: 'ar-x-network', voiceURI: 'x' })).toBe(false);
    expect(isLocalVoice({ name: 'ar-x-local', voiceURI: 'x' })).toBe(true);
    expect(isLocalVoice({ name: 'Plain', voiceURI: 'x', localService: false })).toBe(false);
  });
});

describe('speakOnDevice (native)', () => {
  it('defaults Arabic to ar-EG, not ar-SA', async () => {
    await speakOnDevice('أنا هنا معاك دلوقتي');
    expect(tts.speak).toHaveBeenCalledWith(
      expect.objectContaining({ lang: 'ar-EG' })
    );
  });

  it('caches the voice list per session instead of re-listing per chunk', async () => {
    await speakOnDevice('أنا هنا معاك دلوقتي');
    await speakOnDevice('ولسه بكمل كلامي معاك');
    await listDeviceVoices('ar-EG', true);
    expect(tts.getSupportedVoices).toHaveBeenCalledTimes(1);
  });

  it('listDeviceVoices marks locality and sorts local first', async () => {
    const voices = await listDeviceVoices('ar-EG', true);
    expect(voices[0]!.local).toBe(true);
    expect(voices.find((v) => v.voiceURI === 'ar-network-female')?.local).toBe(false);
  });
});
