// @ts-nocheck -- ported verbatim from the original Clara app
/**
 * "Hey Clara" wake word. Listens continuously while the app is open (Android
 * speech recognizer on the phone, Web Speech API in a browser), and when it
 * hears "hey <name>" it captures the command that follows.
 */
import { Capacitor } from '@capacitor/core';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';

type Handlers = { onCommand: (text: string) => void; onWake?: () => void; onState?: (s: HandsFreeState) => void };
export type HandsFreeState = 'off' | 'listening' | 'awake' | 'error';

let running = false;
let state: HandsFreeState = 'off';
let webRec: any = null;
let handlers: Handlers | null = null;
let wakeName = 'clara';
let awakeUntil = 0;
// Reference-counted hold: > 0 while someone else owns the one Android recogniser
// (she is speaking, a call is open, the chat mic is recording).
let holds = 0;
// The start() that nativeLoop currently has in flight, or null when it is parked/idle.
let inFlight: Promise<unknown> | null = null;
// The stop() that is currently parking hands-free, so another mic owner can wait for it.
let parking: Promise<unknown> | null = null;
const START_GUARD_MS = 15000; // a start() the plugin destroyed may never settle
const WAKE_NAME_KEY = 'sofey_wake_name_v1';
export const HANDSFREE_EVENT = 'sofey-handsfree-update';
const info: { heard: string[]; error: string | null; lastMatch: string | null } = { heard: [], error: null, lastMatch: null };
export const handsFreeInfo = () => ({ ...info, heard: [...info.heard] });
const emit = () => {
  try {
    window.dispatchEvent(new Event(HANDSFREE_EVENT));
  } catch {
    // no DOM
  }
};
export function getWakeName(fallback = 'sofey'): string {
  try {
    return localStorage.getItem(WAKE_NAME_KEY) || fallback;
  } catch {
    return fallback;
  }
}
export function setWakeName(v: string) {
  try {
    if (v.trim()) localStorage.setItem(WAKE_NAME_KEY, v.trim());
    else localStorage.removeItem(WAKE_NAME_KEY);
  } catch {
    // ignore
  }
  wakeName = v.trim() || wakeName;
}
/**
 * Takes a hold on the shared recogniser. Returns a release function (idempotent).
 * The first hold also stops whatever hands-free is listening to right now.
 */
export function holdHandsFree(_reason?: string): () => void {
  holds += 1;
  let released = false;
  if (holds === 1 && running) {
    if (Capacitor.isNativePlatform()) {
      parking = SpeechRecognition.stop().catch(() => undefined);
    } else {
      try {
        webRec?.abort();
      } catch {
        // ignore
      }
      parking = null;
    }
  }
  return () => {
    if (released) return;
    released = true;
    holds = Math.max(0, holds - 1);
  };
}

/**
 * Resolves when hands-free is not inside a recogniser start(). Call it after
 * holdHandsFree() and before starting your own recogniser. A start() the plugin
 * destroyed may never settle, so the wait is capped.
 */
export async function handsFreeIdle(maxMs = 1500): Promise<void> {
  const p = inFlight;
  if (!p) return;
  await Promise.race([p, new Promise((r) => setTimeout(r, maxMs))]);
}

/**
 * Resolves when hands-free has actually let go of the mic: its stop() has settled and no
 * start() is in flight. Await this before opening the mic somewhere else (getUserMedia),
 * or the two owners overlap for as long as the recogniser takes to stop. Capped, because
 * a stop() on a destroyed session may never settle.
 */
export async function handsFreeParked(maxMs = 1500): Promise<void> {
  const waits = [parking, inFlight].filter(Boolean) as Array<Promise<unknown>>;
  if (!waits.length) return;
  await Promise.race([
    Promise.all(waits.map((p) => p.then(() => undefined, () => undefined))),
    new Promise((r) => setTimeout(r, maxMs)),
  ]);
}

