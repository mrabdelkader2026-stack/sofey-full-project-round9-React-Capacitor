/**
 * Connector settings (stage 7): web search and connected apps.
 * Every key and token the user enters here stays on this device in the app's
 * private storage - nothing is baked into the code and nothing is sent
 * anywhere except to the provider it belongs to (e.g. Tavily, Google).
 */

export type WebSearchProvider = 'tavily' | 'brave';

export interface ConnectorSettings {
  webSearch: {
    provider: WebSearchProvider;
    apiKey: string;
    /** When on and online, chat answers can use live web results. */
    enabled: boolean;
  };
}

const KEY = 'sofey_connectors_v1';
export const CONNECTORS_EVENT = 'sofey-connectors-change';

const DEFAULTS: ConnectorSettings = {
  webSearch: { provider: 'tavily', apiKey: '', enabled: false },
};

export function loadConnectorSettings(): ConnectorSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    const parsed = JSON.parse(raw) as Partial<ConnectorSettings>;
    return {
      webSearch: {
        provider: parsed.webSearch?.provider === 'brave' ? 'brave' : 'tavily',
        apiKey: String(parsed.webSearch?.apiKey || ''),
        enabled: Boolean(parsed.webSearch?.enabled),
      },
    };
  } catch {
    return DEFAULTS;
  }
}

export interface ConnectorSettingsPatch {
  webSearch?: Partial<ConnectorSettings['webSearch']>;
}

export function saveConnectorSettings(patch: ConnectorSettingsPatch): ConnectorSettings {
  const cur = loadConnectorSettings();
  const next: ConnectorSettings = {
    webSearch: { ...cur.webSearch, ...(patch.webSearch || {}) },
  };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // storage full; keep in memory only
  }
  try {
    window.dispatchEvent(new Event(CONNECTORS_EVENT));
  } catch {
    // non-DOM environment
  }
  return next;
}

/** Shows only the end of a key, e.g. "tvly…x9Q2". */
export function maskSecret(k: string): string {
  return k.length > 8 ? `${k.slice(0, 4)}…${k.slice(-4)}` : '••••';
}
