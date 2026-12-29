// @ts-nocheck -- ported verbatim from the original Clara app
/**
 * Daily routines from the reference design (Morning Chat 8:00, Evening
 * Relax 9:00, Learn Together weekly). Toggles persist in localStorage and,
 * on a native device with notification permission, schedule real local
 * notifications through the same channel as reminders/rhythm. On the web
 * (or without permission) the toggle is persisted only — never faked as
 * scheduled.
 */
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { CHANNEL_ID, getNotificationPermission } from './reminders';

export interface RoutineState {
  morning: boolean;
  evening: boolean;
  learn: boolean;
}

export const ROUTINES_KEY = 'sofey_routines_v1';
export const DEFAULT_ROUTINES: RoutineState = { morning: true, evening: true, learn: false };

export const ROUTINE_DEFS = [
  {
    id: 'morning' as const,
    title: 'Morning Chat',
    when: '8:00 AM · Daily',
    detail: 'Motivational talk & plan your day',
    notificationId: 900020,
    hour: 8,
    minute: 0,
    weekday: undefined as number | undefined,
    body: 'Good morning. Let us plan your day together.',
  },
  {
    id: 'evening' as const,
    title: 'Evening Relax',
    when: '9:00 PM · Daily',
    detail: 'Calm talk & cozy ambience',
    notificationId: 900021,
    hour: 21,
    minute: 0,
    weekday: undefined as number | undefined,
    body: 'Time to unwind. Come relax with Sofey.',
  },
  {
    id: 'learn' as const,
    title: 'Learn Together',
    when: 'Weekly · Mon',
    detail: 'New topics, fun facts, and games',
    notificationId: 900022,
    hour: 18,
    minute: 0,
    // Capacitor weekday: 1 = Sunday … 2 = Monday.
    weekday: 2 as number | undefined,
    body: 'Ready to learn something new together?',
  },
];

export function loadRoutines(storage: Pick<Storage, 'getItem'> | undefined = safeStorage()): RoutineState {
  try {
    const raw = storage?.getItem(ROUTINES_KEY);
    if (!raw) return { ...DEFAULT_ROUTINES };
    const parsed = JSON.parse(raw);
    return {
      morning: typeof parsed?.morning === 'boolean' ? parsed.morning : DEFAULT_ROUTINES.morning,
      evening: typeof parsed?.evening === 'boolean' ? parsed.evening : DEFAULT_ROUTINES.evening,
      learn: typeof parsed?.learn === 'boolean' ? parsed.learn : DEFAULT_ROUTINES.learn,
    };
  } catch {
    return { ...DEFAULT_ROUTINES };
  }
}

export function saveRoutines(
  state: RoutineState,
  storage: Pick<Storage, 'setItem'> | undefined = safeStorage(),
): RoutineState {
  try {
    storage?.setItem(ROUTINES_KEY, JSON.stringify(state));
  } catch {
    /* storage unavailable */
  }
  return state;
}

export function toggleRoutine(state: RoutineState, id: keyof RoutineState): RoutineState {
  return { ...state, [id]: !state[id] };
}

function safeStorage(): Storage | undefined {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Reconcile scheduled notifications with the toggles. Returns how many
 * routines are actually scheduled (0 on web / without permission).
 */
export async function syncRoutines(state: RoutineState, personaName = 'Sofey'): Promise<number> {
  if (!Capacitor.isNativePlatform()) return 0;
  await LocalNotifications.cancel({
    notifications: ROUTINE_DEFS.map((r) => ({ id: r.notificationId })),
  }).catch(() => undefined);
  if ((await getNotificationPermission()) !== 'granted') return 0;
  const list = ROUTINE_DEFS.filter((r) => state[r.id]).map((r) => ({
    id: r.notificationId,
    title: `${personaName} · ${r.title}`,
    body: r.body,
    channelId: CHANNEL_ID,
    schedule: {
      on: { hour: r.hour, minute: r.minute, ...(r.weekday ? { weekday: r.weekday } : {}) },
      allowWhileIdle: true,
    },
  }));
  if (!list.length) return 0;
  await LocalNotifications.schedule({ notifications: list });
  return list.length;
}
