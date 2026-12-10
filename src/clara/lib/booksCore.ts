// @ts-nocheck -- ported verbatim from the original Clara app
/**
 * Public-domain audiobook support shared by the server and the phone's direct
 * mode: book search (Gutendex, with a curated offline fallback) and Project
 * Gutenberg plain-text fetching, cleaned and split into chapters and passages.
 */
import { Chapter, stripGutenberg, toChapters } from './bookText';

export interface BookSummary {
  id: number;
  title: string;
  author: string;
  language?: string;
}

/** Shown when Gutendex is unreachable, and as the "Popular classics" shelf. */
export const CLASSICS: BookSummary[] = [
  { id: 1342, title: 'Pride and Prejudice', author: 'Jane Austen' },
  { id: 84, title: 'Frankenstein', author: 'Mary Shelley' },
  { id: 1661, title: 'The Adventures of Sherlock Holmes', author: 'Arthur Conan Doyle' },
  { id: 11, title: "Alice's Adventures in Wonderland", author: 'Lewis Carroll' },
  { id: 1513, title: 'Romeo and Juliet', author: 'William Shakespeare' },
  { id: 64317, title: 'The Great Gatsby', author: 'F. Scott Fitzgerald' },
  { id: 2701, title: 'Moby Dick', author: 'Herman Melville' },
  { id: 1260, title: 'Jane Eyre', author: 'Charlotte Bronte' },
  { id: 768, title: 'Wuthering Heights', author: 'Emily Bronte' },
  { id: 98, title: 'A Tale of Two Cities', author: 'Charles Dickens' },
  { id: 46, title: 'A Christmas Carol', author: 'Charles Dickens' },
  { id: 120, title: 'Treasure Island', author: 'Robert Louis Stevenson' },
  { id: 345, title: 'Dracula', author: 'Bram Stoker' },
  { id: 174, title: 'The Picture of Dorian Gray', author: 'Oscar Wilde' },
  { id: 2591, title: "Grimms' Fairy Tales", author: 'Jacob and Wilhelm Grimm' },
  { id: 16, title: 'Peter Pan', author: 'J. M. Barrie' },
  { id: 55, title: 'The Wonderful Wizard of Oz', author: 'L. Frank Baum' },
  { id: 236, title: 'The Jungle Book', author: 'Rudyard Kipling' },
  { id: 1952, title: 'The Yellow Wallpaper', author: 'Charlotte Perkins Gilman' },
  { id: 2600, title: 'War and Peace', author: 'Leo Tolstoy' },
];

const MAX_BOOK_BYTES = 6_000_000;
const cache = new Map<number, { title: string; chapters: Chapter[]; at: number }>();
const CACHE_LIMIT = 8;

function mirrorPath(id: number): string {
  const s = String(id);
  if (s.length === 1) return `0/${s}`;
  return `${s.slice(0, -1).split('').join('/')}/${s}`;
}

function candidateUrls(id: number): string[] {
  const dir = mirrorPath(id);
  return [
    `https://www.gutenberg.org/cache/epub/${id}/pg${id}.txt`,
    `https://www.gutenberg.org/ebooks/${id}.txt.utf-8`,
    `https://gutenberg.pglaf.org/${dir}/${id}-0.txt`,
    `https://gutenberg.pglaf.org/${dir}/${id}.txt`,
    `https://gutenberg.pglaf.org/${dir}/${id}-8.txt`,
  ];
}

/** Downloads a URL as text. The server uses fetch(); the phone uses native HTTP (no CORS). */
export type TextFetcher = (url: string, accept: 'text' | 'json', timeoutMs: number) => Promise<string | null>;

