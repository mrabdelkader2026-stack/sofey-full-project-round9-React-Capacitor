/**
 * The online guard, per provider.
 *
 * Sofey does not invent a quota. Where a provider publishes a free-plan limit,
 * that number is used and shown; where it does not (Google sets per-project
 * caps in AI Studio and no longer publishes a fixed table), Sofey follows the
 * provider's own 429 and its Retry-After header instead of guessing.
 *
 * Everything here is a local counter: it keeps his own phone from hammering a
 * free tier, and it is not enforcement on the provider's side.
 */

const FALLBACK_KEY = 'clara_online_fallback_enabled_v1';
export const ONLINE_FALLBACK_EVENT = 'clara-online-fallback-change';

const USAGE_KEY = 'sofey_provider_usage_v1';
const COOLDOWN_KEY = 'sofey_provider_cooldown_v1';

export interface PublishedLimit {
  perMinute?: number;
  perDay?: number;
  source: string;
}

/**
 * Only limits the provider actually publishes, with the date read.
 * Add a row here only after reading the provider's own rate-limit page.
 */
export const PUBLISHED_LIMITS: Record<string, PublishedLimit> = {
  groq: {
    perMinute: 30,
    perDay: 1000,
    source: 'Groq free plan, per model: 30 requests/minute and 1,000 requests/day (console.groq.com/docs/rate-limits, read 12 Dec 2026)',
  },
};

export function publishedLimit(kind: string): PublishedLimit | null {
  return PUBLISHED_LIMITS[kind] || null;
}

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

type DayRow = { used: number; lastAt: number; minuteStart: number; minuteUsed: number };
type Usage = Record<string, DayRow>;
type Cooldowns = Record<string, number>;

const today = () => new Date().toISOString().slice(0, 10);

function readMap<T>(key: string): { day: string; map: T } {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || 'null');
    if (raw && raw.day === today() && raw.map && typeof raw.map === 'object') return raw;
  } catch {
    // ignore
  }
  return { day: today(), map: {} as T };
}

function writeMap(key: string, map: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify({ day: today(), map }));
  } catch {
    // storage unavailable
  }
}

export function providerUsage(kind: string) {
  const usage = readMap<Usage>(USAGE_KEY).map[kind];
  const limit = publishedLimit(kind);
  const minuteUsed = usage && Date.now() - usage.minuteStart < 60_000 ? usage.minuteUsed : 0;
  return {
    usedToday: usage?.used || 0,
    usedThisMinute: minuteUsed,
    dayLimit: limit?.perDay ?? null,
    minuteLimit: limit?.perMinute ?? null,
  };
}

export function cooldownLeftMs(kind: string): number {
  const until = readMap<Cooldowns>(COOLDOWN_KEY).map[kind] || 0;
  return Math.max(0, until - Date.now());
}

/** True when this provider is not cooling down and is still inside its own published cap. */
export function canUseProvider(kind: string): boolean {
  if (cooldownLeftMs(kind) > 0) return false;
  const u = providerUsage(kind);
  if (u.dayLimit !== null && u.usedToday >= u.dayLimit) return false;
  if (u.minuteLimit !== null && u.usedThisMinute >= u.minuteLimit) return false;
  return true;
}

export function noteProviderUse(kind: string) {
  const store = readMap<Usage>(USAGE_KEY);
  const prev = store.map[kind];
  const sameMinute = prev && Date.now() - prev.minuteStart < 60_000;
  store.map[kind] = {
    used: (prev?.used || 0) + 1,
    lastAt: Date.now(),
    minuteStart: sameMinute ? prev!.minuteStart : Date.now(),
    minuteUsed: sameMinute ? (prev!.minuteUsed || 0) + 1 : 1,
  };
  writeMap(USAGE_KEY, store.map);
}

/** The provider said it is out: keep it out until its own retry window passes. */
export function noteProviderLimited(kind: string, retryAfterMs?: number) {
  const store = readMap<Cooldowns>(COOLDOWN_KEY);
  const wait = Math.max(15_000, Math.min(6 * 60 * 60 * 1000, retryAfterMs || 60_000));
  store.map[kind] = Date.now() + wait;
  writeMap(COOLDOWN_KEY, store.map);
}

export function clearProviderCooldown(kind: string) {
  const store = readMap<Cooldowns>(COOLDOWN_KEY);
  delete store.map[kind];
  writeMap(COOLDOWN_KEY, store.map);
}

/** How many requests are left today on that provider, or null when it publishes no cap. */
export function remainingToday(kind: string): number | null {
  const u = providerUsage(kind);
  if (u.dayLimit === null) return null;
  return Math.max(0, u.dayLimit - u.usedToday);
}

/** One line for the settings card: what this provider allows and what is left. */
export function quotaLine(kind: string): string {
  const limit = publishedLimit(kind);
  const u = providerUsage(kind);
  const cool = cooldownLeftMs(kind);
  if (cool > 0) {
    const mins = Math.ceil(cool / 60_000);
    return `Waiting ${mins} min after its own limit was reached`;
  }
  if (!limit) return 'Its own published limits apply; Sofey follows its 429 responses';
  const parts: string[] = [];
  if (limit.perMinute) parts.push(`${limit.perMinute}/min`);
  if (limit.perDay) parts.push(`${u.usedToday}/${limit.perDay} today`);
  return parts.join(' · ');
}

/* ---------------------------------------------------------------------------
 * Older screens still import these names. The per-provider counters above are
 * the source of truth now, so these stay as thin, harmless shims.
 * ------------------------------------------------------------------------- */
export const DAILY_ONLINE_LIMIT = 1000;
export const HOURLY_ONLINE_LIMIT = 30;
export const MIN_ONLINE_INTERVAL_MS = 30_000;
export function canUseOnline(): boolean {
  return true;
}
export function noteOnlineUse(): void {
  // every request is counted per provider in noteProviderUse()
}
export function markBudgetUsedUp(): void {
  // a provider's own 429 is what marks it out, in noteProviderLimited()
}
export function onlineCallsLeft(): number {
  return remainingToday('groq') ?? 0;
}
