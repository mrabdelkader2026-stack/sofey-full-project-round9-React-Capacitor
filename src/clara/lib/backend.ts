// @ts-nocheck -- ported verbatim from the original Clara app
import { Capacitor } from '@capacitor/core';
import { getIdToken } from './cloudAuth';
import { hasOnlineKey } from './aiProvider';
import { directFetch, LocalLiveSocket } from './directApi';

/** Resolve cloud API and WebSocket endpoints for web and Capacitor builds. */
const configuredBase = (import.meta as ImportMeta & { env: Record<string, string | undefined> }).env.VITE_API_BASE_URL?.trim();

/** True when a real Clara backend address is set (or we're on the web, where it's same-origin). */
export function hasServer(): boolean {
  if (configuredBase && !/YOUR-PRIVATE|example\.com/i.test(configuredBase)) return true;
  return !Capacitor.isNativePlatform();
}

/**
 * Direct mode: the user saved their own Gemini key, so the phone calls Gemini
 * itself. It is used whenever there is no real server address in the build.
 */
export function isDirectMode(): boolean {
  return hasOnlineKey() && !(configuredBase && hasServer());
}

/** True when online AI is available: either a Clara server or the user's own key. */
export function hasBackend(): boolean {
  return isDirectMode() || hasServer();
}

export function apiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (!configuredBase) return normalizedPath;
  return new URL(normalizedPath, configuredBase.endsWith('/') ? configuredBase : `${configuredBase}/`).toString();
}

export function webSocketUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (configuredBase) {
    const url = new URL(configuredBase);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    url.pathname = `${url.pathname.replace(/\/$/, '')}${normalizedPath}`;
    url.search = '';
    url.hash = '';
    return url.toString();
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}${normalizedPath}`;
}

/**
 * fetch() for Clara backend routes: resolves the URL and attaches the Firebase ID
 * token. Retries once with a refreshed token on 401.
 */
export async function authFetch(path: string, init: RequestInit = {}): Promise<Response> {
  // In the phone app with no server address, /api/... would load the app's own
  // index.html. Treat that as "no connection" so offline mode answers instead.
  if (isDirectMode()) return directFetch(path, init);
  if (!hasBackend()) throw new TypeError('Network request failed: no Clara server configured');
  const send = async (force: boolean) => {
    const headers = new Headers(init.headers);
    try {
      headers.set('Authorization', `Bearer ${await getIdToken(force)}`);
    } catch (err) {
      // No connection to Firebase: surface as a network error so offline mode kicks in.
      if (err instanceof Error && /network/i.test(err.message)) throw new TypeError('Network request failed');
      // Not signed in to Clara: online AI needs an account, so answer on-device instead.
      throw new TypeError('Network request failed: sign in to use online Clara');
    }
    return fetch(apiUrl(path), { ...init, headers });
  };
  const checkJson = (res: Response) => {
    const type = res.headers.get('content-type') || '';
    // Every Clara server route answers with JSON. Anything else (the app's own
    // index.html, an empty 404, a captive Wi-Fi page) means we didn't reach it.
    if (!type.includes('application/json')) throw new TypeError('Network request failed: not the Clara server');
    return res;
  };
  const res = await send(false);
  if (res.status !== 401) return checkJson(res);
  return checkJson(await send(true));
}

/** Opens the live-call connection: the server's WebSocket, or a local Gemini Live bridge in direct mode. */
export async function openLiveSocket(path: string): Promise<WebSocket> {
  if (isDirectMode()) return new LocalLiveSocket() as unknown as WebSocket;
  return new WebSocket(await authWebSocketUrl(path));
}

/** WebSocket URL with the Firebase ID token attached (browsers can't set WS headers). */
export async function authWebSocketUrl(path: string): Promise<string> {
  if (!hasBackend()) throw new TypeError('Network request failed: no Clara server configured');
  const url = new URL(webSocketUrl(path));
  url.searchParams.set('token', await getIdToken());
  return url.toString();
}
