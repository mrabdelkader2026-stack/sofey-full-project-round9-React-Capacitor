/** Listens for one spoken sentence: Android speech recognizer on the phone, Web Speech in a browser. */
import { Capacitor } from '@capacitor/core';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';

let webRec: any = null;
let nativeListening = false;

export async function listenOnce(lang = navigator.language || 'en-US'): Promise<string> {
  if (Capacitor.isNativePlatform()) {
    const perm = await SpeechRecognition.requestPermissions();
    if (perm.speechRecognition !== 'granted') throw new Error('Microphone permission is needed for voice calls. Allow microphone access in Android settings.');
    try {
      nativeListening = true;
      const res = await SpeechRecognition.start({ language: lang, maxResults: 1, partialResults: false, popup: false });
      return (res?.matches?.[0] || '').trim();
    } catch (err) {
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
