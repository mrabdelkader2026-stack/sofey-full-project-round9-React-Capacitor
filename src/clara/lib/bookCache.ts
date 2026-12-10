// @ts-nocheck -- ported verbatim from the original Clara app
/**
 * Offline storage for audiobooks using the Cache Storage API (available in
 * the Android WebView and modern browsers). Books saved here can be opened
 * and narrated with the phone's voice without internet.
 */
import { authFetch } from './backend';
import { isNetworkError, markBackendUnreachable } from './connectivity';

const CACHE = 'clara-books-v1';
const INDEX_KEY = 'clara_books_offline_v1';
const keyUrl = (path: string) => `https://offline.clara.local${path}`;

export interface OfflineBook {
  id: number;
  title: string;
  author?: string;
  savedAt: string;
}

const hasCache = () => typeof caches !== 'undefined';

async function putJson(path: string, data: unknown) {
  if (!hasCache()) return;
  const cache = await caches.open(CACHE);
  await cache.put(keyUrl(path), new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } }));
}

async function getJson<T>(path: string): Promise<T | null> {
  if (!hasCache()) return null;
  const cache = await caches.open(CACHE);
  const hit = await cache.match(keyUrl(path));
  return hit ? ((await hit.json()) as T) : null;
}

/** Network first, cache fallback, for /api/books/... GET requests. */
export async function booksJson<T>(path: string): Promise<T> {
  try {
    const res = await authFetch(path);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Request failed.');
    void putJson(path, data).catch(() => undefined);
    return data as T;
  } catch (err) {
    if (isNetworkError(err)) markBackendUnreachable();
    const cached = await getJson<T>(path).catch(() => null);
    if (cached) return cached;
    throw isNetworkError(err) ? new Error('You are offline and this book has not been saved yet.') : err;
  }
}

export function listOfflineBooks(): OfflineBook[] {
  try {
    return JSON.parse(localStorage.getItem(INDEX_KEY) || '[]');
  } catch {
    return [];
  }
}

export function isBookOffline(id: number): boolean {
  return listOfflineBooks().some((b) => b.id === id);
}

/** Downloads every chapter and stores them for offline reading. */
export async function saveBookOffline(id: number, title: string, author?: string): Promise<void> {
  if (!hasCache()) throw new Error('Offline storage is not available on this device.');
  const res = await authFetch(`/api/books/${id}/full`);
  const data = (await res.json()) as {
    error?: string;
    title: string;
    chapters: Array<{ title: string; passages: string[] }>;
  };
  if (!res.ok) throw new Error(data.error || 'Download failed.');
  await putJson(`/api/books/${id}`, {
    id,
    title: data.title,
    chapters: data.chapters.map((c) => ({ title: c.title, passageCount: c.passages.length })),
  });
  await Promise.all(
    data.chapters.map((c, i) => putJson(`/api/books/${id}/chapters/${i}`, { index: i, title: c.title, passages: c.passages }))
  );
  const list = listOfflineBooks().filter((b) => b.id !== id);
  list.unshift({ id, title, author, savedAt: new Date().toISOString() });
  localStorage.setItem(INDEX_KEY, JSON.stringify(list));
}

export async function removeOfflineBook(id: number): Promise<void> {
  localStorage.setItem(INDEX_KEY, JSON.stringify(listOfflineBooks().filter((b) => b.id !== id)));
  if (!hasCache()) return;
  const cache = await caches.open(CACHE);
  const keys = await cache.keys();
  await Promise.all(keys.filter((k) => k.url.endsWith(`/api/books/${id}`) || k.url.includes(`/api/books/${id}/`)).map((k) => cache.delete(k)));
}
