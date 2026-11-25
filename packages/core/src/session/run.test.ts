import { describe, expect, test } from 'vitest';
import type { RatedOutcome } from '../srs/outcome.ts';
import type { SessionCard } from './card.ts';
import { answerRun, currentCard, type Run, redoWrong, skipRun, startRun } from './run.ts';

const card = (key: string): SessionCard => ({
  key,
  type: 'vocab',
  prompt: key,
  cue: null,
  answer: key,
  target: { accept: [key], alt: [], strictPunct: false, strictSpelling: false },
  options: null,
  reveal: null,
  explain: '',
  linkedKey: null,
  category: 'vocab',
});

const A = card('L01:a');
const B = card('L01:b');
const C = card('L01:c');

const answer = (run: Run, outcome: RatedOutcome): Run => answerRun(run, { outcome, hinted: false, ms: 1000 });

const play = (cards: SessionCard[], outcomes: RatedOutcome[]): Run => outcomes.reduce(answer, startRun(cards));

const keys = (run: Run) => run.queue.map((entry) => entry.key);

describe('answerRun', () => {
  test('a wrong card comes back once at the end of the queue', () => {
    const run = play([A, B, C], ['correct', 'wrong', 'correct']);
    expect(keys(run)).toEqual(['L01:a', 'L01:b', 'L01:c', 'L01:b']);
    expect(currentCard(run)).toBe(B);
  });

  test('the same card answered wrong twice gets one copy only', () => {
    const run = play([A], ['wrong', 'wrong', 'wrong']);
    expect(keys(run)).toEqual(['L01:a', 'L01:a']);
    expect(currentCard(run)).toBeNull();
    expect(run.relearned).toEqual(['L01:a']);
  });

  test('hint gives mark again and initials gives mark pass', () => {
    const run = play([A, B], ['hint', 'initials']);
    expect(run.marks).toEqual(['again', 'pass']);
  });

  test('tally adds each answer and no skip count', () => {
    const run = play([A, B, C], ['correct', 'typo', 'wrong']);
    expect(run.tally).toMatchObject({ n: 3, ok: 1, typo: 1, wrong: 1, skip: 0 });
  });

  test('a finished run stays unchanged', () => {
    const run = play([A], ['correct']);
    expect(answerRun(run, { outcome: 'wrong', hinted: false, ms: 0 })).toBe(run);
  });
});

describe('currentCard', () => {
  test('is the card at the position and null after the last one', () => {
    const run = startRun([A, B]);
    expect(currentCard(run)).toBe(A);
    expect(currentCard(play([A, B], ['correct', 'correct']))).toBeNull();
  });
});

describe('skipRun', () => {
  test('marks the position null and records the key', () => {
    const run = skipRun(startRun([A, B]));
    expect(run.marks).toEqual([null]);
    expect(run.skipped).toEqual(['L01:a']);
    expect(run.at).toBe(1);
    expect(run.tally.skip).toBe(0);
  });

  test('a skipped wrong card is not brought back by Redo wrong', () => {
    const run = skipRun(play([A], ['wrong']));
    expect(run.marks).toEqual(['again', null]);
    expect(redoWrong(run)).toEqual([]);
  });

  test('removes a later copy of the key from the queue', () => {
    const run = skipRun(startRun([A, B, A]));
    expect(keys(run)).toEqual(['L01:a', 'L01:b']);
    expect(currentCard(run)).toBe(B);
  });

  test('keeps the earlier occurrences of the key', () => {
    const run = skipRun(play([A, B], ['wrong', 'correct']));
    expect(keys(run)).toEqual(['L01:a', 'L01:b', 'L01:a']);
    expect(run.marks).toEqual(['again', 'pass', null]);
  });

  test('a finished run stays unchanged', () => {
    const run = play([A], ['correct']);
    expect(skipRun(run)).toBe(run);
  });

  test('does not mutate its input', () => {
    const run = play([A, B], ['wrong']);
    const before = structuredClone(run);
    skipRun(run);
    expect(run).toEqual(before);
  });
});

describe('redoWrong', () => {
  test('returns the wrong cards once each in first occurrence order', () => {
    const run = play([A, B, C], ['wrong', 'correct', 'wrong', 'wrong', 'correct']);
    expect(redoWrong(run)).toEqual([A, C]);
  });

  test('a card answered right on its copy is still returned', () => {
    const run = play([A], ['wrong', 'correct']);
    expect(redoWrong(run)).toEqual([A]);
  });

  test('is empty while nothing was wrong', () => {
    expect(redoWrong(play([A, B], ['correct', 'alt']))).toEqual([]);
  });
});
