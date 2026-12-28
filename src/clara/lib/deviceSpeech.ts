// @ts-nocheck -- ported verbatim from the original Clara app
/**
 * Offline text-to-speech using the phone's own voices (Android TextToSpeech)
 * or the browser's speechSynthesis. Used when Gemini voices are unreachable.
 */
import { Capacitor } from '@capacitor/core';
import { TextToSpeech } from '@capacitor-community/text-to-speech';
import { toMediaSpeaker } from './audioOut';
import { speechVolume } from './audioFocus';
import { cleanForSpeech } from './speechText';
import { getActiveVoiceMode, getModeVoice, hasModeOverride } from './modeVoices';
import { speakNative, stopNativeSpeech } from './nativeTts';

let speakingToken = 0;

/** Offline phone-voice preferences chosen in the Her tab. */
export interface DeviceVoicePrefs {
  voiceURI: string | null; // null = automatic (first female-sounding local voice)
  pitch: number;
  rate: number;
}
const PREFS_KEY = 'clara_device_voice_v1';
const DEFAULT_PREFS: DeviceVoicePrefs = { voiceURI: null, pitch: 1.05, rate: 0.95 };

export function getDeviceVoicePrefs(): DeviceVoicePrefs {
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') };
  } catch {
    return DEFAULT_PREFS;
  }
}
/**
 * Stage 10: the voice settings actually used right now. If the user set up
 * the current personality mode, its voice/pitch/speed win; otherwise the
 * default offline voice from the Her tab is used.
 */
export function getEffectiveVoicePrefs(mode?: string | null): DeviceVoicePrefs {
  const base = getDeviceVoicePrefs();
  const m = (mode || getActiveVoiceMode()) as any;
  if (!m || !hasModeOverride(m)) return base;
  const mv = getModeVoice(m);
  return { voiceURI: mv.voiceURI ?? base.voiceURI, pitch: mv.pitch, rate: mv.rate };
}

export function setDeviceVoicePrefs(patch: Partial<DeviceVoicePrefs>): DeviceVoicePrefs {
  const next = { ...getDeviceVoicePrefs(), ...patch };
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  } catch {
    // storage full; keep in memory only
  }
  return next;
}

export interface DeviceVoice {
  voiceURI: string;
  name: string;
  lang: string;
  female: boolean;
  /** True when the voice runs on-device (no network needed to speak). */
  local: boolean;
}

/**
 * Is this voice local/offline? Web voices expose `localService`; Android
 * TTS voice names carry the hint instead ("…-network" voices stream from
 * Google's servers and would break the offline promise).
 */
export function isLocalVoice(v: { name?: string; voiceURI?: string; localService?: boolean }): boolean {
  if (typeof v.localService === 'boolean') return v.localService;
  const tag = `${v.name || ''} ${v.voiceURI || ''}`.toLowerCase();
  if (/network|online|cloud/.test(tag)) return false;
  return true; // Android's bundled voices are local unless named otherwise
}

/**
 * Supported-voice list, cached for the session: re-listing on every spoken
 * chunk (the old behaviour) is a plugin round-trip per clause.
 */
let nativeVoiceCache: Promise<Array<{ voiceURI: string; name: string; lang: string }>> | null = null;
function getNativeVoices() {
  if (!nativeVoiceCache) {
    nativeVoiceCache = TextToSpeech.getSupportedVoices()
      .then((r) => r.voices as Array<{ voiceURI: string; name: string; lang: string }>)
      .catch(() => {
        nativeVoiceCache = null; // a failed listing may succeed later
        return [];
      });
  }
  return nativeVoiceCache;
}

/** Drop the cached voice list (e.g. after installing a voice pack). */
export function clearDeviceVoiceCache() {
  nativeVoiceCache = null;
}
const FEMALE_HINT =
  /female|woman|samantha|zira|aria|jenny|susan|karen|moira|tessa|victoria|fiona|serena|allison|ava|joanna|salli|kendra|kimberly|emma|amy|libby|sonia|natasha|clara|sara|#female|-x-(?:sfg|tpf|iol|iob|tpc)|-f\d|_f\d/i;

/** Lists voices installed on the phone (or browser), female-sounding first. */
export async function listDeviceVoices(language = navigator.language || 'en-US', all = false): Promise<DeviceVoice[]> {
  let raw: Array<{ voiceURI: string; name: string; lang: string }> = [];
  if (Capacitor.isNativePlatform()) {
    raw = await getNativeVoices();
  } else if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    raw = window.speechSynthesis.getVoices();
    if (!raw.length) {
      await new Promise<void>((r) => {
        window.speechSynthesis.onvoiceschanged = () => r();
        setTimeout(r, 1200);
      });
      raw = window.speechSynthesis.getVoices();
    }
  }
  const lang = language.slice(0, 2).toLowerCase();
  return raw
    .map((v) => ({
      voiceURI: v.voiceURI,
      name: v.name,
      lang: v.lang,
      female: FEMALE_HINT.test(`${v.name} ${v.voiceURI}`),
      local: isLocalVoice(v as any),
    }))
    .filter((v) => all || v.lang.toLowerCase().startsWith(lang))
    .sort((a, b) => Number(b.local) - Number(a.local) || Number(b.female) - Number(a.female));
}

