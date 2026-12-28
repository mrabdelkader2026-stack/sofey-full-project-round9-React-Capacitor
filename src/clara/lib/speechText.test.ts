import { describe, expect, it } from 'vitest';
import { createClauseSplitter, splitClauses, splitForTts } from './speechText';

describe('splitForTts', () => {
  it('splits on Arabic punctuation (۔ ، ؟ ؛)', () => {
    const chunks = splitForTts('أنا بخير۔ إنت عامل إيه؟ تمام، الحمد لله؛ يلا بينا', 20);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join(' ')).toContain('أنا بخير');
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(24);
  });

  it('never cuts mid-word, even when the first word exceeds max', () => {
    const longWord = 'supercalifragilisticexpialidocious';
    const chunks = splitForTts(`${longWord} and then some more words here`, 10);
    expect(chunks[0]).toBe(longWord);
    expect(chunks.join(' ')).toContain('and then');
  });

  it('cuts at the last space before the limit for long sentences', () => {
    const chunks = splitForTts('one two three four five six seven eight nine ten', 15);
    for (const c of chunks) {
      expect(c.length).toBeLessThanOrEqual(15);
      expect(c).not.toMatch(/^\S{1,2}$/); // no word fragments
    }
    expect(chunks.join(' ')).toBe('one two three four five six seven eight nine ten');
  });
});

describe('clause splitter (streaming TTS)', () => {
  it('flushes the first Arabic clause at >= 4 words on ،', () => {
    const s = createClauseSplitter();
    expect(s.push('تمام،')).toEqual([]); // 1 word, boundary not yet followed by space
    expect(s.push('تمام، أنا هنا معاك')).toEqual([]); // no boundary after 4 words yet
    expect(s.push('تمام، أنا هنا معاك دلوقتي، وبعدين')).toEqual(['تمام، أنا هنا معاك دلوقتي،']);
  });

  it('needs >= 6 words for later clauses', () => {
    const s = createClauseSplitter();
    const first = s.push('أنا هنا معاك دلوقتي حالا، وبعدين نكمل كلامنا سوا');
    expect(first).toEqual(['أنا هنا معاك دلوقتي حالا،']);
    // 4 more words + boundary: not enough for the second clause.
    expect(s.push('أنا هنا معاك دلوقتي حالا، وبعدين نكمل كلامنا سوا، لسه')).toEqual([]);
    expect(s.flush()).toEqual(['وبعدين نكمل كلامنا سوا، لسه']);
  });

  it('splits on ۔ ؟ . ! ؛ and newline', () => {
    expect(splitClauses('أنا بخير والحمد لله دايما۔ إنت عامل إيه النهارده؟')).toEqual([
      'أنا بخير والحمد لله دايما۔',
      'إنت عامل إيه النهارده؟',
    ]);
    const s = createClauseSplitter();
    expect(s.push('one two three four five\nsix seven')).toEqual(['one two three four five']);
  });

  it('caps a punctuation-free clause at 16 words, never mid-word', () => {
    const words = Array.from({ length: 20 }, (_, i) => `w${i + 1}`);
    const s = createClauseSplitter();
    const out = s.push(`${words.join(' ')} `);
    expect(out).toHaveLength(1);
    expect(out[0]!.split(' ')).toHaveLength(16);
    expect(s.flush()).toEqual(['w17 w18 w19 w20']);
  });

  it('does not count a word still being streamed', () => {
    const s = createClauseSplitter();
    // 15 complete words + a partial 16th: no cap flush yet.
    const fifteen = Array.from({ length: 15 }, (_, i) => `w${i + 1}`).join(' ');
    expect(s.push(`${fifteen} part`)).toEqual([]);
    // The 16th word completes and a 17th starts: cap fires at 16 complete.
    const out = s.push(`${fifteen} partial w17`);
    expect(out).toHaveLength(1);
    expect(out[0]!.split(' ')).toHaveLength(16);
    expect(out[0]).toContain('partial');
  });

  it('flush returns a short reply whole and handles final text longer than the stream', () => {
    const s = createClauseSplitter();
    expect(s.push('تمام يا حبيبي')).toEqual([]);
    expect(s.flush('تمام يا حبيبي، أنا جاي')).toEqual(['تمام يا حبيبي، أنا جاي']);
    expect(splitClauses('hi there')).toEqual(['hi there']);
    expect(splitClauses('')).toEqual([]);
  });

  it('ignores a stream reset instead of re-emitting', () => {
    const s = createClauseSplitter();
    s.push('one two three four five, six');
    expect(s.push('one')).toEqual([]);
  });
});
