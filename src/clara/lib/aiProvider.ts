// @ts-nocheck -- ported verbatim from the original Clara app
/**
 * The online AI providers the user added himself. Nothing is built in: the
 * list starts empty, each row carries its own key, and requests go to the
 * first row with a key. When that one hits its limit or fails, the next row
 * is tried automatically.
 *
 * Every provider except Google speaks the OpenAI chat-completions shape, so
 * one adapter covers them all; Google uses the Gemini client.
 *
 * Keys never leave the phone except to the provider they belong to.
 */
import { getGeminiKey, setGeminiKey } from './geminiKey';

export type ProviderKind = 'google' | 'groq' | 'openai' | 'openrouter' | 'together' | 'qwen' | 'zai' | 'custom';
/** Older code asked for the active provider by name; the kind is the same thing. */
export type OnlineProvider = ProviderKind;

export interface ProviderEntry {
  id: string;
  kind: ProviderKind;
  label: string;
  key: string;
  /** Empty for Google; used by every OpenAI-compatible provider. */
  baseUrl: string;
  model: string;
}

export interface ProviderPreset {
  kind: ProviderKind;
  label: string;
  baseUrl: string;
  model: string;
  keysUrl: string;
}

const LIST_KEY = 'sofey_providers_v1';
const LEGACY_GROQ_KEY = 'clara_groq_key_v1';

export const GROQ_BASE_URL = 'https://api.groq.com/openai/v1';
/** Groq's featured free-plan model, and it supports tool use. */
export const GROQ_MODEL = 'openai/gpt-oss-120b';
export const GOOGLE_MODEL = 'gemini-3.1-flash-lite';

/**
 * The providers he can add. Each preset only fills in the base URL and a
 * starting model; both stay editable, so a renamed model is a one-field fix
 * instead of a new build.
 */
export const PRESETS: ProviderPreset[] = [
  { kind: 'google', label: 'Google Gemini', baseUrl: '', model: GOOGLE_MODEL, keysUrl: 'https://aistudio.google.com/apikey' },
  { kind: 'groq', label: 'Groq', baseUrl: GROQ_BASE_URL, model: GROQ_MODEL, keysUrl: 'https://console.groq.com/keys' },
  { kind: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', keysUrl: 'https://platform.openai.com/api-keys' },
  { kind: 'openrouter', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini', keysUrl: 'https://openrouter.ai/keys' },
  { kind: 'together', label: 'Together', baseUrl: 'https://api.together.xyz/v1', model: 'meta-llama/Llama-3.3-70B-Instruct-Turbo', keysUrl: 'https://api.together.ai/settings/api-keys' },
  { kind: 'qwen', label: 'Qwen (DashScope)', baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus', keysUrl: 'https://bailian.console.alibabacloud.com/' },
  { kind: 'zai', label: 'Z.ai (GLM)', baseUrl: 'https://api.z.ai/api/paas/v4', model: 'glm-4.6', keysUrl: 'https://z.ai/manage-apikey/apikey-list' },
  { kind: 'custom', label: 'Other (OpenAI-compatible)', baseUrl: '', model: '', keysUrl: '' },
];

export function presetFor(kind: ProviderKind): ProviderPreset {
  return PRESETS.find((p) => p.kind === kind) || PRESETS[PRESETS.length - 1];
}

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
  return presetFor(kind).label;
}

function asKind(value: unknown): ProviderKind {
  return (PRESETS.some((p) => p.kind === value) ? value : 'google') as ProviderKind;
}

function clean(raw: any, index: number): ProviderEntry | null {
  const key = String(raw?.key || '').trim();
  if (!key) return null;
  const kind = asKind(raw?.kind);
  const preset = presetFor(kind);
  return {
    id: String(raw?.id || `p${index}-${key.slice(-6)}`),
    kind,
    label: String(raw?.label || '').trim() || preset.label,
    key,
    baseUrl: String(raw?.baseUrl ?? preset.baseUrl).trim(),
    model: String(raw?.model || preset.model).trim(),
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

export function updateProvider(id: string, patch: Partial<Pick<ProviderEntry, 'key' | 'model' | 'baseUrl' | 'label'>>) {
  writeList(listProviders().map((e) => (e.id === id ? { ...e, ...patch } : e)));
}

export function setProviderKey(id: string, key: string) {
  updateProvider(id, { key: key.trim() });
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
