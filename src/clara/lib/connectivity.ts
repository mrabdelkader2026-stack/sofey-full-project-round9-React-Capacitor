// @ts-nocheck -- ported verbatim from the original Clara app
import { useEffect, useState } from 'react';
import { authFetch, hasBackend } from './backend';
import { isOnlineFallbackEnabled } from './onlineBudget';
import { loadEngineRouting } from './engineRouting';
import { hasOnlineKey } from './aiProvider';

// In the phone app without a server address, start in offline mode straight away.
let backendReachable = hasBackend();
const listeners = new Set<(online: boolean) => void>();

function notify() {
  const online = isOnline();
  listeners.forEach((fn) => fn(online));
}

/** True when the phone itself reports a network. Says nothing about keys. */
export function hasInternet(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

/**
 * True when online AI can actually answer right now: the phone has a network and
 * either the Clara backend answered or the user saved a provider key (direct mode).
 * A missing key is NOT "offline": that was the bug that showed "you are offline"
 * on a phone with working internet.
 */
export function isOnline(): boolean {
  return hasInternet() && (backendReachable || hasOnlineKey());
}

/** What the status labels should say: ready, no key, no internet, or online mode off. */
export type OnlineState = 'ready' | 'no-key' | 'no-internet' | 'off';

export function getOnlineState(): OnlineState {
  if (!onlineModeOn()) return 'off';
  if (!hasInternet()) return 'no-internet';
  if (backendReachable || hasOnlineKey()) return 'ready';
  return 'no-key';
}

/** Call after a network-level failure (fetch threw) to switch to offline mode. */
export function markBackendUnreachable() {
  if (backendReachable) {
    backendReachable = false;
    notify();
  }
}

export function markBackendReachable() {
  if (!backendReachable) {
    backendReachable = true;
    notify();
  }
}

/** Network errors (no internet, DNS, server down) vs normal HTTP errors. */
export function isNetworkError(err: unknown): boolean {
  return err instanceof TypeError || (err instanceof Error && /network|fetch|load failed|offline/i.test(err.message));
}

/**
 * True when the user has turned online mode on: either the online fallback switch, or the
 * "Online API" routing, which is itself an explicit choice. Nothing in the app may reach the
 * network without this being true, unless the user tapped something that obviously does
 * (sign-in, a book search, a web search they configured).
 */
export function onlineModeOn(): boolean {
  return isOnlineFallbackEnabled() || loadEngineRouting() === 'online';
}

/**
 * The single test for an unrequested network call: online mode is on, the device has a
 * network, and the backend answered. Weather, the health probe and every "try the cloud"
 * fallback ask this first, so a phone with online mode off never dials out.
 */
export function onlineFeaturesAllowed(): boolean {
  return onlineModeOn() && isOnline();
}

async function probe() {
  // Online mode off means no probe at all: nothing to check, nothing to send.
  if (!onlineModeOn()) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  if (!hasBackend()) return;
  try {
    const res = await authFetch('/api/health', { cache: 'no-store' });
    if (res.ok) markBackendReachable();
  } catch {
    markBackendUnreachable();
  }
}

let probeTimer: number | null = null;
function ensureProbe() {
  if (probeTimer !== null || typeof window === 'undefined') return;
  window.addEventListener('online', () => void probe().then(notify));
  window.addEventListener('offline', notify);
  probeTimer = window.setInterval(() => {
    if (!backendReachable) void probe();
  }, 20_000);
}

/** React hook: re-renders when the online state changes. */
export function useOnlineState(): OnlineState {
  const [state, setState] = useState<OnlineState>(getOnlineState());
  useEffect(() => {
    const refresh = () => setState(getOnlineState());
    ensureProbe();
    listeners.add(refresh);
    if (typeof window !== 'undefined') {
      window.addEventListener('online', refresh);
      window.addEventListener('offline', refresh);
    }
    refresh();
    return () => {
      listeners.delete(refresh);
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', refresh);
        window.removeEventListener('offline', refresh);
      }
    };
  }, []);
  return state;
}

/** React hook: re-renders when connectivity changes. */
export function useOnline(): boolean {
  const [online, setOnline] = useState(isOnline());
  useEffect(() => {
    ensureProbe();
    listeners.add(setOnline);
    setOnline(isOnline());
    return () => {
      listeners.delete(setOnline);
    };
  }, []);
  return online;
}

/** Re-check after the online setup changes (e.g. a Gemini key was saved or removed). */
export function refreshConnection() {
  if (hasBackend()) markBackendReachable();
  else markBackendUnreachable();
  void probe();
}
