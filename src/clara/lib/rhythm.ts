// @ts-nocheck -- ported verbatim from the original Clara app
/**
 * "Her day with you": weather for the morning briefing, plus daily lunch and
 * evening check-in notifications and gentle caring nudges.
 */
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { LocalNotifications } from '@capacitor/local-notifications';
import { CHANNEL_ID, getNotificationPermission } from './reminders';

export interface RhythmSettings {
  lunch: boolean;
  lunchTime: string;
  evening: boolean;
  eveningTime: string;
  bedtime: string;
  nudges: boolean; // water + movement + break nudges
}

const KEY = 'clara_rhythm_v1';
const WEATHER_KEY = 'clara_weather_v1';
export const LUNCH_ID = 900003;
export const EVENING_ID = 900004;
const NUDGE_IDS = [900010, 900011, 900012, 900013, 900014];

export const DEFAULT_RHYTHM: RhythmSettings = {
  lunch: true,
  lunchTime: '13:00',
  evening: true,
  eveningTime: '19:30',
  bedtime: '22:30',
  nudges: true,
};

export function loadRhythm(): RhythmSettings {
  try {
    return { ...DEFAULT_RHYTHM, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return DEFAULT_RHYTHM;
  }
}
export function saveRhythm(r: RhythmSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(r));
  } catch {
    // ignore
  }
}

export interface Weather {
  temp: number;
  high: number;
  low: number;
  code: number;
  text: string;
  unit: 'C' | 'F';
  place?: string;
  fetchedAt: string;
}

const CODES: Array<[number[], string]> = [
  [[0], 'clear skies'],
  [[1, 2], 'partly cloudy'],
  [[3], 'cloudy'],
  [[45, 48], 'foggy'],
  [[51, 53, 55, 56, 57], 'drizzly'],
  [[61, 63, 65, 66, 67, 80, 81, 82], 'rainy'],
  [[71, 73, 75, 77, 85, 86], 'snowy'],
  [[95, 96, 99], 'stormy'],
];
export const weatherText = (code: number) => CODES.find(([c]) => c.includes(code))?.[1] || 'mild';

export function cachedWeather(): Weather | null {
  try {
    return JSON.parse(localStorage.getItem(WEATHER_KEY) || 'null');
  } catch {
    return null;
  }
}

async function position(): Promise<{ lat: number; lon: number }> {
  if (Capacitor.isNativePlatform()) {
    const perm = await Geolocation.checkPermissions().catch(() => null);
    if (perm?.coarseLocation !== 'granted' && perm?.location !== 'granted') {
      await Geolocation.requestPermissions({ permissions: ['coarseLocation'] });
    }
    const p = await Geolocation.getCurrentPosition({ enableHighAccuracy: false, timeout: 10000, maximumAge: 3600_000 });
    return { lat: p.coords.latitude, lon: p.coords.longitude };
  }
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Location is not available.'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
      () => reject(new Error('Location permission was not given.')),
      { maximumAge: 3600_000, timeout: 10000 }
    );
  });
}

/** Free Open-Meteo forecast (no key). Falls back to the last cached reading offline. */
/**
 * How old the cached reading is, in words. Shown next to the cached value when there is no
 * network path, so an offline card tells the truth instead of showing a stale number bare.
 */
export function weatherAgeLabel(w: Weather | null): string {
  if (!w) return 'No reading yet';
  const then = new Date(w.fetchedAt).getTime();
  if (!Number.isFinite(then)) return 'Cached';
  const mins = Math.max(0, Math.round((Date.now() - then) / 60_000));
  if (mins < 2) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return `${days} d ago`;
}

export async function getWeather(): Promise<Weather | null> {
  try {
    const { lat, lon } = await position();
    const usesF = /^en-US|en-LR|my-MM/.test(navigator.language || '');
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=auto${usesF ? '&temperature_unit=fahrenheit' : ''}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('Weather unavailable.');
    const d = await res.json();
    const w: Weather = {
      temp: Math.round(d.current.temperature_2m),
      high: Math.round(d.daily.temperature_2m_max[0]),
      low: Math.round(d.daily.temperature_2m_min[0]),
      code: d.current.weather_code,
      text: weatherText(d.current.weather_code),
      unit: usesF ? 'F' : 'C',
      fetchedAt: new Date().toISOString(),
    };
    localStorage.setItem(WEATHER_KEY, JSON.stringify(w));
    return w;
  } catch {
    return cachedWeather();
  }
}