/**
 * Runs fn while holding the recogniser: hold, wait for hands-free to park, run, release.
 * maxMs caps how long we wait for fn itself. Pass it whenever fn can be a plugin call
 * that may never settle: without it the hold leaks and hands-free stays parked until the
 * app restarts.
 */
export async function withRecognizer<T>(reason: string, fn: () => Promise<T>, maxMs?: number): Promise<T> {
  const release = holdHandsFree(reason);
  try {
    await handsFreeIdle();
    const p = fn();
    if (!maxMs) return await p;
    p.catch(() => undefined);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        p,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('timeout')), maxMs);
        }),
      ]);
    } catch (err) {
      // Nobody is listening any more: ask the recogniser to stop and let the caller report.
      if (err instanceof Error && err.message === 'timeout') void SpeechRecognition.stop().catch(() => undefined);
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  } finally {
    release();
  }
}
function noteHeard(list: string[]) {
  const l = list.filter(Boolean).slice(0, 3);
  if (l.length) {
    info.heard = l;
    emit();
  }
}

const setState = (s: HandsFreeState) => {
  state = s;
  handlers?.onState?.(s);
};
export const handsFreeState = () => state;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z\u00c0-\u024f\u0600-\u06ff ]/g, ' ').replace(/\s+/g, ' ').trim();

const AR_MAP: Record<string, string> = {
  'س': 's', 'ص': 's', 'ث': 's', 'ز': 'z', 'ظ': 'z', 'ذ': 'z', 'و': 'o', 'ف': 'f', 'ي': 'i', 'ى': 'i', 'ئ': 'i', 'ا': 'a', 'أ': 'a', 'إ': 'a', 'آ': 'a',
  'ه': 'h', 'ة': 'a', 'ب': 'b', 'ت': 't', 'ط': 't', 'د': 'd', 'ض': 'd', 'ر': 'r', 'ل': 'l', 'م': 'm', 'ن': 'n', 'ك': 'k', 'ق': 'k', 'ج': 'j', 'ع': 'a', 'ح': 'h', 'خ': 'k', 'غ': 'g', 'ش': 's', 'ء': '',
};
/** Rough sound key so "Sofey", "Sofi", "Sophie", "so fee" and Arabic script all compare equal. */
function soundKey(raw: string): string {
  let t = raw.toLowerCase().replace(/[\u064b-\u065f\u0670]/g, '').replace(/\s+/g, '');
  t = t.replace(/[\u0600-\u06ff]/g, (c) => AR_MAP[c] ?? '');
  t = t.replace(/ph/g, 'f').replace(/ou/g, 'o').replace(/(ee|ey|ie|ia|y)/g, 'i').replace(/(.)\1+/g, '$1').replace(/a$/, '');
  return t;
}
function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}
function nameMatches(candidate: string, name: string): boolean {
  const a = soundKey(candidate);
  const b = soundKey(name);
  if (!a || !b) return false;
  if (a === b) return true;
  return b.length >= 4 && editDistance(a, b) <= 1;
}
const GREETINGS = new Set(['hey', 'hi', 'hay', 'hai', 'hello', 'ok', 'okay', 'yo', 'ya', 'hei', 'يا', 'هاي', 'هلا', 'هالو', 'هلو', 'اوكي', 'أوكي', 'اوكيه', 'مرحبا', 'اهلا', 'أهلا']);

/** Returns the command after the wake word, '' if only the wake word, or null. */
export function extractCommand(heard: string, name: string): string | null {
  const tokens = norm(heard).split(' ').filter(Boolean);
  for (let i = 0; i < tokens.length - 1; i++) {
    if (!GREETINGS.has(tokens[i])) continue;
    // name may be one word ("sofey") or split ("so fee")
    for (const len of [1, 2]) {
      const cand = tokens.slice(i + 1, i + 1 + len).join('');
      if (cand && nameMatches(cand, name)) return tokens.slice(i + 1 + len).join(' ').trim();
    }
  }
  if (Date.now() < awakeUntil && tokens.length) return tokens.join(' ');
  return null;
}

