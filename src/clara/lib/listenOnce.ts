/**
 * Listens for one spoken sentence: Android speech recognizer on the phone,
 * Web Speech in a browser.
 *
 * There is ONE recogniser on Android, shared by every caller (call loop,
 * barge probe, hands-free, mute toggle). This module therefore guards its
 * session: a concurrent caller joins the in-flight listen instead of
 * double-starting the recogniser (a second start is how Android returns
 * ERROR_RECOGNIZER_BUSY / ERROR_CLIENT). Joining callers share the first
 * caller's language and result.
 *
 * Deliberately NO pre-start settle here: the call loop owns the single
 * 400 ms settle before the mic opens (callLoop.ts micSettleMs), so the
 * total is 400 ms, never 800 stacked.
 */
import { Capacitor } from '@capacitor/core';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';

let webRec: any = null;
let nativeListening = false;
/** The one in-flight listen session, if any. */
let inFlight: Promise<string> | null = null;

export function listenOnce(lang = navigator.language || 'en-US'): Promise<string> {
  if (inFlight) {
    console.warn('[listenOnce] already listening; joining the in-flight session instead of double-starting the recogniser');
    return inFlight;
  }
  const session = listenOnceInner(lang);
  inFlight = session;
  const clear = () => {
    if (inFlight === session) inFlight = null;
  };
  session.then(clear, clear);
  return session;
}

async function listenOnceInner(lang: string): Promise<string> {
  if (Capacitor.isNativePlatform()) {
    const perm = await SpeechRecognition.requestPermissions();
    if (perm.speechRecognition !== 'granted') throw new Error('Microphone permission is needed for voice calls. Allow microphone access in Android settings.');
    try {
      nativeListening = true;
      const res = await SpeechRecognition.start({ language: lang, maxResults: 1, partialResults: false, popup: false });
      return (res?.matches?.[0] || '').trim();
    } catch (err) {
      // Raw error first, unmapped, so logcat shows the real recogniser
      // code/message (ERROR_CLIENT 5, ERROR_NO_MATCH 7, BUSY 8, …).
      console.warn('[listenOnce] recogniser error (raw):', err);
      const message = err instanceof Error ? err.message : String(err || '');
      if (/abort|cancel|not listening|no recognition/i.test(message)) return '';
      if (/recognition service|service unavailable|not available/i.test(message)) {
        throw new Error('The phone speech-recognition service is unavailable. Enable Google Speech Services or install the language pack for this language.');
      }
      throw err;
    } finally {
      nativeListening = false;
    }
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
    rec.onerror = (e: any) => {
      console.warn('[listenOnce] recogniser error (raw):', e?.error || e);
      if (e.error === 'no-speech' || e.error === 'aborted') resolve('');
      else reject(new Error(`Listening failed (${e.error}).`));
    };
    rec.onend = () => {
      if (webRec === rec) webRec = null;
      resolve(heard.trim());
    };
    rec.start();
  });
}

/**
 * Stop whatever recogniser session is open — including one this module did
 * not start (e.g. the barge-in probe on the same plugin singleton), which
 * the old flag check made invisible. Safe when nothing is listening.
 */
export async function stopListening() {
  try {
    if (Capacitor.isNativePlatform()) {
      // Unconditional: a barge-probe session is not tracked by
      // nativeListening, but mute/hang-up must still silence it.
      await SpeechRecognition.stop();
      nativeListening = false;
    } else {
      webRec?.abort();
      webRec = null;
    }
  } catch {
    // already stopped
  }
}

/** True while a listenOnce session is in flight (diagnostics/tests). */
export function isListening(): boolean {
  return inFlight !== null || nativeListening;
}
