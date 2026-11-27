import { describe, expect, test } from 'vitest';
import l01 from '../../../../seed/L01.json' with { type: 'json' };
import { exerciseKey, itemKey } from '../entry/key.ts';
import type { Lesson } from '../lesson/schema.ts';
import { DAY } from '../srs/time.ts';
import { intervalHistogram, masteredCount } from '../stats/interval.ts';
import { entryCounts } from '../stats/summary.ts';
import { NOW, reviewState } from '../test-support.ts';
import { lessonCards, type SessionCard } from './card.ts';
import { buildMix, type MixCard } from './mix.ts';
import { withoutRemoved } from './removed.ts';
import { type LessonPart, lessonSet, randomSet, reviewSet } from './sets.ts';

const lesson = l01 as Lesson;
const cards = lessonCards(lesson);
const keys = (list: readonly SessionCard[]): string[] => list.map((card) => card.key);
const random = () => 0.5;

const VOCAB = itemKey('L01', 'L01-v01');
const CORRECTION = itemKey('L01', 'L01-c01');
const EXERCISE = exerciseKey('L01', 'L01-e01');

const dueState = (patch = {}) => reviewState(3, { dueAt: NOW - DAY, ...patch });

describe('withoutRemoved', () => {
  test('drops removed keys and keeps the order of the rest', () => {
    expect(withoutRemoved(['a', 'b', 'c', 'd'], new Set(['b', 'd']))).toEqual(['a', 'c']);
  });

  test('drops removed cards by their key', () => {
    expect(keys(withoutRemoved(cards, new Set([VOCAB, EXERCISE])))).toEqual(keys(cards).filter((key) => key !== VOCAB && key !== EXERCISE));
  });

  test('returns every value for an empty set', () => {
    expect(withoutRemoved(cards, new Set())).toEqual(cards);
  });

  test('reviewSet of the kept cards leaves out a removed due item', () => {
    const states = { [VOCAB]: dueState(), [CORRECTION]: dueState() };
    expect(keys(reviewSet(cards, states, NOW, random))).toContain(VOCAB);
    const set = reviewSet(withoutRemoved(cards, new Set([VOCAB])), states, NOW, random);
    expect(keys(set)).toEqual([CORRECTION]);
  });

  test.each<LessonPart>(['corrections', 'vocabulary', 'exercises', 'all'])('lessonSet %s of the kept cards leaves out a removed entry', (part) => {
    const removed = new Set([VOCAB, CORRECTION, EXERCISE]);
    expect(lessonSet(cards, part, random).some((card) => removed.has(card.key))).toBe(true);
    expect(lessonSet(withoutRemoved(cards, removed), part, random).some((card) => removed.has(card.key))).toBe(false);
  });

  test('randomSet of the kept cards leaves out a removed entry', () => {
    expect(keys(randomSet(cards, random))).toContain(VOCAB);
    expect(keys(randomSet(withoutRemoved(cards, new Set([VOCAB])), random))).not.toContain(VOCAB);
  });

  test('buildMix of the kept cards never picks a removed entry', () => {
    const all: MixCard[] = cards.map((card) => ({ key: card.key, type: card.type, state: null }));
    const items = all.filter((card) => !card.key.includes(':ex:'));
    const exercises = all.filter((card) => card.key.includes(':ex:'));
    const removed = new Set([VOCAB, EXERCISE]);
    const mixOf = (kept: (list: MixCard[]) => MixCard[]) =>
      buildMix({ items: kept(items), exercises: kept(exercises), minutes: 10, now: NOW, modelGrading: false }, random).cards.map((card) => card.key);
    expect(mixOf((list) => list)).toEqual(expect.arrayContaining([VOCAB, EXERCISE]));
    expect(mixOf((list) => withoutRemoved(list, removed))).not.toEqual(expect.arrayContaining([VOCAB]));
    expect(mixOf((list) => withoutRemoved(list, removed))).not.toEqual(expect.arrayContaining([EXERCISE]));
  });

  test('entryCounts of the kept keys counts no removed due, new or hard entry', () => {
    const NEW = itemKey('L01', 'L01-v99');
    const states = {
      [VOCAB]: dueState({ hard: { state: 'hard', at: NOW, auto: false } }),
      [CORRECTION]: dueState(),
    };
    const all = [VOCAB, CORRECTION, NEW];
    expect(entryCounts({ states, keys: all, now: NOW })).toEqual({ due: 2, new: 1, hard: 1 });
    expect(entryCounts({ states, keys: withoutRemoved(all, new Set([VOCAB, NEW])), now: NOW })).toEqual({ due: 1, new: 0, hard: 0 });
  });

  test('intervalHistogram and masteredCount of the kept keys leave out a removed item', () => {
    const states: Record<string, ReturnType<typeof reviewState>> = {
      [VOCAB]: reviewState(10, { dueAt: NOW }),
      [CORRECTION]: reviewState(10, { dueAt: NOW }),
    };
    const stateOf = (list: readonly string[]) => list.map((key) => states[key] ?? null);
    const kept = withoutRemoved([VOCAB, CORRECTION], new Set([VOCAB]));
    expect(masteredCount(stateOf([VOCAB, CORRECTION]))).toBe(2);
    expect(masteredCount(stateOf(kept))).toBe(1);
    expect(intervalHistogram(stateOf(kept))).toEqual([0, 0, 0, 1, 0, 0, 0]);
  });

  test('a removed exercise leaves its linked item in play', () => {
    const linked = cards.find((card) => card.linkedKey !== null) as SessionCard;
    expect(keys(withoutRemoved(cards, new Set([linked.key])))).toContain(linked.linkedKey);
  });

  test('a removed item leaves an exercise that links to it in play, linkedKey intact', () => {
    const linked = cards.find((card) => card.linkedKey !== null) as SessionCard;
    const kept = withoutRemoved(cards, new Set([linked.linkedKey as string]));
    expect(kept.find((card) => card.key === linked.key)?.linkedKey).toBe(linked.linkedKey);
  });
});
