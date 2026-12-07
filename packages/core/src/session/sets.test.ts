import { describe, expect, test } from 'vitest';
import l01 from '../../../../seed/L01.json' with { type: 'json' };
import { exerciseKey, itemKey, ownKey, parseKey } from '../entry/key.ts';
import type { Lesson } from '../lesson/schema.ts';
import { DAY } from '../srs/time.ts';
import { NOW, reviewState } from '../test-support.ts';
import { lessonCards, type SessionCard } from './card.ts';
import { hardSet, isDue, isNew, lessonSet, ownSet, randomSet, reviewSet } from './sets.ts';

const SEQ = [0.1, 0.9, 0.5, 0.3, 0.7, 0.2, 0.8, 0.4, 0.6, 0.0];

const cycling = () => {
  let draws = 0;
  return () => SEQ[draws++ % SEQ.length] as number;
};

const lesson = l01 as Lesson;
const base = lessonCards(lesson)[0] as SessionCard;

const itemCards = (count: number): SessionCard[] => Array.from({ length: count }, (_, index) => ({ ...base, key: itemKey('L01', `L01-v${index}`) }));

const exerciseCards = (count: number): SessionCard[] =>
  Array.from({ length: count }, (_, index) => ({ ...base, key: exerciseKey('L01', `L01-e${index}`), type: 'gap' }));

const keys = (cards: readonly SessionCard[]): string[] => cards.map((card) => card.key);

describe('isDue', () => {
  test('a card without a state is not due', () => {
    expect(isDue(null, NOW)).toBe(false);
  });

  test('a card due exactly now is due', () => {
    expect(isDue(reviewState(3, { dueAt: NOW }), NOW)).toBe(true);
  });

  test('a card due one millisecond later is not due', () => {
    expect(isDue(reviewState(3, { dueAt: NOW + 1 }), NOW)).toBe(false);
  });

  test('a state without a review is not due', () => {
    expect(isDue(reviewState(3, { dueAt: NOW - DAY, lastReviewAt: null }), NOW)).toBe(false);
  });
});

describe('isNew', () => {
  test('a card without a state is new', () => {
    expect(isNew(null)).toBe(true);
  });

  test('a card with a state is not new', () => {
    expect(isNew(reviewState(3))).toBe(false);
  });

  test('a state without a review is new', () => {
    expect(isNew(reviewState(3, { dueAt: NOW - DAY, lastReviewAt: null }))).toBe(true);
  });
});

describe('reviewSet', () => {
  test('caps due item cards at 25 and drops exercises', () => {
    const cards = [...itemCards(30), ...exerciseCards(2)];
    const set = reviewSet(cards, {}, NOW, cycling());
    expect(set).toHaveLength(25);
    expect(new Set(keys(set)).size).toBe(25);
    expect(keys(set).some((key) => parseKey(key).kind === 'exercise')).toBe(false);
  });

  test('keeps own word cards and leaves the input unchanged', () => {
    const own: SessionCard = { ...base, key: ownKey('w1') };
    const cards = [...itemCards(3), own];
    const before = keys(cards);
    expect(keys(reviewSet(cards, {}, NOW, cycling()))).toContain(own.key);
    expect(keys(cards)).toEqual(before);
  });

  test('keeps only the due cards', () => {
    const cards = itemCards(5);
    const states = {
      [cards[3]?.key as string]: reviewState(3, { dueAt: NOW + DAY }),
      [cards[4]?.key as string]: reviewState(3, { dueAt: NOW + 1 }),
      [cards[0]?.key as string]: reviewState(3, { dueAt: NOW - DAY }),
    };
    const set = reviewSet(cards, states, NOW, cycling());
    expect(keys(set).sort()).toEqual(keys(cards.slice(0, 3)).sort());
  });

  test('puts due cards before new cards', () => {
    const cards = itemCards(35);
    const states = {
      [cards[0]?.key as string]: reviewState(3, { dueAt: NOW - DAY }),
      [cards[1]?.key as string]: reviewState(3, { dueAt: NOW - DAY }),
      [cards[2]?.key as string]: reviewState(3, { dueAt: NOW - DAY }),
      [cards[3]?.key as string]: reviewState(3, { dueAt: NOW + DAY }),
      [cards[4]?.key as string]: reviewState(3, { dueAt: NOW + DAY }),
    };
    const set = reviewSet(cards, states, NOW, cycling());
    expect(set).toHaveLength(25);
    expect(new Set(keys(set).slice(0, 3))).toEqual(new Set(keys(cards.slice(0, 3))));
    expect(keys(set)).not.toContain(cards[3]?.key);
    expect(keys(set)).not.toContain(cards[4]?.key);
  });

  test('puts a state without a review after the due cards', () => {
    const cards = itemCards(30);
    const states = {
      [cards[0]?.key as string]: reviewState(3, { dueAt: NOW - DAY, lastReviewAt: null }),
      [cards[1]?.key as string]: reviewState(3, { dueAt: NOW - DAY }),
    };
    const set = reviewSet(cards, states, NOW, cycling());
    expect(keys(set)[0]).toBe(cards[1]?.key);
    expect(keys(set)).toContain(cards[0]?.key);
  });

  test('the same random sequence gives the same order', () => {
    const cards = itemCards(12);
    expect(keys(reviewSet(cards, {}, NOW, cycling()))).toEqual(keys(reviewSet(cards, {}, NOW, cycling())));
  });
});

