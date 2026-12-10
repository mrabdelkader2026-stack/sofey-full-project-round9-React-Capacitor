/**
 * Device-side guard for optional online AI fallback. The user must enable online
 * fallback explicitly; it is OFF by default. The daily limit counts requests, not
 * provider tokens, and is a local safeguard rather than server-side enforcement.
 */
const KEY = 'clara_online_budget_v1';
export const DAILY_ONLINE_LIMIT = 8;
export const MIN_ONLINE_INTERVAL_MS = 30_000;
const FALLBACK_KEY = 'clara_online_fallback_enabled_v1';
export const ONLINE_FALLBACK_EVENT = 'clara-online-fallback-change';

export function isOnlineFallbackEnabled(): boolean {
  try {
    return localStorage.getItem(FALLBACK_KEY) === '1';
  } catch {
    return false;
  }
}

export function setOnlineFallbackEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(FALLBACK_KEY, enabled ? '1' : '0');
  } catch {
    // storage unavailable
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(ONLINE_FALLBACK_EVENT));
}

type Saved = { day: string; used: number; exhausted?: boolean; lastAt?: number };
const today = () => new Date().toISOString().slice(0, 10);

function load(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null') as Saved | null;
    if (s && s.day === today()) return s;
  } catch {
    // ignore
  }
  return { day: today(), used: 0 };
}
const save = (s: Saved) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // storage unavailable
  }
};

export function canUseOnline(): boolean {
  const s = load();
  return !s.exhausted && s.used < DAILY_ONLINE_LIMIT && (!s.lastAt || Date.now() - s.lastAt >= MIN_ONLINE_INTERVAL_MS);
}
export function noteOnlineUse() {
  const s = load();
  save({ ...s, used: s.used + 1, lastAt: Date.now() });
}
export function markBudgetUsedUp() {
  save({ ...load(), exhausted: true });
}
export function onlineCallsLeft(): number {
  const s = load();
  return s.exhausted ? 0 : Math.max(0, DAILY_ONLINE_LIMIT - s.used);
}
