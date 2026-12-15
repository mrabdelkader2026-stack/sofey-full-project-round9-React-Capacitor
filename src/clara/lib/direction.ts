/**
 * Text direction for mixed Arabic/English content.
 *
 * The shell no longer mirrors itself, so every piece of text has to say which
 * way it runs. `dir="auto"` guesses from the first strong character, which is
 * why an English sentence inside an Arabic message came out with its
 * punctuation on the wrong side. These helpers look at each run instead.
 */

const ARABIC = /[\u0591-\u07FF\u08A0-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const LATIN = /[A-Za-z\u00C0-\u024F]/;

export type TextDir = 'rtl' | 'ltr';

export interface TextRun {
  text: string;
  dir: TextDir;
}

/** Direction of the first strong character, falling back to left-to-right. */
export function dirOf(text: string): TextDir {
  for (const ch of text || '') {
    if (ARABIC.test(ch)) return 'rtl';
    if (LATIN.test(ch)) return 'ltr';
  }
  return 'ltr';
}

/**
 * Splits a message into runs of one script each, so every run can carry its own
 * `dir`. Spaces, digits and punctuation stay with the run they follow: breaking
 * on them would move a full stop to the other end of the line.
 */
export function splitRuns(text: string): TextRun[] {
  const source = text || '';
  const runs: TextRun[] = [];
  let current = '';
  let currentDir: TextDir | null = null;

  const flush = () => {
    if (current) runs.push({ text: current, dir: currentDir ?? 'ltr' });
    current = '';
  };

  for (const ch of source) {
    let dir: TextDir | null = null;
    if (ARABIC.test(ch)) dir = 'rtl';
    else if (LATIN.test(ch)) dir = 'ltr';

    if (dir === null) {
      current += ch;
      continue;
    }
    if (currentDir === null) {
      currentDir = dir;
      current += ch;
      continue;
    }
    if (dir !== currentDir) {
      flush();
      currentDir = dir;
      current = ch;
      continue;
    }
    current += ch;
  }
  flush();

  return runs.length ? runs : [{ text: source, dir: 'ltr' }];
}
