/**
 * What an online request may carry, and a record of what the last one actually carried.
 *
 * The online switch itself lives in onlineBudget.ts. This file owns the second, narrower
 * switch: whether the calendar and contacts may ride along with a chat request (off by
 * default), and the one-line record the Settings card shows so the user can see the truth
 * about what just left the phone.
 */
const CONTEXT_KEY = 'sofey_online_context_v1';
const LAST_KEY = 'sofey_online_last_request_v1';
export const ONLINE_PAYLOAD_EVENT = 'sofey-online-payload-change';

/** Calendar and contacts in online requests. Off unless the user turns it on. */
export function isContextSharingEnabled(): boolean {
  try {
    return localStorage.getItem(CONTEXT_KEY) === '1';
  } catch {
    return false;
  }
}

export function setContextSharingEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(CONTEXT_KEY, enabled ? '1' : '0');
  } catch {
    // storage unavailable
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(ONLINE_PAYLOAD_EVENT));
}

export type OnlineRequestKind = 'chat' | 'voice' | 'memory' | 'activity';

export interface OnlineRequestRecord {
  /** ISO timestamp of the request. */
  at: string;
  kind: OnlineRequestKind;
  /** Plain phrases for what was in the request, e.g. "your message (48 chars)". */
  sent: string[];
}

/** Remembers the last request so the Settings card can show it. One record, not a log. */
export function recordOnlineRequest(rec: Omit<OnlineRequestRecord, 'at'>): void {
  const record: OnlineRequestRecord = { at: new Date().toISOString(), ...rec };
  try {
    localStorage.setItem(LAST_KEY, JSON.stringify(record));
  } catch {
    // storage full; the indicator simply shows nothing new
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(ONLINE_PAYLOAD_EVENT));
}

export function lastOnlineRequest(): OnlineRequestRecord | null {
  try {
    const raw = localStorage.getItem(LAST_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OnlineRequestRecord;
    if (!parsed || typeof parsed.at !== 'string' || !Array.isArray(parsed.sent)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/** "11:52 · chat · your message (48 chars), last 10 messages" */
export function describeLastRequest(rec: OnlineRequestRecord | null, locale?: string): string {
  if (!rec) return 'Nothing has been sent since this was installed.';
  const time = new Date(rec.at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  return `${time} · ${rec.kind} · ${rec.sent.join(', ')}`;
}
