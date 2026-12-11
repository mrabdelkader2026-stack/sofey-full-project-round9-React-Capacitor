// @ts-nocheck -- ported verbatim from the original Clara app
/**
 * Which online provider Sofey uses when online mode is on. The keys never leave
 * the phone: the Google key lives in geminiKey.ts, the Groq key here.
 */
import { getGeminiKey } from './geminiKey';

export type OnlineProvider = 'google' | 'groq';

const PROVIDER_KEY = 'clara_online_provider_v1';
const GROQ_KEY = 'clara_groq_key_v1';

export const GROQ_BASE_URL = 'https://api.groq.com/openai/v1';
export const GROQ_MODEL = 'qwen/qwen3.8-27b';

const listeners = new Set<() => void>();
function emit() {
  listeners.forEach((fn) => fn());
}

export function onProviderChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getOnlineProvider(): OnlineProvider {
  try {
    return localStorage.getItem(PROVIDER_KEY) === 'groq' ? 'groq' : 'google';
  } catch {
    return 'google';
  }
}

export function setOnlineProvider(value: OnlineProvider) {
  try {
    localStorage.setItem(PROVIDER_KEY, value === 'groq' ? 'groq' : 'google');
  } catch {
    /* storage unavailable */
  }
  emit();
}

export function getGroqKey(): string {
  try {
    return (localStorage.getItem(GROQ_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function setGroqKey(value: string) {
  const v = value.trim();
  try {
    if (v) localStorage.setItem(GROQ_KEY, v);
    else localStorage.removeItem(GROQ_KEY);
  } catch {
    /* storage unavailable */
  }
  emit();
}

/** The key for the provider the user picked, or '' when it is not set yet. */
export function getActiveOnlineKey(): string {
  return getOnlineProvider() === 'groq' ? getGroqKey() : getGeminiKey();
}

export function hasOnlineKey(): boolean {
  return getActiveOnlineKey().length > 0;
}

export function providerLabel(provider: OnlineProvider = getOnlineProvider()): string {
  return provider === 'groq' ? 'Groq' : 'Google Gemini';
}
