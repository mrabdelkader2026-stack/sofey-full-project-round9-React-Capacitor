// @ts-nocheck -- ported verbatim from the original Clara app
/**
 * Loud, clear playback for Clara's voice on phones.
 *  - Routes audio back to the loudspeaker (Android can leave it on the
 *    earpiece after the microphone was used).
 *  - Adds a "voice boost" gain with a limiter so it gets louder without
 *    distorting.
 *  - Checks the phone's media volume so we can warn when it is low.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';

interface AudioRoutePlugin {
  media(): Promise<void>;
  callSpeaker(): Promise<void>;
  status(): Promise<{ media?: number; mode?: number }>;
  raiseMedia(opts?: { level?: number }): Promise<void>;
}
const AudioRoute = registerPlugin<AudioRoutePlugin>('AudioRoute');
const native = () => Capacitor.getPlatform() === 'android';

export type VoiceBoost = 'normal' | 'loud' | 'max';
const KEY = 'clara_voice_boost_v1';
export const BOOST_GAIN: Record<VoiceBoost, number> = { normal: 1, loud: 2, max: 3.2 };

export function getVoiceBoost(): VoiceBoost {
  const v = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
  return v === 'normal' || v === 'max' ? v : 'loud';
}
export function setVoiceBoost(v: VoiceBoost) {
  localStorage.setItem(KEY, v);
  if (gainNode) gainNode.gain.value = BOOST_GAIN[v];
}

export async function toMediaSpeaker() {
  if (native()) await AudioRoute.media().catch(() => undefined);
}
export async function toCallSpeaker() {
  if (native()) await AudioRoute.callSpeaker().catch(() => undefined);
}
/** Media volume 0..1, or null when unknown (web). */
export async function mediaVolume(): Promise<number | null> {
  if (!native()) return null;
  try {
    const s = await AudioRoute.status();
    return typeof s.media === 'number' ? s.media : null;
  } catch {
    return null;
  }
}
export async function raiseMediaVolume(level = 0.85) {
  if (native()) await AudioRoute.raiseMedia({ level }).catch(() => undefined);
}

let ctx: AudioContext | null = null;
let gainNode: GainNode | null = null;
const routed = new WeakSet<HTMLMediaElement>();

function chain(c: AudioContext): AudioNode {
  if (!gainNode) {
    gainNode = c.createGain();
    gainNode.gain.value = BOOST_GAIN[getVoiceBoost()];
    const limiter = c.createDynamicsCompressor();
    limiter.threshold.value = -9;
    limiter.knee.value = 6;
    limiter.ratio.value = 14;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.2;
    gainNode.connect(limiter);
    limiter.connect(c.destination);
  }
  return gainNode;
}

/** Build a boost + limiter chain inside another AudioContext (live calls). */
export function boostChain(c: AudioContext, gain = BOOST_GAIN[getVoiceBoost()]): AudioNode {
  const g = c.createGain();
  g.gain.value = gain;
  const limiter = c.createDynamicsCompressor();
  limiter.threshold.value = -9;
  limiter.knee.value = 6;
  limiter.ratio.value = 14;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.2;
  g.connect(limiter);
  limiter.connect(c.destination);
  return g;
}

/** Play an <audio> element on the loudspeaker with the voice boost. */
export async function playLoud(audio: HTMLAudioElement): Promise<void> {
  await toMediaSpeaker();
  const boost = BOOST_GAIN[getVoiceBoost()];
  if (boost > 1 && !routed.has(audio) && typeof AudioContext !== 'undefined') {
    try {
      ctx = ctx || new AudioContext();
      if (ctx.state !== 'running') await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 300))]);
      // Only route through Web Audio when it is actually running; otherwise
      // the element would play silently.
      if (ctx.state === 'running') {
        const src = ctx.createMediaElementSource(audio);
        src.connect(chain(ctx));
        routed.add(audio);
      }
    } catch {
      // Fall back to plain playback.
    }
  }
  audio.volume = 1;
  await audio.play();
}