describe('randomSet', () => {
  test('returns 20 distinct item cards from 30', () => {
    const set = randomSet([...itemCards(30), ...exerciseCards(3)], cycling());
    expect(set).toHaveLength(20);
    expect(new Set(keys(set)).size).toBe(20);
    expect(keys(set).some((key) => parseKey(key).kind === 'exercise')).toBe(false);
  });

  test('the same random sequence gives the same order', () => {
    const cards = itemCards(30);
    expect(keys(randomSet(cards, cycling()))).toEqual(keys(randomSet(cards, cycling())));
  });

  test('shuffles with Fisher-Yates on the random source', () => {
    const cards = itemCards(4);
    const set = randomSet(cards, () => 0);
    expect(keys(set)).toEqual([cards[1], cards[2], cards[3], cards[0]].map((card) => (card as SessionCard).key));
  });

  test('keeps own word cards and leaves the input unchanged', () => {
    const own: SessionCard = { ...base, key: ownKey('w1') };
    const cards = [...itemCards(3), own];
    const before = keys(cards);
    expect(keys(randomSet(cards, cycling()))).toContain(own.key);
    expect(keys(cards)).toEqual(before);
  });

  test('keeps fewer cards than the limit', () => {
    expect(randomSet(itemCards(3), cycling())).toHaveLength(3);
  });
});

describe('ownSet', () => {
  const own = (count: number): SessionCard[] => Array.from({ length: count }, (_, index) => ({ ...base, key: ownKey(`w${index}`) }));

  test('keeps every own word card and drops the lesson cards', () => {
    const cards = [...itemCards(3), ...own(30), ...exerciseCards(2)];
    const set = ownSet(cards, cycling());
    expect(set).toHaveLength(30);
    expect(keys(set).every((key) => parseKey(key).kind === 'own')).toBe(true);
    expect(new Set(keys(set))).toEqual(new Set(keys(own(30))));
  });

  test('shuffles with Fisher-Yates on the random source', () => {
    const cards = own(4);
    expect(keys(ownSet(cards, () => 0))).toEqual([cards[1], cards[2], cards[3], cards[0]].map((card) => (card as SessionCard).key));
  });

  test('leaves the input unchanged', () => {
    const cards = [...itemCards(2), ...own(5)];
    const before = keys(cards);
    ownSet(cards, cycling());
    expect(keys(cards)).toEqual(before);
  });

  test('gives nothing without own word cards', () => {
    expect(ownSet(itemCards(3), cycling())).toEqual([]);
  });
});

describe('hardSet', () => {
  const hardFlag = (state: 'hard' | 'off') => reviewState(3, { hard: { state, at: NOW, auto: false } });
  const cards = itemCards(5);
  const states = {
    [keys(cards)[0] as string]: hardFlag('hard'),
    [keys(cards)[1] as string]: hardFlag('off'),
    [keys(cards)[2] as string]: reviewState(3),
    [keys(cards)[4] as string]: hardFlag('hard'),
  };

  test('keeps only the cards whose state is hard', () => {
    expect(new Set(keys(hardSet(cards, states, cycling())))).toEqual(new Set([keys(cards)[0], keys(cards)[4]]));
  });

  test('leaves out off flags, unflagged states and cards without a state', () => {
    expect(hardSet([cards[1], cards[2], cards[3]] as SessionCard[], states, cycling())).toEqual([]);
  });

  test('shuffles with Fisher-Yates on the random source', () => {
    const hard = itemCards(4);
    const allHard = Object.fromEntries(keys(hard).map((key) => [key, hardFlag('hard')]));
    expect(keys(hardSet(hard, allHard, () => 0))).toEqual([hard[1], hard[2], hard[3], hard[0]].map((card) => (card as SessionCard).key));
  });

  test('leaves the input unchanged', () => {
    const before = keys(cards);
    hardSet(cards, states, cycling());
    expect(keys(cards)).toEqual(before);
  });
});

describe('lessonSet', () => {
  const cards = lessonCards(lesson);
  const kinds = (set: readonly SessionCard[]) => set.map((card) => card.type);

  test('exercises keep lesson order', () => {
    expect(keys(lessonSet(cards, 'exercises', cycling()))).toEqual([
      exerciseKey('L01', 'L01-e01'),
      exerciseKey('L01', 'L01-e02'),
      exerciseKey('L01', 'L01-e03'),
      exerciseKey('L01', 'L01-e04'),
    ]);
  });

  test('all lists vocabulary, then corrections, then exercises', () => {
    const set = lessonSet(cards, 'all', cycling());
    expect(keys(set)).toEqual([
      itemKey('L01', 'L01-v01'),
      itemKey('L01', 'L01-c01'),
      exerciseKey('L01', 'L01-e01'),
      exerciseKey('L01', 'L01-e02'),
      exerciseKey('L01', 'L01-e03'),
      exerciseKey('L01', 'L01-e04'),
    ]);
  });

  test('vocabulary holds only vocab cards', () => {
    expect(new Set(kinds(lessonSet(cards, 'vocabulary', cycling())))).toEqual(new Set(['vocab']));
  });

  test('corrections hold only cloze and fix item cards', () => {
    const mixed: SessionCard[] = [
      { ...base, key: itemKey('L01', 'L01-c01'), type: 'cloze' },
      { ...base, key: itemKey('L01', 'L01-c02'), type: 'fix' },
      { ...base, key: itemKey('L01', 'L01-v01'), type: 'vocab' },
      { ...base, key: exerciseKey('L01', 'L01-e01'), type: 'fix' },
      { ...base, key: exerciseKey('L01', 'L01-e02'), type: 'gap' },
    ];
    expect(keys(lessonSet(mixed, 'corrections', cycling())).sort()).toEqual([itemKey('L01', 'L01-c01'), itemKey('L01', 'L01-c02')]);
  });

  test('a fix exercise stays out of corrections', () => {
    const fix: SessionCard = { ...base, key: exerciseKey('L01', 'L01-e01'), type: 'fix' };
    expect(lessonSet([fix], 'corrections', cycling())).toEqual([]);
  });
});
