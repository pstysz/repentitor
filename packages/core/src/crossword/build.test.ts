import { describe, expect, test } from 'vitest';
import homework from '../../../../seed/H01.json' with { type: 'json' };
import lessonSeed from '../../../../seed/L01.json' with { type: 'json' };
import { buildCrossword, lessonSchema } from '../index.ts';
import type { Crossword, CrosswordWord } from './build.ts';

const seedWords = (): CrosswordWord[] =>
  [lessonSchema.parse(lessonSeed), lessonSchema.parse(homework)].flatMap((lesson) =>
    lesson.items.flatMap((item) => (item.kind === 'vocab' ? [{ id: item.id, answer: item.en, clue: item.native }] : [])),
  );

const words = (...answers: string[]): CrosswordWord[] => answers.map((answer, i) => ({ id: `w${i}`, answer, clue: `clue ${i}` }));

const entryOf = (crossword: Crossword, id: string) => {
  const entry = crossword.entries.find((e) => e.id === id);
  if (entry === undefined) throw new Error(`missing entry ${id}`);
  return entry;
};

const runsOf = (line: readonly (string | null)[]): { start: number; length: number }[] => {
  const runs: { start: number; length: number }[] = [];
  let start = -1;
  for (let i = 0; i <= line.length; i += 1) {
    if (line[i] != null) {
      if (start === -1) start = i;
    } else {
      if (start !== -1 && i - start >= 2) runs.push({ start, length: i - start });
      start = -1;
    }
  }
  return runs;
};

const cellKeys = (entry: Crossword['entries'][number]): string[] =>
  [...entry.answer].map((_, i) => (entry.direction === 'across' ? `${entry.row},${entry.col + i}` : `${entry.row + i},${entry.col}`));

const assertConnected = (entries: Crossword['entries']): void => {
  if (entries.length === 0) return;
  const keys = entries.map(cellKeys);
  const seen = new Set<number>([0]);
  const queue = [0];
  while (queue.length > 0) {
    const current = queue.pop() as number;
    keys.forEach((other, i) => {
      if (!seen.has(i) && other.some((k) => keys[current]?.includes(k))) {
        seen.add(i);
        queue.push(i);
      }
    });
  }
  expect(seen.size).toBe(entries.length);
};

const assertValidGrid = (crossword: Crossword): void => {
  const { cells, entries, width, height } = crossword;
  expect(width).toBeLessThanOrEqual(15);
  expect(height).toBeLessThanOrEqual(15);
  expect(cells).toHaveLength(height);
  for (const row of cells) expect(row).toHaveLength(width);
  if (entries.length > 0) {
    expect(cells.some((row) => row.some((c) => c !== null))).toBe(true);
    expect(cells[0]?.some((c) => c !== null)).toBe(true);
    expect(cells[height - 1]?.some((c) => c !== null)).toBe(true);
    expect(cells.some((row) => row[0] != null)).toBe(true);
    expect(cells.some((row) => row[width - 1] != null)).toBe(true);
  }
  const covered = new Set<string>();
  for (const entry of entries) {
    [...entry.answer].forEach((letter, i) => {
      const row = entry.direction === 'across' ? entry.row : entry.row + i;
      const col = entry.direction === 'across' ? entry.col + i : entry.col;
      expect(cells[row]?.[col]).toBe(letter);
      covered.add(`${row},${col}`);
    });
  }
  const letterCells = cells.flatMap((row, r) => row.flatMap((c, col) => (c === null ? [] : [`${r},${col}`])));
  expect([...covered].sort()).toEqual(letterCells.sort());
  const expectedRuns: string[] = [];
  cells.forEach((row, r) => {
    for (const run of runsOf(row)) expectedRuns.push(`across,${r},${run.start},${run.length}`);
  });
  for (let col = 0; col < width; col += 1) {
    for (const run of runsOf(cells.map((row) => row[col] ?? null))) expectedRuns.push(`down,${run.start},${col},${run.length}`);
  }
  const entryRuns = entries.map((e) => `${e.direction},${e.row},${e.col},${e.answer.length}`);
  expect(entryRuns.sort()).toEqual(expectedRuns.sort());
  assertConnected(entries);
};

