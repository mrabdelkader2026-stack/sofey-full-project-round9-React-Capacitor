/** Listens for one spoken sentence: Android speech recognizer on the phone, Web Speech in a browser. */
import { Capacitor } from '@capacitor/core';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';

let webRec: any = null;
let nativeListening = false;

/** Why a listening turn failed, in terms the call screen can act on. */
export type SpeechFailure = 'mic-denied' | 'mic-busy' | 'speech-service' | 'locale' | 'no-match' | 'no-answer' | 'other';

/**
 * The recogniser's own message, tagged with a short code. Nothing here sends the
 * user into another app's settings: the call screen decides what to say, and only
 * after checking what it actually knows about our own microphone access.
 */
export class SpeechListenError extends Error {
  readonly code: SpeechFailure;
  constructor(code: SpeechFailure, detail: string) {
    super(detail);
    this.name = 'SpeechListenError';
    this.code = code;
  }
}

/** How long a held microphone gets to come free before the same locale is tried again. */
const MIC_RELEASE_MS = 400;
/**
 * Waits between start attempts when the phone says the microphone is not ours to
 * take yet. A recogniser the plugin only "stopped" keeps the audio session until
 * something destroys it, so the next start can be refused for a second or more.
 * Three waits, growing, before we report anything to him.
 */
const MIC_RETRY_STEPS_MS = [MIC_RELEASE_MS, 900, 1600];
/**
 * Wait before trying the next locale tag. The plugin's error callback calls the
 * shared stopListening(), so a second start issued in the same tick re-enters the
 * recogniser before the first session has let go - the classic "it started and
 * heard nothing". 400 ms is enough for the session to close and costs one turn.
 */
export const LOCALE_COOLDOWN_MS = 400;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Let go of the microphone.
 *
 * The plugin's stop() only calls stopListening() on its recogniser - it never
 * cancels or destroys it - and its own stop() never resolves the call. So this is
 * fire-and-forget on purpose: it is the best we can ask for from here, and the
 * next start() is what actually destroys the previous session.
 */
async function releaseMic(): Promise<void> {
  try {
    void SpeechRecognition.stop().catch(() => undefined);
  } catch {
    // nothing to release
  }
}

/** One start attempt. It does not touch the microphone on failure: the retry path
 *  below asks for the release, and only when the refusal looks like a held mic. */
async function startOnce(tag: string): Promise<string> {
  nativeListening = true;
  try {
    const res = await SpeechRecognition.start({ language: tag, maxResults: 1, partialResults: false, popup: false });
    return (res?.matches?.[0] || '').trim();
  } finally {
    nativeListening = false;
  }
}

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

/** The recogniser opened and came back with nothing it could match.
 *  This is NOT a quiet room: a recogniser with no model for the language answers
 *  every turn this way, and calling that "silence" is how a dead mic looks alive. */
function looksLikeNoMatch(message: string): boolean {
  // Only the "heard something, matched nothing" case. A quiet room answers with
  // "no speech input" / a timeout, and that must stay plain silence.
  if (/no speech input|nothing heard|timeout|speech timeout/i.test(message)) return false;
  return /no match|didn't understand|did not understand/i.test(message);
}

/** Errors that are about permission: retrying another locale would only hide the cause. */
function looksLikePermissionProblem(message: string): boolean {
  return /permission|insufficient|not-allowed|notallowed|denied/i.test(message);
}

/** One line per failed turn, on the console, so logcat carries the phone's words. */
export function logListenFailure(tag: string, message: string): void {
  try {
    console.warn(`[Sofey listen] ${tag}: ${message}`);
  } catch {
    /* console is not always there */
  }
}

