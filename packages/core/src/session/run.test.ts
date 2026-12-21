import { describe, expect, test } from 'vitest';
import type { RatedOutcome } from '../srs/outcome.ts';
import type { SessionCard } from './card.ts';
import { answerRun, currentCard, dropModelCards, overrideRun, type Run, redoWrong, removeAnswered, skipRun, startRun } from './run.ts';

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

const T = { ...card('L01:t'), type: 'translate' as const, category: 'gram' as const };
const U = { ...card('L01:u'), type: 'translate' as const, category: 'gram' as const };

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

describe('removeAnswered', () => {
  test('a wrong answer loses its relearn copy and keeps position, marks and tally', () => {
    const run = play([A, B], ['wrong']);
    const after = removeAnswered(run);
    expect(keys(after)).toEqual(['L01:a', 'L01:b']);
    expect(after.at).toBe(1);
    expect(after.marks).toEqual(['again']);
    expect(after.tally).toEqual(run.tally);
    expect(after.skipped).toEqual(['L01:a']);
    expect(currentCard(after)).toBe(B);
  });

  test('Redo wrong leaves the removed card out', () => {
    expect(redoWrong(removeAnswered(play([A, B], ['wrong', 'wrong'])))).toEqual([A]);
  });

  test('a correct answer keeps the queue, marks and tally and records the key', () => {
    const run = play([A, B], ['correct']);
    const after = removeAnswered(run);
    expect(after.queue).toEqual(run.queue);
    expect(after.at).toBe(1);
    expect(after.marks).toEqual(['pass']);
    expect(after.tally).toEqual(run.tally);
    expect(after.skipped).toEqual(['L01:a']);
  });

  test('the answered relearn copy leaves nothing to remove and records the key', () => {
    const run = play([A], ['wrong', 'correct']);
    const after = removeAnswered(run);
    expect(keys(after)).toEqual(['L01:a', 'L01:a']);
    expect(after.skipped).toEqual(['L01:a']);
    expect(currentCard(after)).toBeNull();
  });

  test('copies of other cards stay', () => {
    const run = play([A, B, C], ['wrong', 'wrong']);
    expect(keys(removeAnswered(run))).toEqual(['L01:a', 'L01:b', 'L01:c', 'L01:a']);
  });

  test('a run with no answer yet is returned unchanged', () => {
    const run = startRun([A, B]);
    expect(removeAnswered(run)).toBe(run);
  });

  test('does not mutate its input', () => {
    const run = play([A, B], ['wrong']);
    const before = structuredClone(run);
    removeAnswered(run);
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

describe('dropModelCards', () => {
  test('removes translate cards at the index or later and keeps the rest', () => {
    const run = startRun([A, T, B, U, C]);
    expect(keys(dropModelCards(run, 1))).toEqual(['L01:a', 'L01:b', 'L01:c']);
  });

  test('keeps a translate card before the index', () => {
    const run = startRun([A, T, B, U, C]);
    expect(keys(dropModelCards(run, 2))).toEqual(['L01:a', 'L01:t', 'L01:b', 'L01:c']);
  });

  test('a drop that leaves no card after the position finishes the run', () => {
    const run = answer(startRun([A, T, U]), 'correct');
    const dropped = dropModelCards(run, run.at);
    expect(keys(dropped)).toEqual(['L01:a']);
    expect(currentCard(dropped)).toBeNull();
  });

  test('keeps the marks, the tally and the position', () => {
    const run = answer(startRun([A, T]), 'wrong');
    const dropped = dropModelCards(run, run.at);
    expect(dropped).toMatchObject({ at: run.at, marks: run.marks, tally: run.tally, relearned: run.relearned });
  });
});

describe('overrideRun', () => {
  test('turns the mark of the answered card to pass and moves one wrong to ok', () => {
    const run = overrideRun(play([T, A], ['wrong']));
    expect(run.marks).toEqual(['pass']);
    expect(run.tally).toMatchObject({ n: 1, ok: 1, wrong: 0 });
    expect(run.tally.cat.gram).toEqual({ n: 1, ok: 1 });
  });

  test('removes the relearn copy at the end of the queue and the key from relearned', () => {
    const run = overrideRun(play([T, A], ['wrong']));
    expect(keys(run)).toEqual(['L01:t', 'L01:a']);
    expect(run.relearned).toEqual([]);
    expect(run.at).toBe(1);
  });

  test('works on the last card of the queue', () => {
    const run = overrideRun(play([A, T], ['correct', 'wrong']));
    expect(keys(run)).toEqual(['L01:a', 'L01:t']);
    expect(currentCard(run)).toBeNull();
    expect(run.marks).toEqual(['pass', 'pass']);
  });

  test('removes the relearn copy when it sits right at the position', () => {
    const run = overrideRun(play([T], ['wrong']));
    expect(keys(run)).toEqual(['L01:t']);
    expect(run.at).toBe(1);
    expect(currentCard(run)).toBeNull();
  });

  test('keeps the copies of other cards', () => {
    const run = overrideRun(play([T, A, B], ['wrong', 'wrong']));
    expect(keys(run)).toEqual(['L01:t', 'L01:a', 'L01:b', 'L01:t']);
  });

  test('overriding the answer of a relearn copy has no copy left to remove', () => {
    const wrongTwice = play([T], ['wrong', 'wrong']);
    expect(keys(wrongTwice)).toEqual(['L01:t', 'L01:t']);
    const run = overrideRun(wrongTwice);
    expect(keys(run)).toEqual(['L01:t', 'L01:t']);
    expect(run.marks).toEqual(['again', 'pass']);
    expect(run.tally).toMatchObject({ n: 2, ok: 1, wrong: 1 });
  });

  test('a second override changes nothing', () => {
    const once = overrideRun(play([T, A], ['wrong']));
    expect(overrideRun(once)).toBe(once);
  });

  test('a card that passed is not overridden', () => {
    const run = play([T, A], ['correct']);
    expect(overrideRun(run)).toBe(run);
  });

  test('a run with no answer yet stays unchanged', () => {
    const run = startRun([T]);
    expect(overrideRun(run)).toBe(run);
  });

  test('does not mutate its input', () => {
    const run = play([T, A], ['wrong']);
    const before = structuredClone(run);
    overrideRun(run);
    expect(run).toEqual(before);
  });
});
