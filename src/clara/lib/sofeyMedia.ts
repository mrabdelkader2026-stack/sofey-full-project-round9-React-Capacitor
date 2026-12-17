/**
 * Sofey's approved look: one picture or one motion clip for each gesture.
 *
 * He decided that a single uploaded photo must never be written across every
 * gesture, so the table below is the one place that says which file belongs to
 * which slot. Nothing here is picked at runtime and nothing falls back to a
 * neighbouring face: if a slot has no entry, that is a bug, not a guess.
 *
 * The sixteen files are the ones he approved (eight stills, seven five-second
 * clips, and the twelve-second idle breathing loop).
 */
import type { Expression } from './looks';

import idleStill from '../assets/media/idle.webp';
import calmStill from '../assets/media/calm.webp';
import happyStill from '../assets/media/happy.webp';
import joyfulStill from '../assets/media/joyful.webp';
import playfulStill from '../assets/media/playful.webp';
import thinkingStill from '../assets/media/thinking.webp';
import affectionateStill from '../assets/media/affectionate.webp';
import sleepyStill from '../assets/media/sleepy.webp';

import idleLoop from '../assets/media/idle-loop.mp4';
import callClip from '../assets/media/call.mp4';
import morningClip from '../assets/media/morning.mp4';
import dayClip from '../assets/media/day.mp4';
import eveningClip from '../assets/media/evening.mp4';
import nightClip from '../assets/media/night.mp4';
import caringClip from '../assets/media/caring.mp4';
import shyClip from '../assets/media/shy.mp4';

/** One slot of the approved set: a still picture or a looping clip. */
export interface Slot {
  kind: 'image' | 'video';
  src: string;
}

export type PartOfDay = 'morning' | 'day' | 'evening' | 'night';

const still = (src: string): Slot => ({ kind: 'image', src });
const clip = (src: string): Slot => ({ kind: 'video', src });

/** The still he approved for her idle face. Also the poster for the whole set. */
export const IDLE_STILL = idleStill;

/**
 * One slot per expression, exactly as approved:
 *   idle -> idle picture, and the idle loop is the breathing clip
 *   shy / caring / flirty -> their clips (flirty plays the day clip)
 */
export const EXPRESSION_SLOT: Record<Expression, Slot> = {
  idle: clip(idleLoop),
  calm: still(calmStill),
  happy: still(happyStill),
  joyful: still(joyfulStill),
  shy: clip(shyClip),
  playful: still(playfulStill),
  thinking: still(thinkingStill),
  affectionate: still(affectionateStill),
  caring: clip(caringClip),
  flirty: clip(dayClip),
  sleepy: still(sleepyStill),
};

/**
 * The still for an expression, for the small avatars (a 32 px header face has no
 * room for a video). Expressions that are clips use her idle picture.
 */
export function stillFor(expression: Expression): string {
  const slot = EXPRESSION_SLOT[expression];
  if (slot && slot.kind === 'image') return slot.src;
  return IDLE_STILL;
}

/** Her scene follows the part of the day, from the approved clips. */
export const PART_SLOT: Record<PartOfDay, Slot> = {
  morning: clip(morningClip),
  day: clip(dayClip),
  evening: clip(eveningClip),
  night: clip(nightClip),
};

/**
 * The home screen heart: her approved idle loop while she rests (EXPRESSION_SLOT.idle),
 * and the picture for whatever gesture a message just caused.
 */
export const HEART_REST_SLOT: Slot = EXPRESSION_SLOT.idle;

/** Both call screens play the call clip. */
export const CALL_SLOT: Slot = clip(callClip);
