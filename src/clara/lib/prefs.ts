/**
 * Persistent preference store (P2.6): small key-value memory that lives
 * OUTSIDE the chat window, so standing preferences (language, what to call
 * him, girlfriend mode, schedule) survive long conversations and restarts.
 *
 * Every save fires PREFS_CHANGED_EVENT so the UI can show the
 * "Memory updated: ..." pill, which he can inspect or undo.
 */

export interface PrefEntry {
  key: string;
  value: string;
  /** Short human label shown in the "Memory updated" pill, e.g. 'call you "Sameh"'. */
  label: string;
  savedAt: string;
}

const KEY = 'sofey_prefs_v1';
export const PREFS_CHANGED_EVENT = 'sofey-prefs-changed';

export interface PrefsChangeDetail {
  entry: PrefEntry | null;
  deletedKey?: string;
}

export function loadPrefs(): Record<string, PrefEntry> {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}') as Record<string, PrefEntry>;
  } catch {
    return {};
  }
}

function savePrefs(prefs: Record<string, PrefEntry>) {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // storage full; keep in memory only
  }
}

function notify(detail: PrefsChangeDetail) {
  try {
    window.dispatchEvent(new CustomEvent<PrefsChangeDetail>(PREFS_CHANGED_EVENT, { detail }));
  } catch {
    // non-DOM environment
  }
}

export function getPref(key: string): PrefEntry | undefined {
  return loadPrefs()[key];
}

export function setPref(key: string, value: string, label?: string): PrefEntry {
  const entry: PrefEntry = {
    key,
    value,
    label: label || `${key}: ${value}`,
    savedAt: new Date().toISOString(),
  };
  const prefs = loadPrefs();
  prefs[key] = entry;
  savePrefs(prefs);
  notify({ entry });
  return entry;
}

export function deletePref(key: string): void {
  const prefs = loadPrefs();
  if (!(key in prefs)) return;
  delete prefs[key];
  savePrefs(prefs);
  notify({ entry: null, deletedKey: key });
}

/** Well-known keys. */
export const PREF_KEYS = {
  language: 'language',
  nickname: 'nickname',
  girlfriendMode: 'girlfriend_mode',
  schedule: 'schedule',
} as const;

/** Seeds the store once per install; never overwrites an existing value. */
export function seedDefaultPrefs(): void {
  const prefs = loadPrefs();
  if (prefs[PREF_KEYS.language]) return;
  const lang = (navigator.language || 'en-US').toLowerCase();
  const language = lang.startsWith('ar') ? 'ar-EG' : lang.startsWith('fr') ? 'fr-FR' : 'en-US';
  const prefsWithLang = {
    ...prefs,
    [PREF_KEYS.language]: {
      key: PREF_KEYS.language,
      value: language,
      label: `language: ${language}`,
      savedAt: new Date().toISOString(),
    },
  };
  savePrefs(prefsWithLang);
}

/** Layer-3 prompt text: the persistent profile the model always sees. */
export function prefsPrompt(): string {
  const entries = Object.values(loadPrefs());
  if (!entries.length) return '';
  const lines = entries
    .slice(0, 20)
    .map((e) => `- ${e.label}`)
    .join('\n');
  return `Standing preferences (always respect these):\n${lines}`;
}

export interface LearnedPref {
  key: string;
  value: string;
  label: string;
}

/**
 * Picks explicit standing preferences out of something the user typed.
 * Deliberately conservative: only clear, literal requests are stored.
 */
export function learnPrefsFromText(rawText: string): LearnedPref[] {
  const text = rawText.trim().replace(/\s+/g, ' ');
  if (!text || text.length > 300) return [];
  const out: LearnedPref[] = [];

  // "call me Sameh" / "ناديني سامح"
  const callMe =
    /^(?:please\s+)?call me\s+([\p{L}][\p{L} .'-]{1,40})[.!]?$/iu.exec(text) ||
    /^(?:ناديني|نادِني|قول(?:ي)? لي)\s+([\p{L}][\p{L} .'-]{1,40})[.!؟]?$/u.exec(text);
  if (callMe) {
    const name = (callMe[1] ?? '').trim();
    out.push({ key: PREF_KEYS.nickname, value: name, label: `call you "${name}"` });
  }

  // "from now on ..." / "always ..." standing rules (kept short and literal).
  const rule =
    /^(?:from now on,?|always)\s+(.{5,160})[.]?$/i.exec(text) ||
    /^(?:من دلوقتي|دايما[ء]?|على طول)\s+(.{5,160})[.!؟]?$/u.exec(text);
  if (rule) {
    const value = (rule[1] ?? '').trim();
    const slug = value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').slice(0, 4).join('-');
    out.push({ key: `standing_rule.${slug || Date.now()}`, value, label: `standing rule: ${value}` });
  }

  // "my schedule is ..." / "مواعيدي ..."
  const schedule =
    /^my (?:daily )?(?:schedule|routine) is\s+(.{5,200})[.]?$/i.exec(text) ||
    /^(?:مواعيدي|جدولي)\s+(.{5,200})[.!؟]?$/u.exec(text);
  if (schedule) {
    const value = (schedule[1] ?? '').trim();
    out.push({ key: PREF_KEYS.schedule, value, label: `your schedule: ${value}` });
  }

  return out;
}
