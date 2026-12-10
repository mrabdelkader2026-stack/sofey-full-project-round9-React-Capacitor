/**
 * P4.21 engine routing: who answers chat.
 *  - auto:      chat on-device when a local model is loaded, online features
 *               use the cloud only when the user enabled the online fallback.
 *  - on-device: never the cloud, even if the fallback toggle is on.
 *  - online:    prefer the cloud (still honors the daily budget guard).
 * The choice persists on this device and every change fires an event so the
 * header pill and chat pipeline stay in sync.
 */

export type EngineRouting = 'auto' | 'on-device' | 'online';

const KEY = 'sofey_engine_routing_v1';
export const ENGINE_ROUTING_EVENT = 'sofey-engine-routing-change';

export function loadEngineRouting(): EngineRouting {
  try {
    const raw = localStorage.getItem(KEY);
    return raw === 'on-device' || raw === 'online' ? raw : 'auto';
  } catch {
    return 'auto';
  }
}

export function setEngineRouting(routing: EngineRouting): void {
  try {
    localStorage.setItem(KEY, routing);
  } catch {
    // storage full; keep in memory only
  }
  try {
    window.dispatchEvent(new Event(ENGINE_ROUTING_EVENT));
  } catch {
    // non-DOM environment
  }
}

export const ROUTING_HELP: Record<EngineRouting, string> = {
  auto: 'Chat runs on this phone once a model is ready; live data uses the cloud when you allow it.',
  'on-device': 'Everything stays on this phone. Never uses the cloud.',
  online: 'Answers come from the cloud when you are connected.',
};

/** One-line label for the header engine pill (layout A). */
export function enginePillLabel(opts: {
  routing: EngineRouting;
  brainLoaded: boolean;
  brainLabel: string | null;
  online: boolean;
}): string {
  const { routing, brainLoaded, brainLabel, online } = opts;
  if (routing === 'online') return online ? 'Cloud · Online' : 'Cloud · Offline now';
  if (brainLoaded) return `${brainLabel || 'Local model'} · On-device`;
  if (routing === 'auto' && online) return 'Auto · Cloud assist';
  return 'No model yet · On-device';
}

/**
 * Which engine will really answer the next chat message. Mirrors the routing
 * rule in App.tsx (cloud only when online, budget left, and routing is online,
 * or auto with the online fallback on and no model loaded). 'none' means only
 * the built-in phrasebook answers.
 */
export type ActiveEngine = 'online' | 'device' | 'none';
export function activeEngine(opts: {
  routing: EngineRouting;
  online: boolean;
  brainLoaded: boolean;
  fallbackEnabled: boolean;
  budgetOk: boolean;
}): ActiveEngine {
  const { routing, online, brainLoaded, fallbackEnabled, budgetOk } = opts;
  const cloud =
    online && budgetOk && (routing === 'online' ? true : routing === 'auto' ? fallbackEnabled && !brainLoaded : false);
  if (cloud) return 'online';
  return brainLoaded ? 'device' : 'none';
}
