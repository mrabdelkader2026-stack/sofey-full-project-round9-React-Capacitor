/**
 * Sofey's own offline voices: Supertonic 3 (Arabic, preset F1) and Piper en_US-amy-medium
 * (English), both running through the sherpa-onnx runtime on the CPU.
 *
 * Nothing here is required for the app to speak: every entry point returns a "not available"
 * answer instead of throwing, and deviceSpeech.ts falls back to the phone's own TextToSpeech.
 * The models are downloaded on demand into app-private storage, never bundled in the APK.
 */
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export type SofeyTtsLang = 'ar' | 'en';

export interface SofeyTtsStatus {
  ar: boolean;
  en: boolean;
}

export interface SofeyTtsModelsStatus extends SofeyTtsStatus {
  dir: string;
  arBytes: number;
  enBytes: number;
}

export interface SofeyTtsDownloadProgress {
  lang: SofeyTtsLang;
  received: number;
  total: number;
}

interface SofeyTtsPlugin {
  isReady(): Promise<SofeyTtsStatus>;
  modelsStatus(): Promise<SofeyTtsModelsStatus>;
  ensureModels(options: { lang: string }): Promise<SofeyTtsStatus>;
  speak(options: { text: string; lang: SofeyTtsLang; speed?: number }): Promise<{ stopped: boolean }>;
  stop(): Promise<void>;
  addListener(
    eventName: 'downloadProgress',
    listener: (event: SofeyTtsDownloadProgress) => void,
  ): Promise<PluginListenerHandle>;
  addListener(eventName: 'ttsStart' | 'ttsDone', listener: (event: unknown) => void): Promise<PluginListenerHandle>;
}

const plugin = registerPlugin<SofeyTtsPlugin>('SofeyTts');

let cached: SofeyTtsStatus | null = null;

export function nativeTtsAvailable(): boolean {
  return Capacitor.isNativePlatform();
}

/** Which of the two neural voices are installed on this phone right now. */
export async function nativeTtsStatus(force = false): Promise<SofeyTtsStatus> {
  if (!nativeTtsAvailable()) return { ar: false, en: false };
  if (cached && !force) return cached;
  try {
    cached = await plugin.isReady();
    return cached;
  } catch {
    return { ar: false, en: false };
  }
}

export async function nativeTtsReady(lang: SofeyTtsLang): Promise<boolean> {
  const status = await nativeTtsStatus();
  return lang === 'ar' ? status.ar : status.en;
}

/** Full status including where the models live and how big the downloads are. */
export async function nativeTtsModelsStatus(): Promise<SofeyTtsModelsStatus | null> {
  if (!nativeTtsAvailable()) return null;
  try {
    const status = await plugin.modelsStatus();
    cached = { ar: status.ar, en: status.en };
    return status;
  } catch {
    return null;
  }
}

/** Downloads and installs the model(s) for the given languages. Resolves when installed. */
export async function ensureNativeTtsModels(lang: SofeyTtsLang | 'ar,en'): Promise<SofeyTtsStatus> {
  if (!nativeTtsAvailable()) return { ar: false, en: false };
  const status = await plugin.ensureModels({ lang });
  cached = status;
  return status;
}

export async function onNativeTtsDownloadProgress(
  listener: (event: SofeyTtsDownloadProgress) => void,
): Promise<PluginListenerHandle | null> {
  if (!nativeTtsAvailable()) return null;
  try {
    return await plugin.addListener('downloadProgress', listener);
  } catch {
    return null;
  }
}

/**
 * Speaks with the neural voice for that language.
 * Returns true when it handled the speech, false when the caller should use the phone voice.
 */
export async function speakNative(
  text: string,
  options: { lang: SofeyTtsLang; speed?: number; isCurrent?: () => boolean },
): Promise<boolean> {
  if (!nativeTtsAvailable()) return false;
  const clean = (text || '').trim();
  if (!clean) return false;
  if (!(await nativeTtsReady(options.lang))) return false;
  try {
    const speed = options.speed;
    const done = plugin.speak({ text: clean, lang: options.lang, ...(speed ? { speed } : {}) });
    // If the caller cancels while we speak, stop the engine too.
    if (options.isCurrent) {
      const timer = setInterval(() => {
        if (options.isCurrent && !options.isCurrent()) {
          clearInterval(timer);
          void plugin.stop().catch(() => undefined);
        }
      }, 400);
      try {
        await done;
      } finally {
        clearInterval(timer);
      }
    } else {
      await done;
    }
    return true;
  } catch {
    // Model missing or the engine failed: let the caller use the phone voice.
    return false;
  }
}

export async function stopNativeSpeech(): Promise<void> {
  if (!nativeTtsAvailable()) return;
  try {
    await plugin.stop();
  } catch {
    // nothing playing
  }
}
