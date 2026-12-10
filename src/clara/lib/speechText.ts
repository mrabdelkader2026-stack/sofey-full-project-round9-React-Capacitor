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
