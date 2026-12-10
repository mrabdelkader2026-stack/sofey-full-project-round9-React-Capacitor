/**
 * Live web search for chat answers (stage 7). Uses the user's own API key
 * (Tavily or Brave), entered in the Connectors tab. On the phone the request
 * goes through the native HTTP bridge so CORS never blocks it; on the web it
 * uses fetch (Tavily allows browser calls; Brave may refuse them - that is a
 * Brave limitation, not a bug).
 */
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { ConnectorSettings } from './connectors';

export interface WebResult {
  title: string;
  url: string;
  snippet: string;
}

type WebSearchSettings = ConnectorSettings['webSearch'];

async function httpJson(opts: {
  url: string;
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: unknown;
}): Promise<unknown> {
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.request({
      url: opts.url,
      method: opts.method,
      headers: opts.headers,
      data: opts.body,
      connectTimeout: 12000,
      readTimeout: 12000,
    });
    if (res.status < 200 || res.status >= 300) throw new Error(`Search failed (${res.status})`);
    return typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
  }
  const init: RequestInit = { method: opts.method, headers: opts.headers };
  if (opts.body !== undefined) init.body = JSON.stringify(opts.body);
  const res = await fetch(opts.url, init);
  if (!res.ok) throw new Error(`Search failed (${res.status})`);
  return res.json();
}

/** Returns up to 4 results, or an empty array on any failure. Never throws. */
export async function searchWeb(query: string, settings: WebSearchSettings): Promise<WebResult[]> {
  const q = String(query || '').trim();
  const key = String(settings.apiKey || '').trim();
  if (!q || !key) return [];
  try {
    if (settings.provider === 'brave') {
      const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(q)}&count=4`;
      const data = (await httpJson({
        url,
        method: 'GET',
        headers: { Accept: 'application/json', 'X-Subscription-Token': key },
      })) as { web?: { results?: Array<{ title?: string; url?: string; description?: string }> } };
      return (data.web?.results || []).slice(0, 4).map((r) => ({
        title: String(r.title || ''),
        url: String(r.url || ''),
        snippet: String(r.description || ''),
      }));
    }
    const data = (await httpJson({
      url: 'https://api.tavily.com/search',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: { api_key: key, query: q, max_results: 4, search_depth: 'basic', include_answer: false },
    })) as { results?: Array<{ title?: string; url?: string; content?: string }> };
    return (data.results || []).slice(0, 4).map((r) => ({
      title: String(r.title || ''),
      url: String(r.url || ''),
      snippet: String(r.content || '').slice(0, 400),
    }));
  } catch {
    return [];
  }
}

/** Compact block appended to the chat message; capped so prompts stay small. */
export function formatWebContext(results: WebResult[]): string {
  let out = '';
  for (const r of results) {
    const line = `- ${r.title} (${r.url})\n  ${r.snippet}\n`;
    if (out.length + line.length > 1400) break;
    out += line;
  }
  return out.trim();
}
