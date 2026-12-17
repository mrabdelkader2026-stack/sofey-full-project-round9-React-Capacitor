// @ts-nocheck -- ported verbatim from the original Clara app
/**
 * Animated looks and facial expressions.
 *
 * A "look" is one woman's set of short looping video clips, one per
 * expression (cut from the user's videos into seamless forward-and-back
 * loops, see public/looks/). Her expression changes with her mood of the day,
 * the time, and what is being said in the conversation.
 */
import { useEffect, useState } from 'react';
import { herMoodToday } from './bond';
import { customClipUrl } from './customClips';
import { EXPRESSION_SLOT, IDLE_STILL } from './sofeyMedia';

export type Expression =
  | 'idle'
  | 'calm'
  | 'happy'
  | 'joyful'
  | 'shy'
  | 'playful'
  | 'thinking'
  | 'affectionate'
  | 'caring'
  | 'flirty'
  | 'sleepy';

export interface Look {
  id: string;
  name: string;
  vibe: string;
  /** Expressions that have their own clip; the rest fall back (see FALLBACK). */
  clips: Expression[];
}

// Only list animated looks whose complete media set is bundled in the app.
// Additional looks can be added here when their own clips and poster are included.
export const LOOKS: Look[] = [
  // The one bundled set: the sixteen files he approved, one picture or clip for
  // each gesture (see lib/sofeyMedia.ts). Every expression has its own slot, so
  // nothing falls back to a neighbouring face any more.
  {
    id: 'sofey',
    name: 'Sofey',
    vibe: 'Warm, expressive, yours',
    clips: ['idle', 'calm', 'happy', 'joyful', 'shy', 'playful', 'thinking', 'affectionate', 'caring', 'flirty', 'sleepy'],
  },
];

/** Which clip to use when a look has no clip for an expression. */
const FALLBACK: Record<Expression, Expression[]> = {
  idle: ['idle'],
  calm: ['calm', 'thinking', 'idle'],
  happy: ['happy', 'joyful', 'affectionate', 'idle'],
  joyful: ['joyful', 'happy', 'playful', 'idle'],
  shy: ['shy', 'affectionate', 'happy', 'idle'],
  playful: ['playful', 'happy', 'joyful', 'idle'],
  thinking: ['thinking', 'calm', 'idle'],
  affectionate: ['affectionate', 'shy', 'happy', 'idle'],
  caring: ['calm', 'thinking', 'affectionate', 'idle'],
  flirty: ['playful', 'shy', 'affectionate', 'happy', 'idle'],
  sleepy: ['calm', 'thinking', 'idle'],
};

export const EXPRESSION_LABEL: Record<Expression, string> = {
  idle: 'Relaxed',
  calm: 'Listening',
  happy: 'Happy',
  joyful: 'Laughing',
  shy: 'Shy',
  playful: 'Playful',
  thinking: 'Thinking',
  affectionate: 'Loving',
  caring: 'Caring',
  flirty: 'Flirty',
  sleepy: 'Sleepy',
};

/** Overlay effects and playback speed per expression (on top of the clip). */
export const EXPRESSION_FX: Record<Expression, { rate: number; blush?: boolean; hearts?: boolean; sparkle?: boolean; tint?: string; dim?: boolean }> = {
  idle: { rate: 1 },
  calm: { rate: 0.9 },
  happy: { rate: 1 },
  joyful: { rate: 1.05, sparkle: true },
  shy: { rate: 0.95, blush: true },
  playful: { rate: 1.1 },
  thinking: { rate: 0.85 },
  affectionate: { rate: 0.95, blush: true, hearts: true },
  caring: { rate: 0.8, tint: 'rgba(96,165,250,0.16)' },
  flirty: { rate: 0.92, blush: true, hearts: true, tint: 'rgba(225,29,72,0.12)' },
  sleepy: { rate: 0.7, dim: true, tint: 'rgba(67,56,202,0.2)' },
};

const BASE = (import.meta as ImportMeta & { env: Record<string, string> }).env.BASE_URL || '/';
export function clipUrl(lookId: string, expr: Expression): string {
  // A clip he added from the phone always wins over the bundled one.
  const custom = customClipUrl(`expression:${expr}`);
  if (custom) return custom;
  return EXPRESSION_SLOT[expr].src;
}
export function posterUrl(_lookId: string): string {
  return IDLE_STILL;
}

/* ------------------------------ chosen look ------------------------------ */

const LOOK_KEY = 'clara_look_v1';
const LOOK_MIGRATED_KEY = 'clara_look_v2_migrated';
const lookListeners = new Set<() => void>();

/**
 * 'sofey' is the approved bundled set, 'photo' is the still portrait (his own
 * upload, or one of the other faces), 'custom:<n>' is one of his own looks.
 */
export function getLookId(): string {
  try {
    const stored = localStorage.getItem(LOOK_KEY);
    // One-time move to the bundled set. Before this, 'photo' was the default
    // still and 'sofia' named clips that no longer ship; both now mean the
    // approved set. The flag matters: after this he can pick a still on purpose.
    if (!localStorage.getItem(LOOK_MIGRATED_KEY)) {
      localStorage.setItem(LOOK_MIGRATED_KEY, '1');
      if (!stored || stored === 'photo' || stored === 'sofia') {
        localStorage.setItem(LOOK_KEY, 'sofey');
        return 'sofey';
      }
    }
    return stored || 'sofey';
  } catch {
    return 'sofey';
  }
}
export function setLookId(id: string) {
  try {
    localStorage.setItem(LOOK_KEY, id);
  } catch {
    // Keep the current session usable if storage is unavailable.
  }
  lookListeners.forEach((fn) => fn());
}
export function useLookId(): string {
  const [id, setId] = useState(getLookId);
  useEffect(() => {
    const fn = () => setId(getLookId());
    lookListeners.add(fn);
    return () => {
      lookListeners.delete(fn);
    };
  }, []);
  return id;
}
export function isVideoLook(id: string) {
  return LOOKS.some((l) => l.id === id);
}

