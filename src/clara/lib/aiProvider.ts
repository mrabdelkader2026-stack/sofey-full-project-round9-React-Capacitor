// @ts-nocheck -- ported verbatim from the original Clara app
/**
 * The online AI providers the user added himself. Nothing is built in: the
 * list starts empty, each row carries its own key, and requests go to the
 * first row with a key. When that one hits a limit or fails, the next row is
 * tried automatically.
 *
 * Keys never leave the phone except to the provider they belong to.
 */
import { getGeminiKey, setGeminiKey } from './geminiKey';

export type ProviderKind = 'google' | 'groq' | 'openai';
/** Older code asked for the active provider by name; the kind is the same thing. */
export type OnlineProvider = ProviderKind;

export interface ProviderEntry {
  id: string;
  kind: ProviderKind;
  label: string;
  key: string;
  /** Only used by custom OpenAI-compatible providers. */
  baseUrl: string;
  model: string;
}

const LIST_KEY = 'sofey_providers_v1';
const LEGACY_GROQ_KEY = 'clara_groq_key_v1';

export const GROQ_BASE_URL = 'https://api.groq.com/openai/v1';
export const GROQ_MODEL = 'qwen/qwen3.8-27b';
export const GOOGLE_MODEL = 'gemini-3.1-flash-lite';

const listeners = new Set<() => void>();
function emit() {
  listeners.forEach((fn) => fn());
}

export function onProviderChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function defaultLabel(kind: ProviderKind): string {
  return kind === 'groq' ? 'Groq' : kind === 'openai' ? 'Custom provider' : 'Google Gemini';
}

function asKind(value: unknown): ProviderKind {
  return value === 'groq' ? 'groq' : value === 'openai' ? 'openai' : 'google';
}

function clean(raw: any, index: number): ProviderEntry | null {
  const key = String(raw?.key || '').trim();
  if (!key) return null;
  const kind = asKind(raw?.kind);
  return {
    id: String(raw?.id || `p${index}-${key.slice(-6)}`),
    kind,
    label: String(raw?.label || '').trim() || defaultLabel(kind),
    key,
    baseUrl: String(raw?.baseUrl || '').trim() || (kind === 'groq' ? GROQ_BASE_URL : ''),
    model: String(raw?.model || '').trim() || (kind === 'groq' ? GROQ_MODEL : kind === 'google' ? GOOGLE_MODEL : ''),
  };
}

/** Reads the saved list. Migrates a key saved by the older single-key card once. */
export function listProviders(): ProviderEntry[] {
  let list: ProviderEntry[] = [];
  try {
    const raw = localStorage.getItem(LIST_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed.map(clean).filter(Boolean) as ProviderEntry[];
      return list;
    }
  } catch {
    return [];
  }
  // First run on this phone after the update: keep whatever key he already had.
  const legacy: ProviderEntry[] = [];
  try {
    const groq = (localStorage.getItem(LEGACY_GROQ_KEY) || '').trim();
    if (groq) legacy.push(clean({ kind: 'groq', key: groq }, 0) as ProviderEntry);
  } catch {
    /* storage unavailable */
  }
  const google = (getGeminiKey() || '').trim();
  if (google) legacy.push(clean({ kind: 'google', key: google }, legacy.length) as ProviderEntry);
  if (legacy.length) writeList(legacy);
  return legacy;
}

function writeList(list: ProviderEntry[]) {
  try {
    localStorage.setItem(LIST_KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable */
  }
  // Keep the older single-key store in step so the rest of the app sees the same key.
  const google = list.find((e) => e.kind === 'google');
  setGeminiKey(google ? google.key : '');
  emit();
}

export function addProvider(entry: { kind: ProviderKind; label?: string; key: string; baseUrl?: string; model?: string }): string | null {
  const next = clean({ ...entry, id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` }, 0);
  if (!next) return null;
  writeList([...listProviders(), next]);
  return next.id;
}

export function removeProvider(id: string) {
  writeList(listProviders().filter((e) => e.id !== id));
}

export function setProviderKey(id: string, key: string) {
  writeList(listProviders().map((e) => (e.id === id ? { ...e, key: key.trim() } : e)));
}

/** Moves a row up (-1) or down (1): the order is the failover order. */
export function moveProvider(id: string, direction: -1 | 1) {
  const list = listProviders();
  const i = list.findIndex((e) => e.id === id);
  const j = i + direction;
  if (i < 0 || j < 0 || j >= list.length) return;
  const copy = [...list];
  [copy[i], copy[j]] = [copy[j], copy[i]];
  writeList(copy);
}

/** Every provider with a key, in the order they will be tried. */
export function providerChain(): ProviderEntry[] {
  return listProviders().filter((e) => e.key.length > 0);
}

export function getActiveOnlineKey(): string {
  return providerChain()[0]?.key || '';
}

export function getOnlineProvider(): ProviderKind {
  return providerChain()[0]?.kind || 'google';
}

/** Moves the named provider to the front, if he has added one of that kind. */
export function setOnlineProvider(kind: ProviderKind) {
  const list = listProviders();
  const i = list.findIndex((e) => e.kind === kind);
  if (i <= 0) return;
  const copy = [...list];
  const [row] = copy.splice(i, 1);
  copy.unshift(row);
  writeList(copy);
}

export function providerKey(kind: ProviderKind): string {
  return listProviders().find((e) => e.kind === kind)?.key || '';
}

/** The next provider with a key, for automatic failover. */
export function otherProviderKey(): { provider: ProviderKind; key: string } | null {
  const next = providerChain()[1];
  return next ? { provider: next.kind, key: next.key } : null;
}

export function hasOnlineKey(): boolean {
  return providerChain().length > 0;
}

export function providerLabel(kind?: ProviderKind): string {
  if (!kind) return providerChain()[0]?.label || '';
  return listProviders().find((e) => e.kind === kind)?.label || defaultLabel(kind);
}

export function getGroqKey(): string {
  return providerKey('groq');
}

/** Older callers saved the Groq key directly; this keeps them working. */
export function setGroqKey(value: string) {
  const key = value.trim();
  const list = listProviders();
  const row = list.find((e) => e.kind === 'groq');
  if (!row) {
    if (key) addProvider({ kind: 'groq', key });
    return;
  }
  writeList(list.map((e) => (e.id === row.id ? { ...e, key } : e)));
}
