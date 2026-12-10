/**
 * Your own looks: MP4 / WebM videos, GIFs or JPG/PNG/WebP pictures you add from the phone.
 * Files stay on this device (IndexedDB), so they work offline and use no server.
 */
import { useEffect, useState } from 'react';

export interface CustomLook {
  id: string; // 'custom:<n>'
  name: string;
  kind: 'video' | 'image';
  url: string; // object URL for this session
}

const DB = 'clara_custom_looks';
const STORE = 'files';
export const ACCEPT = 'video/mp4,video/webm,image/gif,image/jpeg,image/png,image/webp';
export const MAX_BYTES = 60 * 1024 * 1024;

let cache: CustomLook[] = [];
let loaded: Promise<void> | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

type Row = { id: string; name: string; type: string; blob: Blob; at: number };

async function all(): Promise<Row[]> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE).objectStore(STORE).getAll();
    req.onsuccess = () => resolve((req.result as Row[]).sort((a, b) => a.at - b.at));
    req.onerror = () => reject(req.error);
  });
}

const toLook = (r: Row): CustomLook => ({
  id: r.id,
  name: r.name,
  kind: r.type.startsWith('video/') ? 'video' : 'image',
  url: URL.createObjectURL(r.blob),
});

export function loadCustomLooks(): Promise<void> {
  if (typeof indexedDB === 'undefined') return Promise.resolve();
  loaded ||= all()
    .then((rows) => {
      cache = rows.map(toLook);
      notify();
    })
    .catch(() => undefined);
  return loaded;
}

export function getCustomLook(id: string): CustomLook | undefined {
  return cache.find((l) => l.id === id);
}
export const isCustomLook = (id: string) => id.startsWith('custom:');

export async function addCustomLook(file: File): Promise<CustomLook> {
  if (!/^(video\/(mp4|webm)|image\/(gif|jpeg|png|webp))$/.test(file.type)) {
    throw new Error('Please choose an MP4 video, a GIF or a JPG/PNG picture.');
  }
  if (file.size > MAX_BYTES) throw new Error('That file is too big (60 MB max).');
  const row: Row = {
    id: `custom:${Date.now()}`,
    name: file.name.replace(/\.[^.]+$/, '').slice(0, 30) || 'My look',
    type: file.type,
    blob: file,
    at: Date.now(),
  };
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(row);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  const look = toLook(row);
  cache = [...cache, look];
  notify();
  return look;
}

export async function removeCustomLook(id: string) {
  const db = await open();
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
  const gone = cache.find((l) => l.id === id);
  if (gone) URL.revokeObjectURL(gone.url);
  cache = cache.filter((l) => l.id !== id);
  notify();
}

export function useCustomLooks(): CustomLook[] {
  const [list, setList] = useState<CustomLook[]>(cache);
  useEffect(() => {
    const fn = () => setList([...cache]);
    listeners.add(fn);
    void loadCustomLooks().then(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);
  return list;
}