export async function listenOnce(lang = navigator.language || 'en-US'): Promise<string> {
  if (Capacitor.isNativePlatform()) {
    const perm = await SpeechRecognition.requestPermissions();
    if (perm.speechRecognition !== 'granted') throw new SpeechListenError('mic-denied', 'Microphone access for Sofey is off.');
    // Does this phone have a speech service at all? Without this the first start
    // fails with a plugin message that says nothing about the missing service.
    try {
      const availability = await SpeechRecognition.available();
      if (availability && availability.available === false) {
        throw new SpeechListenError('speech-service', 'This phone has no speech recognition service switched on.');
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('This phone has no speech recognition service')) throw err;
      // The availability check itself failed: carry on, the start below is the real test.
    }
    const chain = listenLocaleChain(lang);
    let lastError: unknown = null;
    for (let i = 0; i < chain.length; i += 1) {
      const tag = chain[i] as string;
      // Not before the first tag: only a retry has to wait for the last session.
      if (i > 0) await sleep(LOCALE_COOLDOWN_MS);
      let message = '';
      let heard: string | null = null;
      // A refusal that means "the microphone is not free yet" is retried here, with
      // the microphone asked to let go between attempts. Our own previous turn, the
      // barge-in probe and the system's speech service all hand the microphone back
      // late, so one retry after 400 ms was not enough and the call gave up while the
      // phone was about to be free.
      for (let attempt = 0; attempt <= MIC_RETRY_STEPS_MS.length && heard === null; attempt += 1) {
        try {
          heard = await startOnce(tag);
        } catch (err) {
          message = err instanceof Error ? err.message : String(err || '');
          if (/abort|cancel|not listening|no recognition/i.test(message)) return '';
          const held = looksLikePermissionProblem(message) || /busy|in use/i.test(message);
          if (!held) {
            lastError = err;
            break;
          }
          if (attempt < MIC_RETRY_STEPS_MS.length) {
            // Ask the phone to let the microphone go, then give it time to do it.
            await releaseMic();
            await sleep(MIC_RETRY_STEPS_MS[attempt] as number);
            continue;
          }
          // Out of attempts. Only now is it true to say the microphone stayed busy,
          // and only after checking that our own grant is not the problem.
          const now = await SpeechRecognition.checkPermissions().catch(() => ({ speechRecognition: 'granted' }));
          if (now.speechRecognition !== 'granted') {
            throw new SpeechListenError('mic-denied', 'Microphone access for Sofey is off.');
          }
          throw new SpeechListenError('mic-busy', message || 'The microphone stayed busy.');
        }
      }
      if (heard !== null) return heard;
      const failed = lastError as Error | null;
      const failedMessage = failed instanceof Error ? failed.message : message;
      if (/recognition service|service unavailable|not available/i.test(failedMessage)) {
        throw new Error('The phone speech-recognition service is unavailable. Enable Google Speech Services or install the language pack for this language.');
      }
      // Say what the phone said, in logcat, for the next run: this is the line that
      // tells us whether the turn failed as "no match", "client side error" or a
      // missing language pack.
      logListenFailure(tag, failedMessage || message || 'no reason given');
      // Only a locale-shaped failure is worth another attempt with another tag;
      // anything else (audio, network) is reported as it is.
      if (!looksLikeLocaleProblem(failedMessage) || i === chain.length - 1) {
        // Tagged so the loop can count it apart from real silence.
        if (looksLikeNoMatch(failedMessage)) throw new SpeechListenError('no-match', failedMessage);
        throw failed ?? new Error(failedMessage || 'The phone could not start listening.');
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

/**
 * Does this phone's own recogniser list a model for this language?
 *
 * `null` means we could not find out, and must never be shown to him as "no": a
 * plugin that cannot answer is not evidence that the language is missing.
 */
export async function phoneSupportsLanguage(lang: string): Promise<boolean | null> {
  if (!Capacitor.isNativePlatform()) return null;
  const base = (lang || '').split(/[-_]/)[0]?.toLowerCase();
  if (!base) return null;
  try {
    const res = await SpeechRecognition.getSupportedLanguages();
    const list = ((res as { languages?: string[] } | undefined)?.languages || [])
      .map((tag) => String(tag).toLowerCase().replace('_', '-'))
      .filter(Boolean);
    if (!list.length) return null;
    return list.some((tag) => tag === base || tag.split('-')[0] === base);
  } catch {
    return null;
  }
}

/** Ask for the microphone before a call opens, not inside its first listening turn. */
export async function ensureMicPermission(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return true;
  try {
    const current = await SpeechRecognition.checkPermissions();
    if (current.speechRecognition === 'granted') return true;
    const asked = await SpeechRecognition.requestPermissions();
    return asked.speechRecognition === 'granted';
  } catch {
    // A plugin that cannot answer must not block the call; the first turn re-checks.
    return true;
  }
}

export async function stopListening() {
  try {
    if (Capacitor.isNativePlatform() && nativeListening) await SpeechRecognition.stop();
    else webRec?.abort();
  } catch {
    // already stopped
  }
}
