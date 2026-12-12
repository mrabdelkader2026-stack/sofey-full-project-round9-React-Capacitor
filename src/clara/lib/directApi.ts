// @ts-nocheck -- ported verbatim from the original Clara app
/**
 * Direct mode: the phone answers Clara's /api/... requests itself by calling
 * Gemini with the user's own key. It uses the same handlers as the server
 * (src/lib/claraCore.ts), so prompts and replies match exactly.
 */
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { GoogleGenAI } from '@google/genai';
import { providerChain, type ProviderEntry } from './aiProvider';
import { makeOpenAiClient } from './groqClient';
import { canUseProvider, noteProviderLimited, noteProviderUse } from './onlineBudget';
import type { TextFetcher } from './booksCore';

type Core = typeof import('./claraCore');
let corePromise: Promise<Core> | null = null;
const core = () => (corePromise ??= import('./claraCore'));

let cached: { key: string; kind: string; model: string; ai: any } | null = null;

/**
 * The client for one row of his provider list: Google's Gemini client, or the
 * OpenAI-compatible adapter that speaks the same generateContent() shape.
 */
async function clientFor(entry: ProviderEntry): Promise<any> {
  if (entry.kind === 'google') {
    const { makeAIClient } = await core();
    return makeAIClient(entry.key);
  }
  return makeOpenAiClient(entry.key, entry.baseUrl, entry.model, entry.label);
}

/** The first provider that is not cooling down and is inside its own published cap. */
export function activeProvider(): ProviderEntry | null {
  const chain = providerChain();
  return chain.find((entry) => canUseProvider(entry.kind)) || chain[0] || null;
}

