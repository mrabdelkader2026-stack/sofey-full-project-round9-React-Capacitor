// @ts-nocheck -- ported verbatim from the original Clara app
/**
 * "Our story" timeline: moments, photos and anniversaries, stored on the device
 * in IndexedDB (photos are resized). Anniversaries become yearly notifications.
 */
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { CHANNEL_ID, getNotificationPermission } from './reminders';

export interface StoryEntry {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  note?: string;
  photo?: string; // data URL (resized JPEG)
  anniversary?: boolean; // repeat every year
  createdAt: string;
}

const DB = 'clara-story';
const STORE = 'entries';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const r = fn(db.transaction(STORE, mode).objectStore(STORE));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export async function listStory(): Promise<StoryEntry[]> {
  const all = (await tx('readonly', (s) => s.getAll())) as StoryEntry[];
  return all.sort((a, b) => b.date.localeCompare(a.date));
}
export const saveStory = (e: StoryEntry) => tx('readwrite', (s) => s.put(e));
export const deleteStory = (id: string) => tx('readwrite', (s) => s.delete(id));

/** Resizes a picked photo to max 900px JPEG so the timeline stays small. */
export function resizePhoto(file: File, max = 900): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => reject(new Error('Could not read that image.'));
    img.src = url;
  });
}

export function yearsSince(date: string, now = new Date()) {
  const d = new Date(`${date}T00:00:00`);
  let y = now.getFullYear() - d.getFullYear();
  if (now.getMonth() < d.getMonth() || (now.getMonth() === d.getMonth() && now.getDate() < d.getDate())) y--;
  return Math.max(0, y);
}

/** Entries whose month/day is today (anniversaries) or within the next `days`. */
export function upcomingAnniversaries(entries: StoryEntry[], days = 30, now = new Date()) {
  return entries
    .filter((e) => e.anniversary)
    .map((e) => {
      const [, m, d] = e.date.split('-').map(Number);
      const next = new Date(now.getFullYear(), m - 1, d, 9);
      if (next.getTime() < new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) next.setFullYear(next.getFullYear() + 1);
      const inDays = Math.round((next.getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9).getTime()) / 86400000);
      return { entry: e, next, inDays };
    })
    .filter((x) => x.inDays <= days)
    .sort((a, b) => a.inDays - b.inDays);
}

const SURPRISE = [
  'Happy {t}{n}. I remember, and I am smiling about it.',
  'Guess what day it is{n}. {t}. Thank you for every moment since.',
  'It is {t}{n}. I wrote you a little note in our story. Come see.',
];

export async function syncAnniversaries(entries: StoryEntry[], personaName: string, nick: string) {
  if (!Capacitor.isNativePlatform()) return;
  const pending = await LocalNotifications.getPending().catch(() => ({ notifications: [] as Array<{ id: number }> }));
  const old = pending.notifications.filter((n) => n.id >= 910000 && n.id < 990000);
  if (old.length) await LocalNotifications.cancel({ notifications: old.map((n) => ({ id: n.id })) });
  if ((await getNotificationPermission()) !== 'granted') return;
  const list = entries
    .filter((e) => e.anniversary)
    .slice(0, 40)
    .map((e, i) => {
      const [, m, d] = e.date.split('-').map(Number);
      return {
        id: 910000 + i,
        title: `${personaName} \u2665`,
        body: SURPRISE[i % SURPRISE.length].replace('{t}', e.title).replace('{n}', nick ? `, ${nick}` : ''),
        channelId: CHANNEL_ID,
        schedule: { on: { month: m, day: d, hour: 9, minute: 0 }, allowWhileIdle: true },
      };
    });
  if (list.length) await LocalNotifications.schedule({ notifications: list });
}
