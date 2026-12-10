// @ts-nocheck -- ported verbatim from the original Clara app
import { PartnerSettings } from '../types';

const KEY = 'clara_partner_v1';

export const DEFAULT_PARTNER: PartnerSettings = {
  userNickname: '',
  petNames: true,
  affection: 7,
  dailyCheckIns: false,
  morningTime: '08:00',
  nightTime: '22:30',
  sweetReminders: true,
};

export function loadPartnerSettings(): PartnerSettings {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...DEFAULT_PARTNER, ...JSON.parse(raw) } : DEFAULT_PARTNER;
  } catch {
    return DEFAULT_PARTNER;
  }
}

export function savePartnerSettings(settings: PartnerSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // storage full or unavailable
  }
}

const PET_NAMES = ['babe', 'love', 'sweetheart', 'handsome', 'darling'];

/** What she calls you: the nickname, a pet name, or nothing. */
export function callName(settings: PartnerSettings, seed = Date.now()): string {
  const nick = settings.userNickname.trim();
  if (nick && (!settings.petNames || seed % 2 === 0)) return nick;
  if (settings.petNames) return PET_NAMES[seed % PET_NAMES.length];
  return nick;
}

/** Affectionate wording for reminder notifications (offline, no AI call). */
export function sweetReminderText(title: string, settings: PartnerSettings, seed: number): string {
  const name = callName(settings, seed);
  const n = name ? `, ${name}` : '';
  const lines = [
    `Hey${n}, just a little nudge: ${title}. You've got this.`,
    `Don't forget${n}: ${title}. I'm proud of you for staying on top of things.`,
    `Reminder from me${n}: ${title}. Go get it done, then tell me how it went.`,
    `Psst${n}... it's time for "${title}". Thinking of you.`,
  ];
  return lines[Math.abs(seed) % lines.length];
}

export const MORNING_LINES = [
  'Good morning{n}. I hope today is kind to you. Drink some water and go be amazing.',
  'Rise and shine{n}. I am already rooting for you today.',
  'Morning{n}. Tell me one thing you are looking forward to today.',
];

export const NIGHT_LINES = [
  'Goodnight{n}. You did enough today. Rest well, I will be here tomorrow.',
  'Time to wind down{n}. Want me to read you a chapter before sleep?',
  'Sweet dreams{n}. Put the phone down soon and get some real rest.',
];

export function fillName(line: string, settings: PartnerSettings, seed: number): string {
  const name = callName(settings, seed);
  return line.replace('{n}', name ? `, ${name}` : '');
}
