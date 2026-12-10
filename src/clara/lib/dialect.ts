/**
 * P5.25 dialect controls: how Sofey talks.
 *  - warm-arabic:   Egyptian Arabic first (عامية مصرية)
 *  - mix:           natural AR-EN mix, the way young Egyptians text
 *  - clear-english: clear, simple English unless he writes Arabic
 * The choice steers the on-device model prompt, the phone's fallback voice
 * language, and is passed to the cloud voice/chat endpoints.
 */

export type Dialect = 'warm-arabic' | 'mix' | 'clear-english';

const KEY = 'sofey_dialect_v1';
export const DIALECT_EVENT = 'sofey-dialect-change';

export const DIALECTS: Array<{ id: Dialect; label: string; help: string }> = [
  { id: 'warm-arabic', label: 'Warm Arabic', help: 'Egyptian Arabic first - warm, everyday عامية.' },
  { id: 'mix', label: 'Natural Mix AR-EN', help: 'Mixes Arabic and English naturally, like real texting.' },
  { id: 'clear-english', label: 'Clear English', help: 'Clear, simple English unless you write in Arabic.' },
];

export function loadDialect(): Dialect {
  try {
    const raw = localStorage.getItem(KEY);
    return raw === 'warm-arabic' || raw === 'clear-english' ? raw : 'mix';
  } catch {
    return 'mix';
  }
}

export function saveDialect(dialect: Dialect): void {
  try {
    localStorage.setItem(KEY, dialect);
  } catch {
    // storage full; keep in memory only
  }
  try {
    window.dispatchEvent(new Event(DIALECT_EVENT));
  } catch {
    // non-DOM environment
  }
}

/** Prompt line for the on-device model (goes into the core identity layer). */
export function dialectPromptLine(dialect: Dialect): string {
  switch (dialect) {
    case 'warm-arabic':
      return 'When the user writes Arabic, reply in warm, natural Egyptian Arabic (عامية مصرية), not formal Modern Standard Arabic.';
    case 'clear-english':
      return 'Reply in clear, simple English unless the user writes in Arabic.';
    default:
      return 'When the user writes Arabic, a natural mix of Egyptian Arabic and English words is welcome, the way young Egyptians actually text.';
  }
}

/** Speech language for the phone's fallback voice. */
export function dialectSpeechLanguage(dialect: Dialect, fallback = navigator.language || 'en-US'): string {
  if (dialect === 'warm-arabic') return 'ar-EG';
  if (dialect === 'clear-english') return 'en-US';
  return fallback;
}