/** Default fetcher for Node and browsers. */
export const fetchTextDefault: TextFetcher = async (url, accept, timeoutMs) => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: accept === 'json' ? { Accept: 'application/json' } : { 'User-Agent': 'ClaraAssistant/1.0 (audiobook reader)' },
    });
    const type = res.headers.get('content-type') || '';
    if (!res.ok || !type.includes(accept === 'json' ? 'json' : 'text/plain')) return null;
    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_BOOK_BYTES) return null;
    const utf8 = new TextDecoder('utf-8').decode(buf);
    // "-8" files are Latin-1; fall back if UTF-8 decoding produced replacement chars.
    return utf8.includes('\uFFFD') ? new TextDecoder('latin1').decode(buf) : utf8;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

export async function loadBook(
  id: number,
  fetchText: TextFetcher = fetchTextDefault
): Promise<{ title: string; chapters: Chapter[] } | null> {
  const hit = cache.get(id);
  if (hit) return hit;
  for (const url of candidateUrls(id)) {
    const raw = await fetchText(url, 'text', 20_000);
    if (!raw) continue;
    const titleMatch = raw.match(/^Title:\s*(.+)$/m);
    const title = titleMatch?.[1]?.trim() || CLASSICS.find((b) => b.id === id)?.title || `Book ${id}`;
    const chapters = toChapters(stripGutenberg(raw));
    if (!chapters.length) continue;
    const entry = { title, chapters, at: Date.now() };
    cache.set(id, entry);
    if (cache.size > CACHE_LIMIT) {
      const oldest = [...cache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      cache.delete(oldest[0]);
    }
    return entry;
  }
  return null;
}

export async function searchGutendex(query: string, fetchText: TextFetcher = fetchTextDefault): Promise<BookSummary[] | null> {
  const raw = await fetchText(`https://gutendex.com/books?languages=en&search=${encodeURIComponent(query)}`, 'json', 12_000);
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as {
      results?: Array<{ id: number; title: string; authors?: Array<{ name: string }>; languages?: string[] }>;
    };
    return (data.results || []).slice(0, 20).map((b) => ({
      id: b.id,
      title: b.title,
      author: (b.authors?.[0]?.name || 'Unknown').split(', ').reverse().join(' '),
      language: b.languages?.[0],
    }));
  } catch {
    return null;
  }
}

/**
 * Same routes as the server's /api/books router, as a plain function so the
 * phone can answer them itself. Returns null for paths it doesn't handle.
 */
export async function booksRoute(
  subPath: string,
  query: URLSearchParams,
  fetchText: TextFetcher = fetchTextDefault
): Promise<{ status: number; body: unknown } | null> {
  if (subPath === '/search') {
    const q = String(query.get('q') || '').trim().slice(0, 100);
    if (!q) return { status: 200, body: { results: CLASSICS, source: 'classics' } };
    const live = await searchGutendex(q, fetchText);
    if (live) return { status: 200, body: { results: live, source: 'gutendex' } };
    const needle = q.toLowerCase();
    const local = CLASSICS.filter(
      (b) => b.title.toLowerCase().includes(needle) || b.author.toLowerCase().includes(needle)
    );
    return { status: 200, body: { results: local, source: 'classics', notice: 'Online catalog unavailable; showing matching classics.' } };
  }
  const m = /^\/(\d+)(?:\/(full)|\/chapters\/(\d+))?$/.exec(subPath);
  if (!m) return null;
  const id = Number(m[1]);
  if (!Number.isInteger(id) || id <= 0 || id > 10_000_000) return { status: 400, body: { error: 'Invalid book id.' } };
  const book = await loadBook(id, fetchText);
  if (!book) return { status: 502, body: { error: 'Could not download this book right now. Try another title.' } };
  if (m[2]) return { status: 200, body: { id, title: book.title, chapters: book.chapters } };
  if (m[3] !== undefined) {
    const n = Number(m[3]);
    const chapter = book.chapters[n];
    if (!chapter) return { status: 404, body: { error: 'Chapter not found.' } };
    return { status: 200, body: { index: n, title: chapter.title, passages: chapter.passages } };
  }
  return {
    status: 200,
    body: { id, title: book.title, chapters: book.chapters.map((c) => ({ title: c.title, passageCount: c.passages.length })) },
  };
}
