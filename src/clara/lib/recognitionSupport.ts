/**
 * Does this phone's speech service actually recognise a given language?
 *
 * Android 13 added SpeechRecognizer.checkRecognitionSupport(), which answers
 * that before a call starts instead of us inferring it from three "No match"
 * turns. On older phones, or in a browser, there is no answer: the callers get
 * null and fall back to the in-call detection.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';

export interface RecognitionSupportResult {
  language: string;
  apiLevel: number;
  /** Whether any speech service exists at all on this phone. */
  available: boolean;
  /** true/false when the service answered, null when it could not say. */
  supported: boolean | null;
  online: boolean;
  installedOnDevice: boolean;
  supportedOnDevice: boolean;
  pendingOnDevice: boolean;
  onlineLanguages: string[];
  installedLanguages: string[];
  supportedLanguages: string[];
  reason:
    | 'ok'
    | 'not-supported'
    | 'needs-android-13'
    | 'no-service'
    | 'no-language'
    | 'timeout'
    | 'check-failed'
    | 'exception';
  errorCode?: number;
  errorText?: string;
}

interface SofeyRecognitionSupportPlugin {
  checkLanguage(options: { language: string }): Promise<RecognitionSupportResult>;
}

const Native = registerPlugin<SofeyRecognitionSupportPlugin>('SofeyRecognitionSupport');

/** null means "this build cannot answer", never "supported". */
export async function checkRecognitionSupport(language: string): Promise<RecognitionSupportResult | null> {
  if (!Capacitor.isNativePlatform() || !language) return null;
  try {
    return await Native.checkLanguage({ language });
  } catch {
    return null;
  }
}

/** One line for the call screen, in plain words. */
export function describeRecognitionSupport(result: RecognitionSupportResult): string {
  if (result.supported === true) {
    if (result.online) return `${result.language}: the phone's speech service can recognise it online.`;
    if (result.installedOnDevice) return `${result.language}: installed on this phone for on-device recognition.`;
    if (result.supportedOnDevice) return `${result.language}: this phone can run it on-device, but the language pack is not installed yet.`;
    return `${result.language}: supported, language pack still downloading.`;
  }
  if (result.supported === false) {
    if (result.reason === 'no-service') return 'This phone has no speech recognition service switched on.';
    return `${result.language}: the phone's speech service cannot recognise this language.`;
  }
  if (result.reason === 'needs-android-13') return 'This phone is older than Android 13, so it cannot be asked about a language in advance.';
  if (result.reason === 'timeout') return 'The speech service did not answer when asked about this language.';
  return 'The phone could not be asked about this language.';
}