/** 'ar' when the text is mostly Arabic script, otherwise 'en'. */
export function detectSpeechLang(text: string): 'ar' | 'en' {
  const ar = (text.match(/[\u0600-\u06FF\u0750-\u077F]/g) || []).length;
  const latin = (text.match(/[A-Za-z]/g) || []).length;
  return ar > latin ? 'ar' : 'en';
}

/**
 * The one voice used per language. Offline first: a local voice always
 * beats a network voice (a network voice breaks the offline promise);
 * within local voices, Egyptian Arabic (ar-EG) beats other Arabic, and
 * female-sounding beats the rest.
 */
export function pickVoiceForLang<T extends { voiceURI: string; name: string; lang: string; localService?: boolean }>(
  lang: 'ar' | 'en',
  voices: T[]
): T | undefined {
  const inLang = voices.filter((v) => (v.lang || '').toLowerCase().replace('_', '-').startsWith(lang));
  const preferredLocale = lang === 'ar' ? 'ar-eg' : 'en-us';
  const score = (v: T) =>
    (isLocalVoice(v) ? 4 : 0) +
    ((v.lang || '').toLowerCase().replace('_', '-') === preferredLocale ? 2 : 0) +
    (FEMALE_HINT.test(`${v.name} ${v.voiceURI}`) ? 1 : 0);
  return [...inLang].sort((a, b) => score(b) - score(a))[0];
}

export function deviceSpeechAvailable(): boolean {
  return Capacitor.isNativePlatform() || (typeof window !== 'undefined' && 'speechSynthesis' in window);
}

/** Splits long text so platform engines (4,000-char Android limit) never truncate. */
function chunks(text: string, max = 3500): string[] {
  const out: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    let cut = Math.max(rest.lastIndexOf('. ', max), rest.lastIndexOf(' ', max));
    if (cut <= 0) {
      // Never mid-word: run to the next space after the limit instead.
      const next = rest.indexOf(' ', max);
      cut = next > 0 ? next : rest.length;
    }
    out.push(rest.slice(0, cut + 1));
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/** Speaks text and resolves when finished (or when stopped). */
export async function speakOnDevice(rawText: string, opts: { rate?: number; pitch?: number; language?: string; mode?: string; voiceURI?: string | null } = {}): Promise<void> {
  const token = ++speakingToken;
  const text = cleanForSpeech(rawText);
  if (!text) return;
  const prefs = getEffectiveVoicePrefs(opts.mode);
  // One Sofey voice: Arabic or English, picked by the language of the text (or the language asked for).
  const lang2: 'ar' | 'en' =
    opts.language && /^(ar|en)/i.test(opts.language) ? (opts.language.slice(0, 2).toLowerCase() as 'ar' | 'en') : detectSpeechLang(text);
  const speechLang = opts.language && opts.language.toLowerCase().startsWith(lang2) ? opts.language : lang2 === 'ar' ? 'ar-EG' : 'en-US';
  const rate = opts.rate ?? prefs.rate;
  const pitch = opts.pitch ?? prefs.pitch;
  if (Capacitor.isNativePlatform()) {
    await toMediaSpeaker();
    // Sofey's own neural voices first: Supertonic F1 for Arabic, Piper amy for English.
    // If the model is not installed, or the engine fails, this returns false and the phone's
    // own TextToSpeech speaks instead - the old path below is untouched.
    if (await speakNative(text, { lang: lang2, speed: opts.rate, isCurrent: () => token === speakingToken })) return;
    let voice: number | undefined;
    try {
      const list = await getNativeVoices();
      const chosen = pickVoiceForLang(lang2, list as any[]);
      if (chosen) {
        const idx = list.findIndex((v) => v.voiceURI === chosen.voiceURI);
        if (idx >= 0) voice = idx;
      }
    } catch {
      // use engine default
    }
    for (const part of chunks(text)) {
      if (token !== speakingToken) return;
      await TextToSpeech.speak({ text: part, lang: speechLang, rate, pitch, volume: speechVolume(), voice, category: 'playback' });
    }
    return;
  }
  if (!('speechSynthesis' in window)) throw new Error('Offline voice is not available on this device.');
  const synth = window.speechSynthesis;
  synth.cancel();
  const voices = synth.getVoices();
  const preferred = pickVoiceForLang(lang2, voices as any[]) || voices.find((v) => v.localService) || voices[0];
  for (const part of chunks(text)) {
    if (token !== speakingToken) return;
    await new Promise<void>((resolve) => {
      const u = new SpeechSynthesisUtterance(part);
      u.volume = speechVolume();
      if (preferred && preferred.lang.toLowerCase().startsWith(lang2)) u.voice = preferred;
      u.lang = speechLang;
      u.rate = rate;
      u.pitch = pitch;
      u.onend = () => resolve();
      u.onerror = () => resolve();
      synth.speak(u);
    });
  }
}

export async function stopDeviceSpeech(): Promise<void> {
  speakingToken++;
  try {
    await stopNativeSpeech();
  } catch {
    // nothing playing
  }
  try {
    if (Capacitor.isNativePlatform()) await TextToSpeech.stop();
    else if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  } catch {
    // nothing playing
  }
}
