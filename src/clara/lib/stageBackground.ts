// @ts-nocheck -- ported verbatim from the original Clara app
/**
 * Living Stage / voice-call background selection (reference design:
 * Background & Ambience sheet). Featured scenes are bundled media only —
 * no downloads. A user import is stored by customLooks (IndexedDB) and
 * referenced here by its `custom:<n>` id, so the choice persists in
 * localStorage while the file itself never leaves the device.
 */
import { useEffect, useState } from 'react';
import {
  CANDLELIT_ROOM_POSTER,
  DANCING_TOGETHER_POSTER,
  LIVING_STAGE_POSTER,
} from './scenePosters';

export interface StageBackground {
  id: string;
  label: string;
  poster: string;
  video?: string;
  localOnly?: boolean;
}

const BASE = (import.meta as ImportMeta & { env: Record<string, string> }).env.BASE_URL || '/';

// Featured posters are the candlelit scenes made from Sameh's own
// personal photos (2026-12-29, at his request): Sameh with Sofey.
// They are poster-only on purpose — a looping clip fading over them
// would hide the scene he asked for.
export const FEATURED_BACKGROUNDS: StageBackground[] = [
  {
    id: 'living-stage',
    label: 'Living Stage',
    poster: LIVING_STAGE_POSTER,
  },
  {
    id: 'dancing-together',
    label: 'Dancing Together',
    poster: DANCING_TOGETHER_POSTER,
  },
  {
    id: 'candlelit-room',
    label: 'Candlelit Room',
    poster: CANDLELIT_ROOM_POSTER,
  },
  {
    id: 'starlit-sky',
    label: 'Starlit Sky',
    poster: `${BASE}looks/sofia/poster.jpg`,
    video: `${BASE}looks/sofia/calm.mp4`,
  },
];

export const DEFAULT_BACKGROUND_ID = 'living-stage';
export const BACKGROUND_KEY = 'sofey_stage_background_v1';
export const BACKGROUND_EVENT = 'sofey-stage-background';

export function isValidBackgroundId(id: unknown): id is string {
  return (
    typeof id === 'string' &&
    (FEATURED_BACKGROUNDS.some((b) => b.id === id) || /^custom:\d+$/.test(id))
  );
}

export function loadBackgroundId(storage: Pick<Storage, 'getItem'> | undefined = safeStorage()): string {
  try {
    const raw = storage?.getItem(BACKGROUND_KEY);
    return isValidBackgroundId(raw) ? raw : DEFAULT_BACKGROUND_ID;
  } catch {
    return DEFAULT_BACKGROUND_ID;
  }
}

export function saveBackgroundId(
  id: string,
  storage: Pick<Storage, 'setItem'> | undefined = safeStorage(),
): string {
  const next = isValidBackgroundId(id) ? id : DEFAULT_BACKGROUND_ID;
  try {
    storage?.setItem(BACKGROUND_KEY, next);
  } catch {
    /* storage unavailable: selection still applies this session via the event */
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(BACKGROUND_EVENT, { detail: next }));
  }
  return next;
}

export function featuredBackground(id: string): StageBackground {
  return FEATURED_BACKGROUNDS.find((b) => b.id === id) || FEATURED_BACKGROUNDS[0];
}

export function backgroundLabel(id: string, customName?: string): string {
  if (id.startsWith('custom:')) return customName || 'My Video';
  return featuredBackground(id).label;
}

function safeStorage(): Storage | undefined {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : undefined;
  } catch {
    return undefined;
  }
}

/** Current background id, kept in sync across stage, call and sheet. */
export function useStageBackgroundId(): string {
  const [id, setId] = useState<string>(() => loadBackgroundId());
  useEffect(() => {
    const onChange = (e: Event) => {
      const next = (e as CustomEvent<string>).detail;
      setId(isValidBackgroundId(next) ? next : loadBackgroundId());
    };
    window.addEventListener(BACKGROUND_EVENT, onChange);
    return () => window.removeEventListener(BACKGROUND_EVENT, onChange);
  }, []);
  return id;
}
