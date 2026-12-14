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

const SENTENCE_END = /[.!?؟؛]["'”’)\]]*\s+/;

/**
 * Splits text into chunks of at most `max` characters, breaking at sentence
 * boundaries (. ? ! ؟ ؛) so each chunk can be spoken as soon as it is ready.
 * A single over-long sentence is split at the last space before the limit.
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
      if (cut < Math.floor(max / 2)) cut = max;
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

/**
 * Splits the very first spoken chunk at a comma or conjunction once the clause
 * is longer than a few words, so she starts talking on the first idea instead
 * of waiting for a full sentence. The rest of the reply keeps normal sentence
 * boundaries.
 */
export function splitFirstClause(text: string, minWords = 4): { first: string; rest: string } {
  const clean = String(text || '').trim();
  if (!clean) return { first: '', rest: '' };
  const separators = /([,،;؛]|\s+(?:and|but|so|because|then|or|و|بس|لأن|علشان|عشان)\s+)/i;
  const match = separators.exec(clean);
  if (match && match.index > 0) {
    const head = clean.slice(0, match.index).trim();
    if (head.split(/\s+/).length >= minWords) {
      return { first: head, rest: clean.slice(match.index + match[0].length).trim() };
    }
  }
  // No usable clause: fall back to the first sentence if it is short enough to start on.
  const sentence = /^[^.!?؟\n]{1,90}[.!?؟]/.exec(clean);
  if (sentence) return { first: sentence[0].trim(), rest: clean.slice(sentence[0].length).trim() };
  return { first: clean, rest: '' };
}


/**
 * Feeds tokens in and emits complete sentences as they form, plus the tail when
 * the stream ends. Used by the call so the first sentence is spoken while the
 * model is still generating the rest.
 */
export function createSentenceStream(onSentence: (sentence: string) => void, minChars = 12) {
  let buffer = '';
  let emitted = 0;
  let first = true;
  const flushTail = () => {
    const rest = buffer.trim();
    buffer = '';
    if (rest.length >= 1) {
      emitted += rest.length;
      onSentence(rest);
    }
  };
  return {
    /** Returns true when at least one sentence was emitted by this chunk. */
    push(chunk: string): boolean {
      const before = emitted;
      buffer += chunk;
      for (;;) {
        const boundary = /[.!?؟\n]/.exec(buffer);
        if (!boundary) break;
        const cut = boundary.index + 1;
        const sentence = buffer.slice(0, cut).trim();
        buffer = buffer.slice(cut);
        if (sentence.length < minChars && !/[.!?؟]/.test(sentence)) continue;
        if (first) {
          first = false;
          const { first: head, rest } = splitFirstClause(sentence);
          if (head) { emitted += head.length; onSentence(head); }
          if (rest) { emitted += rest.length; onSentence(rest); }
          continue;
        }
        if (sentence) { emitted += sentence.length; onSentence(sentence); }
      }
      return emitted > before;
    },
    /** Ends the stream: speaks whatever is left. */
    end() { flushTail(); },
    /** How many characters have been handed to the speaker so far. */
    spokenChars: () => emitted,
  };
}
