// @ts-nocheck -- ported verbatim from the original Clara app
/**
 * Whether the ambient screen (her full-screen idle view) may open by itself:
 * after the welcome page and when the app has been idle. On by default, and
 * switchable in Settings.
 */
const KEY = 'clara_ambient_screensaver_v1';
export const AMBIENT_PREF_EVENT = 'clara-ambient-pref';

export function ambientEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
}

export function setAmbientEnabled(enabled: boolean) {
  try {
    localStorage.setItem(KEY, enabled ? '1' : '0');
  } catch {
    /* storage unavailable */
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(AMBIENT_PREF_EVENT));
}

/** Minutes of no interaction before the ambient screen takes over. */
export const AMBIENT_IDLE_MS = 120_000;
