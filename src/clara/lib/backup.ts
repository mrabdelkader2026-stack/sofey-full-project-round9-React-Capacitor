/**
 * Stage 12: full Back up / Restore of the app's local data as one JSON file.
 *
 * Backs up every localStorage key that starts with "clara_" or "sofey_"
 * (chats, memory, settings, theme, voice settings, skills, dialect, tasks...).
 *
 * Left out on purpose:
 *  - secrets: Gmail and web-search credentials are never included. AI provider
 *    keys are included only when the user explicitly enables them for this backup.
 *  - offline model registry and the offline queue (model files are not in the
 *    backup, so restoring a registry would point at files that may not exist).
 * Not covered: downloaded model files, a custom avatar photo kept in the
 * browser database.
 */
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

const PREFIXES = ['clara_', 'sofey_'];
const PROVIDER_KEYS = new Set(['sofey_providers_v1', 'clara_gemini_key_v1', 'clara_groq_key_v1']);
const EXCLUDED = new Set([
  'sofey_gmail_token_v1',
  'clara_brain_v1',
  'clara_offline_queue_v1',
]);
const CONNECTORS_KEY = 'sofey_connectors_v1';
export const BACKUP_FORMAT = 'sofey-backup';

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: 1;
  createdAt: string;
  includesProviderKeys?: true;
  items: Record<string, string>;
}

function allowedKey(k: string, includesProviderKeys = false): boolean {
  return PREFIXES.some((p) => k.startsWith(p)) && !EXCLUDED.has(k) && (includesProviderKeys || !PROVIDER_KEYS.has(k));
}

function scrub(key: string, value: string): string {
  if (key !== CONNECTORS_KEY) return value;
  try {
    const parsed = JSON.parse(value);
    if (parsed && parsed.webSearch) parsed.webSearch.apiKey = '';
    return JSON.stringify(parsed);
  } catch {
    return '';
  }
}

export function buildBackup(includeProviderKeys = false): BackupFile {
  const items: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k || !allowedKey(k, includeProviderKeys)) continue;
    const v = localStorage.getItem(k);
    if (v === null) continue;
    items[k] = scrub(k, v);
  }
  const includesProviderKeys = Object.keys(items).some((key) => PROVIDER_KEYS.has(key));
  return { format: BACKUP_FORMAT, version: 1, createdAt: new Date().toISOString(), ...(includesProviderKeys ? { includesProviderKeys: true } : {}), items };
}

export interface BackupSummary {
  keys: number;
  messages: number;
}

export function summarize(b: BackupFile): BackupSummary {
  let messages = 0;
  try {
    const raw = b.items['clara_messages_v1'];
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) messages = arr.length;
    }
  } catch {
    // ignore
  }
  return { keys: Object.keys(b.items).length, messages };
}

/**
 * Writes a JSON file the way a phone can actually keep it: on Android it goes to the
 * app's Documents folder and opens the share sheet (so he can put it in Downloads,
 * Drive or Files); in a browser it downloads. An <a download> click does nothing
 * inside the Android WebView, which is why "Export data" used to look dead.
 */
export async function exportJsonFile(fileName: string, json: string, containsCredentials = false): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    let uri = '';
    try {
      const written = await Filesystem.writeFile({
        path: fileName,
        data: json,
        directory: containsCredentials ? Directory.Cache : Directory.Documents,
        encoding: Encoding.UTF8,
        recursive: true,
      });
      uri = written.uri;
    } catch {
      const cached = await Filesystem.writeFile({
        path: fileName,
        data: json,
        directory: Directory.Cache,
        encoding: Encoding.UTF8,
      });
      uri = cached.uri;
    }
    await Share.share({ title: fileName, files: [uri], dialogTitle: 'Save this file' });
    return;
  }
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

/** Saves the backup file and opens the share sheet (phone) or downloads it (browser). */
export async function exportBackup(includeProviderKeys = false): Promise<{ fileName: string; summary: BackupSummary }> {
  const backup = buildBackup(includeProviderKeys);
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const fileName = `sofey-backup${backup.includesProviderKeys ? '-private-with-keys' : ''}-${stamp}.json`;
  await exportJsonFile(fileName, JSON.stringify(backup), backup.includesProviderKeys === true);
  return { fileName, summary: summarize(backup) };
}

export function parseBackup(text: string): BackupFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('This file is not a Sofey backup (not valid JSON).');
  }
  const b = data as Partial<BackupFile>;
  if (!b || b.format !== BACKUP_FORMAT || b.version !== 1 || !b.items || typeof b.items !== 'object') {
    throw new Error('This file is not a Sofey backup.');
  }
  const items: Record<string, string> = {};
  const includesProviderKeys = b.includesProviderKeys === true;
  for (const [k, v] of Object.entries(b.items)) {
    if (typeof v === 'string' && allowedKey(k, includesProviderKeys)) items[k] = scrub(k, v);
  }
  if (Object.keys(items).length === 0) throw new Error('The backup has no data in it.');
  return { format: BACKUP_FORMAT, version: 1, createdAt: String(b.createdAt || ''), ...(includesProviderKeys && Object.keys(items).some((key) => PROVIDER_KEYS.has(key)) ? { includesProviderKeys: true } : {}), items };
}

/** Writes the backup's keys over the current ones. Keys not in the backup stay as they are. */
export function applyBackup(b: BackupFile): BackupSummary {
  for (const [k, v] of Object.entries(b.items)) {
    if (!allowedKey(k, b.includesProviderKeys === true)) continue;
    if (k === CONNECTORS_KEY) {
      // keep the web search key that is on this phone, restore the rest
      try {
        const current = JSON.parse(localStorage.getItem(k) || '{}');
        const incoming = JSON.parse(v);
        if (incoming?.webSearch) {
          incoming.webSearch.apiKey = current?.webSearch?.apiKey || '';
          localStorage.setItem(k, JSON.stringify(incoming));
          continue;
        }
      } catch {
        // fall through to plain write
      }
    }
    localStorage.setItem(k, v);
  }
  return summarize(b);
}