export async function directAi(): Promise<any> {
  const entry = activeProvider();
  if (!entry) {
    const { makeAIClient } = await core();
    return makeAIClient('');
  }
  if (cached?.key === entry.key && cached.kind === entry.kind && cached.model === entry.model) return cached.ai;
  const ai = await clientFor(entry);
  cached = { key: entry.key, kind: entry.kind, model: entry.model, ai };
  return ai;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const NETWORK_RE = /failed to fetch|network|load failed|fetch failed|err_internet|err_name_not_resolved|timed? ?out/i;

/** Book downloads go through Android's native HTTP, which isn't blocked by CORS. */
const nativeFetcher: TextFetcher = async (url, accept, timeoutMs) => {
  try {
    const res = await CapacitorHttp.get({
      url,
      headers: accept === 'json' ? { Accept: 'application/json' } : { 'User-Agent': 'ClaraAssistant/1.0 (audiobook reader)' },
      responseType: 'text',
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs,
    });
    if (res.status < 200 || res.status >= 300) return null;
    const type = Object.entries(res.headers || {}).find(([k]) => k.toLowerCase() === 'content-type')?.[1] || '';
    if (!String(type).includes(accept === 'json' ? 'json' : 'text/plain')) return null;
    const text = typeof res.data === 'string' ? res.data : JSON.stringify(res.data);
    return text.length > 6_000_000 ? null : text;
  } catch {
    return null;
  }
};

/** Same contract as fetch(): returns a JSON Response, or throws TypeError when offline. */
export async function directFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const url = new URL(path, 'https://clara.local');
  const route = url.pathname;
  const method = (init.method || 'GET').toUpperCase();
  let body: Record<string, unknown> = {};
  if (typeof init.body === 'string' && init.body) {
    try {
      body = JSON.parse(init.body);
    } catch {
      return json(400, { error: 'Invalid request.' });
    }
  }

  // Routes that need no AI.
  if (route === '/api/health') return json(200, { status: 'ok', direct: true });
  if (route === '/api/memory') {
    // The memory already lives on this device; there is no account copy in direct mode.
    if (method === 'GET') return json(200, { memory: null });
    return json(200, { ok: true });
  }
  if (route === '/api/activity/sync') {
    return method === 'GET' ? json(200, { entries: [] }) : json(200, { status: 'cleared' });
  }
  if (route === '/api/activity/sync-key') {
    return json(501, { error: 'Wearable webhooks need the Clara server. Steps you log in the app still work.', code: 501 });
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) throw new TypeError('Network request failed: offline');

  if (route.startsWith('/api/books')) {
    const { booksRoute, fetchTextDefault } = await import('./booksCore');
    const out = await booksRoute(route.slice('/api/books'.length) || '/', url.searchParams, Capacitor.isNativePlatform() ? nativeFetcher : fetchTextDefault);
    return out ? json(out.status, out.body) : json(404, { error: 'Not found.' });
  }

  const c = await core();
  const handlers: Record<string, (ai: GoogleGenAI, b: unknown) => Promise<{ status: number; body: unknown }>> = {
    '/api/assistant/chat': c.chatHandler,
    '/api/assistant/tts': c.ttsHandler,
    '/api/audiobook/tts': c.audiobookTtsHandler,
    '/api/assistant/multi-voice-briefing': c.multiVoiceHandler,
    '/api/assistant/transcribe': c.transcribeHandler,
    '/api/assistant/activity': c.activityHandler,
    '/api/memory/condense': c.condenseMemoryHandler,
  };
  const handler = handlers[route];
  if (!handler || method !== 'POST') return json(404, { error: 'Not found.' });

  const active = activeProvider();
  let ai: any;
  try {
    ai = await directAi();
  } catch (err) {
    return json(401, { error: (err as Error).message, code: 401 });
  }
  let out = await handler(ai, body);
  if (out.status === 429) {
    // Its own limit: keep it out of the way for a while, then move on.
    if (active) noteProviderLimited(active.kind, 60_000);
  } else if (out.status < 500) {
    if (active) noteProviderUse(active.kind);
  }

  // Provider failover: a rate limit or an outage on one provider should not end
  // the conversation when another provider in his list has a key.
  if (out.status === 429 || out.status >= 500) {
    for (const next of providerChain()) {
      if (active && next.id === active.id) continue;
      if (!canUseProvider(next.kind)) continue;
      try {
        const second = await handler(await clientFor(next), body);
        if (second.status !== 429 && second.status < 500) {
          out = second;
          noteProviderUse(next.kind);
          break;
        }
        if (second.status === 429) noteProviderLimited(next.kind, 60_000);
      } catch {
        /* try the next provider */
      }
    }
  }
  const msg = String((out.body as { error?: string } | null)?.error || '');
  // The handlers turn every error into JSON; a lost connection should switch the app to offline mode instead.
  if (out.status >= 500 && NETWORK_RE.test(msg)) throw new TypeError(`Network request failed: ${msg}`);
  return json(out.status, out.body);
}

/**
 * Stands in for the WebSocket to the server's /ws/live-call: the same messages,
 * but the phone talks to Gemini Live itself.
 */
export class LocalLiveSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readyState = 0;
  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;
  private bridge: { onMessage: (raw: string) => Promise<void>; onClose: () => void } | null = null;

  constructor() {
    void (async () => {
      try {
        const [{ createLiveBridge }, ai] = await Promise.all([core(), directAi()]);
        if (this.readyState >= 2) return;
        this.bridge = createLiveBridge(
          () => ai,
          (payload) => {
            if (this.readyState === 1) this.onmessage?.(new MessageEvent('message', { data: JSON.stringify(payload) }));
          }
        );
        this.readyState = 1;
        this.onopen?.(new Event('open'));
      } catch {
        this.readyState = 3;
        this.onerror?.(new Event('error'));
      }
    })();
  }

  send(data: string) {
    if (this.readyState === 1) void this.bridge?.onMessage(String(data));
  }

  close() {
    if (this.readyState >= 2) return;
    this.readyState = 3;
    this.bridge?.onClose();
    this.onclose?.(new CloseEvent('close'));
  }
}
