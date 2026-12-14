/** Listens for one spoken sentence: Android speech recognizer on the phone, Web Speech in a browser. */
import { Capacitor } from '@capacitor/core';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';

let webRec: any = null;
let nativeListening = false;

/**
 * Locales to try for one listening turn, in order.
 *
 * The call screen asks for a fixed tag (ar-EG for Arabic). A phone whose speech
 * service is set up for a different Arabic variant answers the exact tag with the
 * plugin's catch-all error, so we try the phone's own variant and then the plain
 * language next. Only tags of the same language are added: asking an Arabic turn
 * to listen in English would transcribe him as nonsense.
 */
export function listenLocaleChain(requested: string): string[] {
  const clean = (requested || '').trim() || 'en-US';
  const base = (clean.split(/[-_]/)[0] || 'en').toLowerCase();
  const device = typeof navigator !== 'undefined' ? navigator.language || '' : '';
  const deviceBase = (device.split(/[-_]/)[0] || '').toLowerCase();
  const chain = [clean];
  if (device && deviceBase === base && device.toLowerCase() !== clean.toLowerCase()) chain.push(device);
  if (!chain.some((tag) => tag.toLowerCase() === base)) chain.push(base);
  return chain;
}

/** Errors that mean "this locale did not work", so the next locale is worth trying. */
function looksLikeLocaleProblem(message: string): boolean {
  return /didn't understand|language|not supported|unsupported|not available|notavailable/i.test(message);
}

/** Errors that are about permission: retrying another locale would only hide the cause. */
function looksLikePermissionProblem(message: string): boolean {
  return /permission|insufficient|not-allowed|notallowed|denied/i.test(message);
}

export async function listenOnce(lang = navigator.language || 'en-US'): Promise<string> {
  if (Capacitor.isNativePlatform()) {
    const perm = await SpeechRecognition.requestPermissions();
    if (perm.speechRecognition !== 'granted') throw new Error('Microphone permission is needed for voice calls. Allow microphone access in Android settings.');
    // Does this phone have a speech service at all? Without this the first start
    // fails with a plugin message that says nothing about the missing service.
    try {
      const availability = await SpeechRecognition.available();
      if (availability && availability.available === false) {
        throw new Error('This phone has no speech recognition service. Install or enable the Google app (Speech Services), then try again.');
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('This phone has no speech recognition service')) throw err;
      // The availability check itself failed: carry on, the start below is the real test.
    }
    const chain = listenLocaleChain(lang);
    let lastError: unknown = null;
    for (let i = 0; i < chain.length; i += 1) {
      const tag = chain[i] as string;
      try {
        nativeListening = true;
        const res = await SpeechRecognition.start({ language: tag, maxResults: 1, partialResults: false, popup: false });
        return (res?.matches?.[0] || '').trim();
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err || '');
        if (/abort|cancel|not listening|no recognition/i.test(message)) return '';
        if (looksLikePermissionProblem(message)) {
          throw new Error(`The phone's speech service refused the microphone (${message}). Open Settings > Apps > Google > Permissions > Microphone and allow it, then try again.`);
        }
        if (/recognition service|service unavailable|not available/i.test(message)) {
          throw new Error('The phone speech-recognition service is unavailable. Enable Google Speech Services or install the language pack for this language.');
        }
        lastError = err;
        // Only a locale-shaped failure is worth another attempt; anything else
        // (busy, audio, network) is reported as it is.
        if (!looksLikeLocaleProblem(message) || i === chain.length - 1) throw err;
      } finally {
        nativeListening = false;
      }
    }
    throw lastError ?? new Error('The phone could not start listening.');
  }
  const Rec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  if (!Rec) throw new Error('This browser cannot listen. Try Chrome, or the Android app.');
  return new Promise((resolve, reject) => {
    const rec = new Rec();
    webRec = rec;
    rec.lang = lang;
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    let heard = '';
    rec.onresult = (e: any) => {
      heard = e.results?.[0]?.[0]?.transcript || '';
    };
    rec.onerror = (e: any) => (e.error === 'no-speech' || e.error === 'aborted' ? resolve('') : reject(new Error(`Listening failed (${e.error}).`)));
    rec.onend = () => resolve(heard.trim());
    rec.start();
  });
}

export async function stopListening() {
  try {
    if (Capacitor.isNativePlatform() && nativeListening) await SpeechRecognition.stop();
    else webRec?.abort();
  } catch {
    // already stopped
  }
}
