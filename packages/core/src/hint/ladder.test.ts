import { describe, expect, test } from 'vitest';
import { hintLadder } from './ladder.ts';

const KEY = 'L01:i1';
const letters = (pattern: string) => [...pattern].filter((c) => /[\p{L}\p{N}]/u.test(c));
const revealed = (pattern: string) => letters(pattern).filter((c) => c !== '_').length;

describe('hintLadder steps', () => {
  test('gap at home gives an initials step and one more step', () => {
    const steps = hintLadder('gap', 'at home', KEY);
    expect(steps).toHaveLength(2);
    expect(steps[0]).toEqual({ pattern: 'a_ h___', hints: 'initials' });
    expect(steps[1]?.hints).toBe('more');
  });

  test('every next step adds exactly one letter and counts as more', () => {
    const steps = hintLadder('translate', 'I would like to stay', KEY);
    steps.slice(1).forEach((step, i) => {
      const previous = steps[i]?.pattern ?? '';
      expect(step.hints).toBe('more');
      expect(revealed(step.pattern)).toBe(revealed(previous) + 1);
      [...previous].forEach((c, at) => {
        if (c !== '_') expect(step.pattern[at]).toBe(c);
      });
    });
  });

  test('the last step reveals exactly half of the letters', () => {
    const steps = hintLadder('translate', 'I would like to stay', KEY);
    expect(steps).toHaveLength(4);
    expect(revealed(steps[0]?.pattern ?? '')).toBe(5);
    expect(revealed(steps[3]?.pattern ?? '')).toBe(8);
  });
});

describe('hintLadder key', () => {
  test('the same key gives the same ladder', () => {
    expect(hintLadder('translate', 'remember everything', KEY)).toEqual(hintLadder('translate', 'remember everything', KEY));
  });

  test('another key gives another step 2', () => {
    const a = hintLadder('translate', 'remember everything', 'L01:i1')[1]?.pattern;
    const b = hintLadder('translate', 'remember everything', 'L01:i2')[1]?.pattern;
    expect(a).toBeDefined();
    expect(b).toBeDefined();
    expect(a).not.toBe(b);
  });
});

describe('hintLadder short answers', () => {
  test.each([
    ['in', [{ pattern: 'i_', hints: 'initials' }]],
    ['a', [{ pattern: 'a', hints: 'more' }]],
    ['I am', [{ pattern: 'I a_', hints: 'more' }]],
    ['Go!', [{ pattern: 'G_!', hints: 'initials' }]],
  ])('%s', (answer, expected) => {
    expect(hintLadder('translate', answer, KEY)).toEqual(expected);
  });
});

describe('hintLadder characters', () => {
  test.each([
    ['1990', '1___'],
    ["don't", "d__'_"],
    ['well-known', 'w___-_____'],
  ])('%s has first step %s', (answer, pattern) => {
    expect(hintLadder('translate', answer, KEY)[0]?.pattern).toBe(pattern);
  });
});

describe('hintLadder types', () => {
  test('vocab drops the leading to', () => {
    expect(hintLadder('vocab', 'to wake up', KEY)[0]?.pattern).toBe('w___ u_');
  });

  test('vocab drops a leading article in any case', () => {
    expect(hintLadder('vocab', 'An apple', KEY)[0]?.pattern).toBe('a____');
    expect(hintLadder('vocab', 'A dog', KEY)[0]?.pattern).toBe('d__');
  });

  test('fix keeps only the words not in the shown sentence', () => {
    const steps = hintLadder('fix', "She doesn't like it", KEY, 'She don’t like it');
    expect(steps[0]).toEqual({ pattern: "d____'_", hints: 'initials' });
  });

  test('fix with the shown words only gives the note step', () => {
    expect(hintLadder('fix', 'She don’t like it', KEY, "she don't like it")).toEqual([{ pattern: '', hints: 'initials' }]);
  });

  test('fix with kept words that hold no letter gives the note step', () => {
    expect(hintLadder('fix', 'He is here - really', KEY, 'He is here really')).toEqual([{ pattern: '', hints: 'initials' }]);
  });

  test('another type with no letter in the hint text gives no steps', () => {
    expect(hintLadder('gap', '?', KEY)).toEqual([]);
  });

  test('fix without a shown sentence keeps every word', () => {
    expect(hintLadder('fix', 'at home', KEY)[0]?.pattern).toBe('a_ h___');
  });

  test('fix keeps a word that occurs more often in the answer than in the shown sentence', () => {
    expect(hintLadder('fix', 'She is the best student in the class', KEY, 'She is best student in the class')).toEqual([
      { pattern: 't__', hints: 'initials' },
    ]);
  });

  test('fix pairs a shown word with its identical copy first', () => {
    expect(hintLadder('fix', 'The dog saw the cat', KEY, 'dog saw the cat')).toEqual([{ pattern: 'T__', hints: 'initials' }]);
    expect(hintLadder('fix', 'The dog saw the cat', KEY, 'The dog saw cat')).toEqual([{ pattern: 't__', hints: 'initials' }]);
    expect(hintLadder('fix', 'Yes, I said yes.', KEY, 'I said yes.')).toEqual([{ pattern: 'Y__,', hints: 'initials' }]);
  });

  test('the limit counts the letters of the vocab text without the article', () => {
    expect(hintLadder('vocab', 'to wake up', KEY)).toHaveLength(2);
  });

  test('the limit counts the letters of the kept fix words only', () => {
    expect(hintLadder('fix', 'I have a car', KEY, 'I have car')).toEqual([{ pattern: 'a', hints: 'more' }]);
  });

  test('choice gives no steps', () => {
    expect(hintLadder('choice', 'at home', KEY)).toEqual([]);
  });
});
