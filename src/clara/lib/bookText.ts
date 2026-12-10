// @ts-nocheck -- ported verbatim from the original Clara app
/**
 * Pure text helpers shared by the server (Gutenberg books) and the app
 * (uploaded or pasted .txt files): cleanup, chapter detection and splitting
 * into short passages that fit one text-to-speech request.
 */
export interface Chapter {
  title: string;
  passages: string[];
}

export const PASSAGE_MAX = 1000; // stays under the 1,200-char TTS limit

/** Removes the Project Gutenberg licence header and footer. */
export function stripGutenberg(raw: string): string {
  let text = raw.replace(/\r\n/g, '\n');
  const start = text.search(/\*\*\*\s*START OF (THE|THIS) PROJECT GUTENBERG[^\n]*\n/i);
  if (start >= 0) text = text.slice(text.indexOf('\n', start) + 1);
  const end = text.search(/\*\*\*\s*END OF (THE|THIS) PROJECT GUTENBERG/i);
  if (end >= 0) text = text.slice(0, end);
  return text.trim();
}

/** Splits text into passages at paragraph, then sentence boundaries. */
export function toPassages(text: string, max = PASSAGE_MAX): string[] {
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, ' ').replace(/[_*]/g, '').trim())
    .filter(Boolean);
  const out: string[] = [];
  let current = '';
  const push = () => {
    if (current.trim()) out.push(current.trim());
    current = '';
  };
  for (const para of paragraphs) {
    const pieces =
      para.length <= max ? [para] : para.match(/[^.!?;]+[.!?;]+["')\]]*\s*|[^.!?;]+$/g) || [para];
    for (let piece of pieces) {
      while (piece.length > max) {
        const cut = piece.lastIndexOf(' ', max);
        const at = cut > max / 2 ? cut : max;
        if (current) push();
        out.push(piece.slice(0, at).trim());
        piece = piece.slice(at);
      }
      if ((current + ' ' + piece).length > max) push();
      current = current ? `${current}${current.endsWith(' ') ? '' : ' '}${piece}` : piece;
    }
    if (current.length > max * 0.6) push();
  }
  push();
  return out;
}

const CHAPTER_RE =
  /^[ \t]*(?:(?:CHAPTER|Chapter|BOOK|Book|PART|Part|LETTER|Letter|STAVE|Stave|ACT|Act)[ \t]+(?:[IVXLCDM]+|\d+|[A-Z][a-z]+)\b[^\n]{0,80}|[IVXLC]+\.(?:[ \t]+[A-Z][A-Z'’ ,.-]{2,80})?)[ \t]*$/gm;

/** Splits a book into chapters; falls back to fixed-size parts. */
export function toChapters(text: string): Chapter[] {
  const marks: Array<{ index: number; end: number; title: string }> = [];
  for (const m of text.matchAll(CHAPTER_RE)) {
    marks.push({
      index: m.index ?? 0,
      end: (m.index ?? 0) + m[0].length,
      title: m[0].trim().replace(/\s+/g, ' '),
    });
  }
  // Ignore table-of-contents clusters: keep marks with real content after them.
  const real = marks.filter((m, i) => {
    const next = marks[i + 1]?.index ?? text.length;
    return next - m.index > 1500;
  });
  if (real.length >= 2) {
    const chapters: Chapter[] = [];
    const intro = text.slice(0, real[0].index).trim();
    if (intro.length > 1500) chapters.push({ title: 'Opening', passages: toPassages(intro) });
    real.forEach((m, i) => {
      const body = text.slice(m.end, real[i + 1]?.index ?? text.length);
      let title = m.title;
      let rest = body;
      // Use a short subtitle line ("The Pool of Tears") as part of the title.
      const sub = /^\s*([^\n]{3,60})\n\s*\n/.exec(body);
      if (sub && !/[.!?,;:]$/.test(sub[1].trim()) && sub[1].trim().split(' ').length <= 8) {
        title = `${title.replace(/\.$/, '')}: ${sub[1].trim().replace(/[_*]/g, '')}`;
        rest = body.slice(sub[0].length);
      }
      const passages = toPassages(rest);
      if (passages.length) chapters.push({ title: title.slice(0, 90), passages });
    });
    return chapters;
  }
  const all = toPassages(text);
  const size = 40;
  const parts: Chapter[] = [];
  for (let i = 0; i < all.length; i += size) {
    parts.push({ title: `Part ${parts.length + 1}`, passages: all.slice(i, i + size) });
  }
  return parts;
}

