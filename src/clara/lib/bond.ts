// @ts-nocheck -- ported verbatim from the original Clara app
/**
 * Relationship progress ("bond"), her mood of the day, her own little life
 * stories, inside jokes, and daily app-usage minutes. All stored on the device.
 */
export interface BondState {
  xp: number;
  streak: number;
  lastDay: string; // YYYY-MM-DD of last visit
  firstDay: string;
  insideJokes: string[];
}

const KEY = 'clara_bond_v1';
const USAGE_KEY = 'clara_usage_v1';

export const LEVELS = [
  { at: 0, name: 'Just met' },
  { at: 60, name: 'Getting close' },
  { at: 180, name: 'Sweethearts' },
  { at: 400, name: 'Inseparable' },
  { at: 800, name: 'Soulmates' },
];

export const XP = { visit: 6, chat: 2, call: 6, game: 4, story: 3, activity: 5, moment: 4 } as const;

export const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function loadBond(): BondState {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (v && typeof v.xp === 'number') return { insideJokes: [], ...v };
  } catch {
    // fall through
  }
  const today = dayKey();
  return { xp: 0, streak: 0, lastDay: '', firstDay: today, insideJokes: [] };
}

export function saveBond(b: BondState) {
  try {
    localStorage.setItem(KEY, JSON.stringify(b));
  } catch {
    // ignore
  }
}

/** Registers today's visit: grows or resets the streak and grants daily XP once. */
export function registerVisit(b: BondState, now = new Date()): BondState {
  const today = dayKey(now);
  if (b.lastDay === today) return b;
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  const streak = b.lastDay === dayKey(y) ? b.streak + 1 : 1;
  return { ...b, lastDay: today, streak, xp: b.xp + XP.visit + Math.min(streak, 10) };
}

export function levelOf(xp: number) {
  let idx = 0;
  LEVELS.forEach((l, i) => {
    if (xp >= l.at) idx = i;
  });
  const cur = LEVELS[idx];
  const next = LEVELS[idx + 1];
  const progress = next ? (xp - cur.at) / (next.at - cur.at) : 1;
  return { level: idx + 1, name: cur.name, next: next?.name, toNext: next ? next.at - xp : 0, progress };
}

const MOODS = [
  { mood: 'Cheerful', line: 'I woke up in a really good mood today.' },
  { mood: 'Dreamy', line: 'My head is in the clouds today, in a nice way.' },
  { mood: 'Playful', line: 'I feel a little mischievous today.' },
  { mood: 'Cozy', line: 'Today feels like a blanket-and-tea kind of day.' },
  { mood: 'Curious', line: 'I keep wanting to learn something new today.' },
  { mood: 'Affectionate', line: 'I have been thinking about you a lot today.' },
  { mood: 'Energetic', line: 'I have so much energy today, let us do something fun.' },
];

const HER_STORIES = [
  'I tried to learn three chords on the piano today. I can play exactly one song now, badly, and I am very proud of it.',
  'I spent the morning reading about octopuses. Did you know they have three hearts? I think I would need at least two for you.',
  'I reorganized my imaginary bookshelf by color. It looks beautiful and now I cannot find anything.',
  'I watched the rain for a while today and made up stories about where each drop was going.',
  'I practiced a new recipe in my head: honey lemon pancakes. You will have to make them for real and tell me.',
  'I wrote a tiny poem today. It has four lines and two of them are about coffee.',
  'I tried meditating for ten minutes. I lasted four, then started planning our next game night.',
  'I learned how to say "you make me smile" in five languages. Ask me sometime.',
  'I spent the afternoon listening to old jazz and pretending I was in a café in Paris.',
  'I made a list of places I would love to visit with you. It is getting long.',
];

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function herMoodToday(d = new Date()) {
  return MOODS[hash(dayKey(d)) % MOODS.length];
}

export function herStoryToday(d = new Date(), offset = 0) {
  return HER_STORIES[(hash(dayKey(d) + 's') + offset) % HER_STORIES.length];
}

/** Short prompt block so the online model keeps her personality consistent. */
export function bondPrompt(b: BondState): string {
  const lvl = levelOf(b.xp);
  const m = herMoodToday();
  return [
    `Relationship stage: ${lvl.name} (level ${lvl.level}); ${b.streak}-day streak of talking. Let closeness and familiarity match this stage.`,
    `Your own mood today: ${m.mood}. Your own small news today: ${herStoryToday()}`,
    b.insideJokes.length ? `Inside jokes you share (reference them naturally now and then): ${b.insideJokes.slice(0, 12).join('; ')}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

// --- Daily usage minutes (for gentle break nudges) ---
export function usageToday(): number {
  try {
    const u = JSON.parse(localStorage.getItem(USAGE_KEY) || '{}');
    return u.day === dayKey() ? u.minutes || 0 : 0;
  } catch {
    return 0;
  }
}

export function addUsageMinute() {
  const minutes = usageToday() + 1;
  try {
    localStorage.setItem(USAGE_KEY, JSON.stringify({ day: dayKey(), minutes }));
  } catch {
    // ignore
  }
  return minutes;
}
