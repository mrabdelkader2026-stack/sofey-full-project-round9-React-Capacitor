// @ts-nocheck -- ported verbatim from the original Clara app
/**
 * The user's own Gemini API key for direct mode (no Clara server). It is kept
 * only on this device, in the app's private storage.
 */
const KEY = 'clara_gemini_key_v1';
const listeners = new Set<() => void>();

export function getGeminiKey(): string {
  try {
    return (localStorage.getItem(KEY) || '').trim();
  } catch {
    return '';
  }
}

export function hasGeminiKey(): boolean {
  return getGeminiKey().length > 0;
}

export function setGeminiKey(value: string) {
  const v = value.trim();
  if (v) localStorage.setItem(KEY, v);
  else localStorage.removeItem(KEY);
  listeners.forEach((fn) => fn());
}

export function onGeminiKeyChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Shows only the end of the key, e.g. "AIza…x9Q2". */
export function maskKey(k: string): string {
  return k.length > 8 ? `${k.slice(0, 4)}…${k.slice(-4)}` : '••••';
}