function handle(text: string) {
  const cmd = extractCommand(text, wakeName);
  if (cmd === null) return;
  info.lastMatch = text;
  emit();
  if (!cmd) {
    awakeUntil = Date.now() + 8000;
    setState('awake');
    handlers?.onWake?.();
    return;
  }
  awakeUntil = 0;
  setState('listening');
  handlers?.onCommand(cmd);
}

export function isHandsFreeSupported() {
  if (Capacitor.isNativePlatform()) return true;
  return typeof window !== 'undefined' && !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
}

async function nativeLoop() {
  const perm = await SpeechRecognition.checkPermissions();
  if (perm.speechRecognition !== 'granted') {
    const r = await SpeechRecognition.requestPermissions();
    if (r.speechRecognition !== 'granted') throw new Error('Microphone permission was not given.');
  }
  let fails = 0;
  while (running) {
    if (holds > 0) {
      await new Promise((r) => setTimeout(r, 400));
      continue;
    }
    try {
      const startP = SpeechRecognition.start({ language: navigator.language || 'en-US', maxResults: 5, partialResults: false, popup: false });
      const guarded = Promise.race([startP, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), START_GUARD_MS))]);
      inFlight = guarded.then(() => undefined, () => undefined);
      let res;
      try {
        res = await guarded;
      } finally {
        inFlight = null;
      }
      fails = 0;
      if (info.error) {
        info.error = null;
        emit();
      }
      const matches = res?.matches || [];
      noteHeard(matches);
      for (const m of matches) {
        if (extractCommand(m, wakeName) !== null) {
          handle(m);
          break;
        }
      }
    } catch (e: any) {
      // timeout / no match is normal; anything else is shown on the card
      const msg = String(e?.message || e || '');
      if (!/no match|no speech|timeout|didn't understand|client side/i.test(msg)) {
        info.error = msg.slice(0, 120) || 'The phone speech service did not respond.';
        emit();
      }
      fails += 1;
      await new Promise((r) => setTimeout(r, Math.min(400 * 2 ** Math.min(fails, 4), 4000)));
    }
  }
}

function webStart() {
  const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  webRec = new Ctor();
  webRec.continuous = true;
  webRec.interimResults = false;
  webRec.lang = navigator.language || 'en-US';
  webRec.onresult = (e: any) => {
    const r = e.results[e.results.length - 1];
    if (r?.isFinal) {
      noteHeard([r[0].transcript]);
      handle(r[0].transcript);
    }
  };
  webRec.onerror = (e: any) => {
    if (e.error === 'not-allowed') {
      running = false;
      setState('error');
    }
  };
  webRec.onend = () => {
    if (running) setTimeout(() => running && holds === 0 && webRec?.start(), 300);
  };
  webRec.start();
}

export async function startHandsFree(name: string, h: Handlers) {
  wakeName = getWakeName(name || 'sofey');
  handlers = h;
  if (running) return;
  running = true;
  setState('listening');
  try {
    if (Capacitor.isNativePlatform()) void nativeLoop().catch(() => { running = false; setState('error'); });
    else webStart();
  } catch {
    running = false;
    setState('error');
  }
}

export async function stopHandsFree() {
  running = false;
  awakeUntil = 0;
  if (Capacitor.isNativePlatform()) await SpeechRecognition.stop().catch(() => undefined);
  try {
    webRec?.stop();
  } catch {
    // ignore
  }
  webRec = null;
  setState('off');
}

/** Pauses listening while Clara speaks so she doesn't hear herself. */
export async function pauseHandsFree(ms: number) {
  if (!running) return;
  if (Capacitor.isNativePlatform()) await SpeechRecognition.stop().catch(() => undefined);
  else
    try {
      webRec?.abort();
    } catch {
      // ignore
    }
  void ms;
}