describe('buildCrossword', () => {
  test('builds the seed vocabulary', () => {
    const crossword = buildCrossword(seedWords(), 1);
    assertValidGrid(crossword);
    expect(entryOf(crossword, 'H01-v01')).toMatchObject({
      row: 3,
      col: 0,
      direction: 'across',
      number: 2,
      answer: 'DEADLINE',
    });
    expect(entryOf(crossword, 'L01-v01')).toMatchObject({
      row: 0,
      col: 1,
      direction: 'down',
      number: 1,
      answer: 'WAKEUP',
      enumeration: [4, 2],
    });
    expect(crossword.width).toBe(8);
    expect(crossword.height).toBe(6);
    expect(crossword.skipped).toEqual([]);
  });

  test('normalises answers', () => {
    const crossword = buildCrossword(
      [
        { id: 'a', answer: "o'clock", clue: '' },
        { id: 'b', answer: 'well-known', clue: '' },
        { id: 'c', answer: 'Don’t', clue: '' },
      ],
      1,
    );
    assertValidGrid(crossword);
    expect(entryOf(crossword, 'a').answer).toBe('OCLOCK');
    expect(entryOf(crossword, 'a').enumeration).toEqual([6]);
    expect(entryOf(crossword, 'b').answer).toBe('WELLKNOWN');
    expect(entryOf(crossword, 'b').enumeration).toEqual([4, 5]);
    expect(entryOf(crossword, 'c').answer).toBe('DONT');
    expect(entryOf(crossword, 'c').enumeration).toEqual([4]);
  });

  test('skips bad answers', () => {
    const crossword = buildCrossword(
      [
        { id: 'accent', answer: 'café', clue: '' },
        { id: 'digit', answer: '2 pm', clue: '' },
        { id: 'short', answer: 'a', clue: '' },
        { id: 'long', answer: 'abcdefghijklmnop', clue: '' },
        { id: 'first', answer: 'Wake up', clue: '' },
        { id: 'again', answer: 'Wake up', clue: '' },
        { id: 'other', answer: 'update', clue: '' },
        { id: 'empty', answer: '', clue: '' },
        { id: 'hyphen', answer: '-', clue: '' },
        { id: 'quote', answer: "'", clue: '' },
        { id: 'longDigit', answer: 'abcdefghijklmnop1', clue: '' },
        { id: 'cafe1', answer: 'café', clue: '' },
        { id: 'cafe2', answer: 'café', clue: '' },
        { id: 'sharpS', answer: 'straße', clue: '' },
        { id: 'ligature', answer: '\ufb01sh', clue: '' },
      ],
      1,
    );
    assertValidGrid(crossword);
    expect(crossword.skipped).toEqual([
      { id: 'accent', reason: 'chars' },
      { id: 'digit', reason: 'chars' },
      { id: 'short', reason: 'length' },
      { id: 'long', reason: 'length' },
      { id: 'again', reason: 'duplicate' },
      { id: 'empty', reason: 'length' },
      { id: 'hyphen', reason: 'length' },
      { id: 'quote', reason: 'length' },
      { id: 'longDigit', reason: 'chars' },
      { id: 'cafe1', reason: 'chars' },
      { id: 'cafe2', reason: 'chars' },
      { id: 'sharpS', reason: 'chars' },
      { id: 'ligature', reason: 'chars' },
    ]);
  });

  test('returns an empty grid when no word is kept', () => {
    const crossword = buildCrossword(words('a', 'x1'), 1);
    assertValidGrid(crossword);
    expect(crossword).toEqual({
      width: 0,
      height: 0,
      cells: [],
      entries: [],
      skipped: [
        { id: 'w0', reason: 'length' },
        { id: 'w1', reason: 'chars' },
      ],
    });
  });

  test('skips a word with no shared letter', () => {
    const crossword = buildCrossword(words('DEADLINE', 'WAKEUP', 'XYZ'), 1);
    assertValidGrid(crossword);
    expect(crossword.skipped).toEqual([{ id: 'w2', reason: 'noFit' }]);
  });

  test('picks the place with the smallest bounding box among equal crossings', () => {
    const crossword = buildCrossword(words('planet', 'stream', 'silver'), 1);
    assertValidGrid(crossword);
    expect(crossword.width).toBe(7);
    expect(crossword.height).toBe(6);
  });

  test('picks the place with the most crossings', () => {
    const crossword = buildCrossword(words('plate', 'train', 'late', 'tea'), 1);
    assertValidGrid(crossword);
    const tea = entryOf(crossword, 'w3');
    expect(tea).toMatchObject({ row: 1, col: 2, direction: 'down' });
    const teaCells = cellKeys(tea);
    const crossed = crossword.entries.filter((e) => e.id !== 'w3' && cellKeys(e).some((k) => teaCells.includes(k)));
    expect(crossed).toHaveLength(2);
  });

  test('is deterministic', () => {
    const list = words('planet', 'stream', 'garden', 'silver', 'winter', 'castle', 'dragon', 'window', 'tea', 'rain');
    const first = buildCrossword(list, 7);
    assertValidGrid(first);
    expect(buildCrossword(list, 7)).toEqual(first);
  });

  test('ignores the seed when no letter counts tie', () => {
    const list = words('underground', 'sandwich', 'dragon', 'rain', 'tea', 'at');
    const first = buildCrossword(list, 1);
    assertValidGrid(first);
    expect(buildCrossword(list, 2)).toEqual(first);
  });

  test('uses the seed only for ties', () => {
    const list = words('planet', 'stream', 'garden', 'silver', 'winter', 'castle');
    const orders = [1, 2, 3, 4, 5].map((seed) => {
      const crossword = buildCrossword(list, seed);
      assertValidGrid(crossword);
      return crossword.entries.map((e) => e.id).join();
    });
    expect(new Set(orders).size).toBeGreaterThan(1);
  });

  test('numbers in reading order', () => {
    const crossword = buildCrossword(words('planet', 'stream', 'garden', 'silver', 'winter', 'castle'), 1);
    assertValidGrid(crossword);
    const starts = new Map<string, number>();
    for (const entry of crossword.entries) {
      const key = `${entry.row},${entry.col}`;
      expect(starts.get(key) ?? entry.number).toBe(entry.number);
      starts.set(key, entry.number);
    }
    const byNumber = [...starts.entries()]
      .map(([key, number]) => ({ key: key.split(',').map(Number) as [number, number], number }))
      .sort((a, b) => a.number - b.number);
    expect(byNumber.map((s) => s.number)).toEqual(byNumber.map((_, i) => i + 1));
    const positions = byNumber.map((s) => s.key);
    expect(positions).toEqual([...positions].sort((a, b) => a[0] - b[0] || a[1] - b[1]));
  });

  test('gives an across and a down entry that start on one cell the same number', () => {
    const crossword = buildCrossword(words('stream', 'sound'), 1);
    assertValidGrid(crossword);
    const [first, second] = crossword.entries;
    expect(first?.row).toBe(second?.row);
    expect(first?.col).toBe(second?.col);
    expect(first?.number).toBe(second?.number);
  });

  test('keeps 30 synthetic words within 15 by 15', () => {
    const list = words(
      'planet',
      'stream',
      'garden',
      'silver',
      'winter',
      'castle',
      'dragon',
      'window',
      'rain',
      'tea',
      'forest',
      'bridge',
      'market',
      'summer',
      'letter',
      'orange',
      'pencil',
      'rocket',
      'island',
      'candle',
      'mirror',
      'basket',
      'engine',
      'hammer',
      'ladder',
      'napkin',
      'pillow',
      'saddle',
      'turtle',
      'violin',
    );
    const crossword = buildCrossword(list, 3);
    assertValidGrid(crossword);
    expect(crossword.entries.length + crossword.skipped.length).toBe(30);
    for (const skip of crossword.skipped) expect(['chars', 'length', 'duplicate', 'noFit']).toContain(skip.reason);
  });
});
