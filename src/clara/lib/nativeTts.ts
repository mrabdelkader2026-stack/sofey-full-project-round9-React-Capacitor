/**
 * Sofey's own offline voice: Supertonic 3 (preset F1) for Arabic and English,
 * running through the sherpa-onnx runtime on the CPU.
 *
 * Nothing here is required for the app to speak: every entry point returns a "not available"
 * answer instead of throwing, and deviceSpeech.ts falls back to the phone's own TextToSpeech.
 * The shared model is downloaded on demand into app-private storage, never bundled in the APK.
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

/** Whether the shared neural voice is installed for Arabic and English. */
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

/** Full status including where the model lives and how big the download is. */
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

/** Downloads and installs the shared Arabic and English model. */
export async function ensureNativeTtsModels(): Promise<SofeyTtsStatus> {
  if (!nativeTtsAvailable()) return { ar: false, en: false };
  const status = await plugin.ensureModels({ lang: 'ar' });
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