/* ------------------------------- expression ------------------------------- */

let reaction: { expr: Expression; until: number } | null = null;
let pinned: Expression | null = null; // chosen by the user in the picker
let speakingNow = false;
const exprListeners = new Set<() => void>();
const notify = () => exprListeners.forEach((fn) => fn());

/**
 * Which clip each of her four moods plays. He picks these in Persona, so the
 * mapping lives in storage rather than in code; anything unset falls back to
 * MOOD_TO_EXPR below.
 */
const MOOD_CLIPS_KEY = 'clara_mood_clips_v1';
export function loadMoodClips(): Record<string, Expression> {
  try {
    const raw = localStorage.getItem(MOOD_CLIPS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, Expression>) : {};
  } catch {
    return {};
  }
}
export function setMoodClip(mood: string, expr: Expression | null) {
  const map = loadMoodClips();
  if (expr) map[mood] = expr;
  else delete map[mood];
  try {
    localStorage.setItem(MOOD_CLIPS_KEY, JSON.stringify(map));
  } catch {
    /* storage unavailable */
  }
}

const MOOD_TO_EXPR: Record<string, Expression> = {
  Cheerful: 'happy',
  Dreamy: 'calm',
  Playful: 'playful',
  Cozy: 'calm',
  Curious: 'thinking',
  Affectionate: 'affectionate',
  Energetic: 'joyful',
};

/** Her resting expression: from her mood of the day, and sleepy late at night. */
export function baseExpression(d = new Date()): Expression {
  const h = d.getHours();
  if (h >= 23 || h < 5) return 'sleepy';
  const mood = herMoodToday(d).mood;
  const chosen = loadMoodClips()[mood];
  if (chosen) return chosen;
  return MOOD_TO_EXPR[mood] || 'idle';
}

export function currentExpression(): Expression {
  if (pinned) return pinned;
  if (reaction && reaction.until > Date.now()) return reaction.expr;
  if (speakingNow) return baseExpression() === 'sleepy' ? 'calm' : 'happy';
  return baseExpression();
}

/**
 * Her gesture on the home stage right now: the reaction a message just caused,
 * or idle. Idle is the breathing loop, so at rest the heart breathes; a message
 * that makes her smile shows the picture approved for that gesture.
 */
export function restingExpression(): Expression {
  if (reaction && reaction.until > Date.now()) return reaction.expr;
  return 'idle';
}

export function useRestingExpression(): Expression {
  const [e, setE] = useState<Expression>(restingExpression);
  useEffect(() => {
    const fn = () => setE(restingExpression());
    exprListeners.add(fn);
    return () => {
      exprListeners.delete(fn);
    };
  }, []);
  return e;
}

/** Show an expression for a while (a reaction), then drift back to her mood. */
export function react(expr: Expression | null | undefined, ms = 8000) {
  if (!expr) return;
  reaction = { expr, until: Date.now() + ms };
  notify();
  window.setTimeout(notify, ms + 50);
}

export function pinExpression(expr: Expression | null) {
  pinned = expr;
  notify();
}
export function pinnedExpression() {
  return pinned;
}

export function setSpeaking(on: boolean) {
  if (speakingNow === on) return;
  speakingNow = on;
  notify();
}

export function useExpression(): Expression {
  const [e, setE] = useState<Expression>(currentExpression);
  useEffect(() => {
    const fn = () => setE(currentExpression());
    exprListeners.add(fn);
    const t = window.setInterval(fn, 60_000);
    return () => {
      exprListeners.delete(fn);
      clearInterval(t);
    };
  }, []);
  return e;
}

/** Reads a message and picks the face she would make. */
export function expressionFor(text: string, who: 'user' | 'her'): Expression | null {
  const t = text.toLowerCase();
  if (/\b(ha){2,}|\blol\b|\blmao\b|😂|🤣|funny|hilarious|\bjoke\b|giggl|laugh/.test(t)) return 'joyful';
  if (/love you|miss(ed)? you|\bkiss|\bhug|❤|<3|\badore|my love|sweetheart/.test(t)) return who === 'user' ? 'shy' : 'affectionate';
  if (/beautiful|pretty|\bcute\b|gorgeous|\bhot\b|sexy|stunning|lovely|cutie|adorable/.test(t)) return 'shy';
  if (/\b(sad|lonely|tired|exhausted|stressed|upset|cry|crying|hurt|anxious|sick|depressed)\b|bad day|rough day/.test(t)) return 'caring';
  if (/good ?night|sleepy|going to (bed|sleep)|sweet dreams/.test(t)) return 'sleepy';
  if (/flirt|seduc|sexy|kiss me|\bsultry|romantic/.test(t) && who === 'her') return 'flirty';
  if (/\bwink|\btease|flirt|naughty|\bdare\b|cheeky|mischie/.test(t)) return 'playful';
  if (/\b(great|awesome|amazing|yay|congrat\w*|i won|good news|promoted|excited|wonderful)\b/.test(t)) return 'happy';
  if (who === 'user' && /\?\s*$|^(why|how|what|when|where|who|can you|could you)\b/.test(t)) return 'thinking';
  return null;
}

/* ---------------------------------- intro --------------------------------- */

const INTRO_KEY = 'clara_intro_v1';
export function introEnabled(): boolean {
  try {
    return localStorage.getItem(INTRO_KEY) !== 'off';
  } catch {
    return true;
  }
}
export function setIntroEnabled(on: boolean) {
  localStorage.setItem(INTRO_KEY, on ? 'on' : 'off');
}
