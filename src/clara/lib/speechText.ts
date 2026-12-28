// @ts-nocheck -- ported verbatim from the original Clara app
/**
 * Shared helpers that turn assistant text into something pleasant to hear.
 *  - cleanForSpeech: removes markdown, emojis and *stage directions* so the
 *    voice never reads out "asterisk smiles asterisk".
 *  - splitForTts: splits into sentences (English and Arabic punctuation) and
 *    packs them into chunks a TTS request can handle, so long replies start
 *    speaking after the first sentence instead of waiting for the whole text.
 */

/** Strips markdown, emojis and *actions* from text meant to be spoken. */
export function cleanForSpeech(text: string): string {
  let out = String(text || '');
  // Fenced code blocks: drop entirely (not speakable).
  out = out.replace(/```[\s\S]*?```/g, ' ');
  // Inline code: keep the words, drop the backticks.
  out = out.replace(/`([^`]*)`/g, '$1');
  // Markdown links/images: keep the label, drop the URL.
  out = out.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1');
  // Bare URLs are not speakable.
  out = out.replace(/https?:\/\/\S+|www\.\S+/g, ' ');
  // *stage directions* and **bold markers**: asterisk-wrapped spans are
  // almost always actions in companion chat ("*smiles*"), so drop them.
  out = out.replace(/\*\*[^*]+\*\*/g, ' ');
  out = out.replace(/\*[^*]+\*/g, ' ');
  // Heading / quote / bullet markers.
  out = out.replace(/^\s{0,3}#{1,6}\s+/gm, '');
  out = out.replace(/^\s{0,3}>\s?/gm, '');
  out = out.replace(/^\s*[-*•]\s+/gm, '');
  // Underscore emphasis: keep the word.
  out = out.replace(/__([^_]+)__/g, '$1');
  out = out.replace(/_([^_]+)_/g, '$1');
  // Emojis and pictographs.
  out = out.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu, '');
  // Collapse the gaps the removals left behind.
  out = out.replace(/[ \t]{2,}/g, ' ');
  out = out.replace(/\n{3,}/g, '\n\n');
  return out.trim();
}

const SENTENCE_END = /[.!?؟؛۔،]["'”’)\]]*\s+/;

/**
 * Splits text into chunks of at most `max` characters, breaking at sentence
 * boundaries (. ? ! ؟ ؛ ۔ ،) so each chunk can be spoken as soon as it is
 * ready. A single over-long sentence is split at a word boundary — never
 * mid-word: if no space exists before the limit, the chunk runs to the next
 * space after it instead of slicing a word in half.
 */
export function splitForTts(text: string, max = 900): string[] {
  const sentences: string[] = [];
  let rest = String(text || '').trim();
  while (rest) {
    const m = rest.match(SENTENCE_END);
    const newline = rest.indexOf('\n');
    let cut = -1;
    if (m && m.index !== undefined) cut = m.index + m[0].length;
    if (newline >= 0 && (cut < 0 || newline < cut)) cut = newline + 1;
    if (cut <= 0) {
      sentences.push(rest);
      break;
    }
    sentences.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  const chunks: string[] = [];
  let current = '';
  for (const rawSentence of sentences) {
    let sentence = rawSentence.trim();
    if (!sentence) continue;
    while (sentence.length > max) {
      let cut = sentence.lastIndexOf(' ', max);
      if (cut <= 0) {
        // No word boundary before the limit: run to the next space after it
        // (chunk slightly over `max`) rather than cutting a word in half.
        // A single word longer than `max` with no space at all stays whole.
        const next = sentence.indexOf(' ', max);
        cut = next > 0 ? next : sentence.length;
      }
      const piece = sentence.slice(0, cut).trim();
      if (current) {
        chunks.push(current);
        current = '';
      }
      chunks.push(piece);
      sentence = sentence.slice(cut).trim();
    }
    const candidate = current ? `${current} ${sentence}` : sentence;
    if (candidate.length > max) {
      if (current) chunks.push(current);
      current = sentence;
    } else {
      current = candidate;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

/* ------------------------------------------------------------------ *
 * Clause streaming: turn a token stream into speakable clauses.
 *
 * The brain streams cumulative text (`onToken(soFar)`); waiting for the
 * whole reply before speaking is the main perceived latency in the
 * offline call. This splitter emits a clause as soon as one is safely
 * complete:
 *   - boundaries: ۔ ؟ ، . ! ؛ ? ; and newline
 *   - the FIRST clause flushes at >= 4 words (fast first audio),
 *     later clauses at >= 6 words (fewer, smoother chunks)
 *   - a clause is capped at 16 words even with no punctuation
 *   - never mid-word: cuts land on punctuation or on a space, and a
 *     word still being streamed (touching the end of the buffer) is
 *     never counted as complete
 * ------------------------------------------------------------------ */

export interface ClauseSplitterOptions {
  firstWords?: number;
  nextWords?: number;
  maxWords?: number;
}

export interface ClauseSplitter {
  /**
   * Feed the cumulative text so far; returns any clauses that became
   * speakable with this update (usually [] or one clause).
   */
  push: (soFar: string) => string[];
  /**
   * End of stream: returns the remaining text as final clause(s), still
   * capped at maxWords and never cut mid-word. Pass the final reply text
   * when it may be longer than the last streamed update.
   */
  flush: (finalText?: string) => string[];
  /** Characters of the stream already emitted as clauses. */
  readonly consumed: number;
  /** Clauses emitted so far. */
  readonly emitted: number;
}

const CLAUSE_PUNCT = new Set(['۔', '؟', '،', '.', '!', '؛', '?', ';', ',']);

function countWords(s: string): number {
  const m = s.match(/\S+/g);
  return m ? m.length : 0;
}

/** Split a finished remainder into <= maxWords pieces at spaces only. */
function capWords(text: string, maxWords: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < words.length; i += maxWords) {
    out.push(words.slice(i, i + maxWords).join(' '));
  }
  return out;
}

export function createClauseSplitter(opts: ClauseSplitterOptions = {}): ClauseSplitter {
  const firstWords = Math.max(1, opts.firstWords ?? 4);
  const nextWords = Math.max(1, opts.nextWords ?? 6);
  const maxWords = Math.max(nextWords, opts.maxWords ?? 16);

  let consumed = 0;
  let emitted = 0;
  let lastSoFar = '';

  const minWords = () => (emitted === 0 ? firstWords : nextWords);

  /**
   * Try to cut one clause off the front of `buffer`.
   * Returns the cut length in chars, or 0 when nothing is speakable yet.
   */
  const tryCut = (buffer: string): number => {
    // 1) Punctuation boundary with enough words before it. The punctuation
    //    must be followed by whitespace, so a boundary at the very end of
    //    the buffer waits one more token (the next word may still attach,
    //    e.g. a decimal point or an ellipsis still arriving).
    for (let i = 0; i < buffer.length; i += 1) {
      const ch = buffer[i] as string;
      const isNewline = ch === '\n';
      if (!isNewline && !CLAUSE_PUNCT.has(ch)) continue;
      const next = buffer[i + 1];
      // A newline is its own boundary; punctuation must be followed by
      // whitespace so a still-arriving word cannot attach to it.
      if (!isNewline && (next === undefined || !/\s/.test(next))) continue;
      if (isNewline && next === undefined) continue;
      // Decimal numbers ("3.5") and ellipses are not clause ends.
      if (ch === '.' && /\d/.test(buffer[i - 1] || '')) continue;
      const clause = buffer.slice(0, i + 1);
      const words = countWords(clause);
      if (words >= minWords()) return i + 1;
      // Too short: keep scanning — this boundary merges into the next clause.
      if (words >= maxWords) return i + 1;
    }
    // 2) Word cap: no usable punctuation, but enough complete words have
    //    arrived. Cut after the maxWords-th complete word (at its space).
    const wordEnds: number[] = [];
    const re = /\S+/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(buffer)) !== null) {
      const end = m.index + m[0].length;
      if (end >= buffer.length) break; // last word may still be streaming
      wordEnds.push(end);
      if (wordEnds.length >= maxWords) return end;
    }
    return 0;
  };

  return {
    get consumed() {
      return consumed;
    },
    get emitted() {
      return emitted;
    },
    push(soFar: string): string[] {
      const text = String(soFar || '');
      if (text.length < lastSoFar.length) return []; // stream reset: ignore
      lastSoFar = text;
      const out: string[] = [];
      for (;;) {
        const buffer = text.slice(consumed);
        const cut = tryCut(buffer);
        if (cut <= 0) break;
        const clause = buffer.slice(0, cut).trim();
        consumed += cut;
        // Swallow the whitespace after the cut so it is never re-counted.
        while (consumed < text.length && /\s/.test(text[consumed] as string)) consumed += 1;
        if (clause) {
          out.push(clause);
          emitted += 1;
        }
      }
      return out;
    },
    flush(finalText?: string): string[] {
      let text = lastSoFar;
      if (typeof finalText === 'string' && finalText.length > text.length && finalText.startsWith(text.slice(0, consumed))) {
        text = finalText;
      }
      const rest = text.slice(consumed).trim();
      consumed = text.length;
      if (!rest) return [];
      const out = capWords(rest, maxWords);
      emitted += out.length;
      return out;
    },
  };
}

/** One-shot convenience: split a complete reply into streaming clauses. */
export function splitClauses(text: string, opts: ClauseSplitterOptions = {}): string[] {
  const splitter = createClauseSplitter(opts);
  return [...splitter.push(String(text || '')), ...splitter.flush()];
}
