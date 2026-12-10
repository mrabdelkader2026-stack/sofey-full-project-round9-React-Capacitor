// @ts-nocheck -- ported verbatim from the original Clara app
/**
 * Real reminder notifications. On Android they use Capacitor Local
 * Notifications (fire even when the app is closed); in a browser they fall
 * back to the Notification API while the tab is open.
 */
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { PartnerSettings, TaskItem } from '../types';
import { MORNING_LINES, NIGHT_LINES, fillName, sweetReminderText } from './partner';

export const CHANNEL_ID = 'clara-reminders';
const MORNING_ID = 900001;
const NIGHT_ID = 900002;
const isNative = () => Capacitor.isNativePlatform();
const webTimers = new Map<number, number>();

export type NotificationPermission = 'granted' | 'denied' | 'prompt' | 'unsupported';

/** Stable 31-bit positive id per task (Android requires a Java int). */
export function notificationId(taskId: string): number {
  let h = 0;
  for (let i = 0; i < taskId.length; i++) h = (Math.imul(31, h) + taskId.charCodeAt(i)) | 0;
  return (Math.abs(h) % 800000) + 1000;
}

export function reminderDate(task: TaskItem): Date | null {
  if (!task.dueDate) return null;
  const time = task.dueTime || '09:00';
  const d = new Date(`${task.dueDate}T${time}:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function getNotificationPermission(): Promise<NotificationPermission> {
  if (isNative()) {
    const p = await LocalNotifications.checkPermissions();
    return p.display === 'granted' ? 'granted' : p.display === 'denied' ? 'denied' : 'prompt';
  }
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission === 'default' ? 'prompt' : (Notification.permission as NotificationPermission);
}

export async function requestNotificationPermission(): Promise<NotificationPermission> {
  if (isNative()) {
    const p = await LocalNotifications.requestPermissions();
    try {
      await LocalNotifications.createChannel({
        id: CHANNEL_ID,
        name: 'Reminders',
        description: 'Task reminders and check-ins from your companion',
        importance: 4,
        visibility: 1,
        vibration: true,
      });
    } catch {
      // channel already exists
    }
    return p.display === 'granted' ? 'granted' : 'denied';
  }
  if (typeof Notification === 'undefined') return 'unsupported';
  const result = await Notification.requestPermission();
  return result === 'default' ? 'prompt' : (result as NotificationPermission);
}

interface SyncOptions {
  personaName: string;
  girlfriend: boolean;
  partner: PartnerSettings;
}

function buildContent(task: TaskItem, opts: SyncOptions) {
  const id = notificationId(task.id);
  const sweet = opts.girlfriend && opts.partner.sweetReminders;
  return {
    id,
    title: sweet ? `${opts.personaName} \u2665` : `Reminder from ${opts.personaName}`,
    body: sweet ? sweetReminderText(task.title, opts.partner, id) : task.title,
  };
}

/**
 * Reconciles scheduled notifications with the task list: every open task or
 * reminder that has a future due date/time gets exactly one notification.
 */
export async function syncReminderNotifications(tasks: TaskItem[], opts: SyncOptions): Promise<number> {
  const now = Date.now();
  const due = tasks
    .filter((t) => !t.completed && (t.isReminder || t.dueTime))
    .map((t) => ({ task: t, at: reminderDate(t) }))
    .filter((x): x is { task: TaskItem; at: Date } => Boolean(x.at) && x.at!.getTime() > now + 5000)
    .slice(0, 60); // Android caps pending alarms per app

  if ((await getNotificationPermission()) !== 'granted') return 0;

  if (isNative()) {
    const pending = await LocalNotifications.getPending();
    // Task reminders use ids below 900000; daily check-ins, rhythm, nudges and anniversaries use 900000+.
    const ours = pending.notifications.filter((n) => n.id < 900000);
    if (ours.length) {
      await LocalNotifications.cancel({ notifications: ours.map((n) => ({ id: n.id })) });
    }
    if (due.length) {
      await LocalNotifications.schedule({
        notifications: due.map(({ task, at }) => ({
          ...buildContent(task, opts),
          channelId: CHANNEL_ID,
          schedule: { at, allowWhileIdle: true },
          extra: { taskId: task.id },
        })),
      });
    }
    return due.length;
  }

  // Browser fallback: timers for the next 24 hours while the page is open.
  webTimers.forEach((t) => clearTimeout(t));
  webTimers.clear();
  for (const { task, at } of due) {
    const delay = at.getTime() - now;
    if (delay > 24 * 3600 * 1000) continue;
    const content = buildContent(task, opts);
    webTimers.set(
      content.id,
      window.setTimeout(() => {
        try {
          new Notification(content.title, { body: content.body, tag: task.id });
        } catch {
          // notifications blocked
        }
      }, delay)
    );
  }
  return due.length;
}

function parseTime(hhmm: string): { hour: number; minute: number } {
  const [h, m] = hhmm.split(':').map(Number);
  return { hour: Number.isFinite(h) ? h : 8, minute: Number.isFinite(m) ? m : 0 };
}

/** Daily good-morning / goodnight check-ins (native only). */
export async function syncDailyCheckIns(partner: PartnerSettings, personaName: string, enabled: boolean) {
  if (!isNative()) return;
  await LocalNotifications.cancel({ notifications: [{ id: MORNING_ID }, { id: NIGHT_ID }] }).catch(() => undefined);
  if (!enabled || !partner.dailyCheckIns) return;
  if ((await getNotificationPermission()) !== 'granted') return;
  const seed = new Date().getDate();
  await LocalNotifications.schedule({
    notifications: [
      {
        id: MORNING_ID,
        title: `${personaName} \u2665`,
        body: fillName(MORNING_LINES[seed % MORNING_LINES.length], partner, seed),
        channelId: CHANNEL_ID,
        schedule: { on: parseTime(partner.morningTime), allowWhileIdle: true },
      },
      {
        id: NIGHT_ID,
        title: `${personaName} \u2665`,
        body: fillName(NIGHT_LINES[seed % NIGHT_LINES.length], partner, seed + 1),
        channelId: CHANNEL_ID,
        schedule: { on: parseTime(partner.nightTime), allowWhileIdle: true },
      },
    ],
  });
}