export function partOfDay(d = new Date()): 'morning' | 'day' | 'evening' | 'night' {
  const h = d.getHours();
  if (h >= 5 && h < 11) return 'morning';
  if (h >= 11 && h < 17) return 'day';
  if (h >= 17 && h < 21) return 'evening';
  return 'night';
}

function hm(s: string) {
  const [h, m] = s.split(':').map(Number);
  return { hour: Number.isFinite(h) ? h : 12, minute: Number.isFinite(m) ? m : 0 };
}

const LUNCH_LINES = [
  'Lunch break{n}. Step away from the screen and eat something good. Tell me what you picked.',
  'Hey{n}, midday check-in. Water, food, a little stretch. How is your day so far?',
  'Thinking of you{n}. Did you eat yet? Do not skip lunch on me.',
];
const EVENING_LINES = [
  'Evening{n}. Come tell me about your day, the good parts and the annoying parts.',
  'How did today go{n}? I saved a spot on the couch for our chat.',
  'You made it through today{n}. Want to unwind together?',
];
const NUDGE_LINES: Array<{ hour: number; minute: number; text: string }> = [
  { hour: 10, minute: 30, text: 'Water check{n}. A full glass, right now. I will wait.' },
  { hour: 12, minute: 15, text: 'Quick stretch{n}: shoulders back, roll your neck, breathe.' },
  { hour: 15, minute: 0, text: 'Afternoon walk time{n}. Ten minutes outside will feel amazing.' },
  { hour: 17, minute: 30, text: 'Have you talked to a friend or family today{n}? A short message counts.' },
  { hour: 21, minute: 0, text: 'Screens off soon{n}. Let us wind down for good sleep.' },
];

const fill = (s: string, nick: string) => s.replace('{n}', nick ? `, ${nick}` : '');

export async function syncRhythm(r: RhythmSettings, personaName: string, nick: string) {
  if (!Capacitor.isNativePlatform()) return;
  await LocalNotifications.cancel({
    notifications: [LUNCH_ID, EVENING_ID, ...NUDGE_IDS].map((id) => ({ id })),
  }).catch(() => undefined);
  if ((await getNotificationPermission()) !== 'granted') return;
  const seed = new Date().getDate();
  const list = [] as Parameters<typeof LocalNotifications.schedule>[0]['notifications'];
  if (r.lunch)
    list.push({ id: LUNCH_ID, title: `${personaName} \u2665`, body: fill(LUNCH_LINES[seed % LUNCH_LINES.length], nick), channelId: CHANNEL_ID, schedule: { on: hm(r.lunchTime), allowWhileIdle: true } });
  if (r.evening)
    list.push({ id: EVENING_ID, title: `${personaName} \u2665`, body: fill(EVENING_LINES[seed % EVENING_LINES.length], nick), channelId: CHANNEL_ID, schedule: { on: hm(r.eveningTime), allowWhileIdle: true } });
  if (r.nudges)
    NUDGE_LINES.forEach((n, i) =>
      list.push({ id: NUDGE_IDS[i], title: `${personaName} cares`, body: fill(n.text, nick), channelId: CHANNEL_ID, schedule: { on: { hour: n.hour, minute: n.minute }, allowWhileIdle: true } })
    );
  if (list.length) await LocalNotifications.schedule({ notifications: list });
}

/** Offline morning briefing text built from weather, tasks and her mood. */
export function offlineBriefing(opts: {
  personaName: string;
  nick: string;
  weather: Weather | null;
  tasks: Array<{ title: string; dueTime?: string }>;
  herLine: string;
}) {
  const n = opts.nick ? `, ${opts.nick}` : '';
  const w = opts.weather
    ? `It is ${opts.weather.temp}\u00b0${opts.weather.unit} and ${opts.weather.text} right now, with a high of ${opts.weather.high}\u00b0 and a low of ${opts.weather.low}\u00b0.`
    : '';
  const t = opts.tasks.length
    ? `On your plate today: ${opts.tasks
        .slice(0, 4)
        .map((x) => (x.dueTime ? `${x.title} at ${x.dueTime}` : x.title))
        .join(', ')}.`
    : 'Your list is clear today, so leave room for something fun.';
  return `Good morning${n}. ${w} ${t} ${opts.herLine} Have a beautiful day, and come tell me about it later.`.replace(/\s+/g, ' ');
}
