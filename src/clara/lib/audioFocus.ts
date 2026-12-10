/**
 * audioFocus.ts — who owns the speaker and who owns the microphone.
 *
 * On a phone there is one microphone and one loudspeaker, and two things want
 * them at the same time while she talks: her voice (TextToSpeech, media stream)
 * and the recogniser listening for the user talking over her (barge-in).
 *
 * Android gives no way from JavaScript to request an AudioFocus change or to
 * select the voice-communication capture path; the native plugin does not
 * expose it. So the part that can be done honestly from here is the part that
 * actually decides whether the recogniser can hear the user at all:
 *
 *   while a barge-in probe is armed, her voice is DUCKED to 45% volume.
 *
 * That does two things: the user is louder than her in the mic signal, and the
 * echo of her own voice that reaches the recogniser is quieter, which is what
 * stops it transcribing her back to herself. When nothing is armed the volume
 * goes straight back to 1.
 *
 * The rest of the coexistence policy is in bargeIn.ts (open the probe only
 * while she speaks, close it before the next listening turn, and treat a
 * platform that refuses to start as "tap to interrupt only" instead of fighting
 * it). What this module cannot do, and does not claim: real Android audio focus
 * (AUDIOFOCUS_GAIN_TRANSIENT) or hardware echo cancellation. Those need native
 * code and a phone to test on.
 */

/** Her volume while the mic is open for barge-in. Quiet enough to talk over, loud enough to follow. */
export const DUCK_VOLUME = 0.45;

export const AUDIO_FOCUS_EVENT = 'sofey-audio-focus';

let arms = 0;
const listeners = new Set<() => void>();

function emit() {
  try {
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(AUDIO_FOCUS_EVENT));
  } catch {
    // no DOM (tests, native shell): the state is still correct
  }
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // a broken subscriber must not break audio
    }
  });
}

/**
 * Take the "mic is open while she speaks" claim. Returns an idempotent release,
 * so a probe that is stopped twice, or stopped after it already failed to
 * start, cannot leave her permanently quiet.
 */
export function armSpeakingDuck(): () => void {
  arms += 1;
  let released = false;
  if (arms === 1) emit();
  return () => {
    if (released) return;
    released = true;
    arms = Math.max(0, arms - 1);
    if (arms === 0) emit();
  };
}

/** The volume multiplier TTS must use right now. */
export function speechVolume(): number {
  return arms > 0 ? DUCK_VOLUME : 1;
}

export function isDucked(): boolean {
  return arms > 0;
}

export function onDuckChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Test hook: drop every claim (a hung call must never leave her quiet forever). */
export function resetAudioFocus(): void {
  if (arms === 0) return;
  arms = 0;
  emit();
}
