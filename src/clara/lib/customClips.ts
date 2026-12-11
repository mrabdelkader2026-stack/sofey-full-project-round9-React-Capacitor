// @ts-nocheck -- ported verbatim from the original Clara app
import { useEffect, useState } from 'react';

/**
 * His own mood and gesture clips, kept on this phone in IndexedDB so they work
 * offline and never touch a server. A slot names what the clip is for, e.g.
 * "expression:happy" for the Wave gesture or "expression:calm" for a mood.
 */
const DB = 'clara_custom_clips';
const STORE = 'clips';

export const CLIP_ACCEPT = 'video/mp4,video/webm';
export const CLIP_MAX_BYTES = 40 * 1024 * 1024;

type Row = { id: string; name: string; type: string; blob: Blob; at: number };

const urls: Record<string, string> = {};
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());
let loaded: Promise<void> | null = null;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function loadCustomClips(): Promise<void> {
  if (typeof indexedDB === 'undefined') return Promise.resolve();
  loaded ||= open()
    .then(
      (db) =>
        new Promise<void>((resolve, reject) => {
          const req = db.transaction(STORE).objectStore(STORE).getAll();
          req.onsuccess = () => {
            for (const row of req.result as Row[]) {
              urls[row.id] = URL.createObjectURL(row.blob);
            }
            notify();
            resolve();
          };
          req.onerror = () => reject(req.error);
        })
    )
    .catch(() => undefined);
  return loaded;
}

/** The clip he chose for this slot, or '' when the bundled one should play. */
export function customClipUrl(slot: string): string {
  return urls[slot] || '';
}

export async function setCustomClip(slot: string, file: File): Promise<void> {
  if (!/^video\/(mp4|webm)$/.test(file.type)) throw new Error('Please choose an MP4 or WebM video.');
  if (file.size > CLIP_MAX_BYTES) throw new Error('That video is too big (40 MB max).');
  const row: Row = { id: slot, name: file.name, type: file.type, blob: file, at: Date.now() };
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(row);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  if (urls[slot]) URL.revokeObjectURL(urls[slot]);
  urls[slot] = URL.createObjectURL(file);
  notify();
}

export async function removeCustomClip(slot: string): Promise<void> {
  const db = await open();
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(slot);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
  if (urls[slot]) URL.revokeObjectURL(urls[slot]);
  delete urls[slot];
  notify();
}

export function useCustomClips(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const fn = () => setVersion((v) => v + 1);
    listeners.add(fn);
    void loadCustomClips().then(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);
  return version;
}

if (typeof indexedDB !== 'undefined') {
  void loadCustomClips();
}
