import { mulberry32 } from '@repentitor/core/hint/ladder';
import { lessonCards } from '@repentitor/core/session/card';
import type { LessonDoc } from '@repentitor/core/store/lesson';
import { expect, test } from 'vitest';
import type { LearnerData } from '../learner/port.ts';
import { quickCards } from './quick.ts';

type Item = LessonDoc['items'][number];
type Exercise = LessonDoc['exercises'][number];

const vocab = (n: number): Item => ({
  id: `v${n}`,
  kind: 'vocab',
  native: `Native ${n}`,
  en: `word ${n}`,
  accept: [`word ${n}`],
  alt: [],
  context: `I use word ${n}.`,
  note: '',
  tags: [],
  source: 'tutor',
});

const gap = (n: number): Exercise => ({
  id: `e${n}`,
  type: 'gap',
  prompt: 'Fill the gap.',
  explain: '',
  sentence: `I ___ ${n}.`,
  answer: 'go',
  accept: ['go'],
  alt: [],
});

const translate = (n: number): Exercise => ({
  id: `t${n}`,
  type: 'translate',
  prompt: 'Translate.',
  explain: '',
  native: `Native ${n}`,
  answer: `Answer ${n}`,
  accept: [`Answer ${n}`],
});

const lesson = (id: string, number: number, exercises: Exercise[]): LessonDoc => ({
  schemaVersion: 1,
  id,
  kind: 'lesson',
  number,
  title: `Lesson ${number}`,
  topic: 'Topic',
  date: '2026-01-12',
  dateApprox: false,
  order: number,
  items: Array.from({ length: 8 }, (_, i) => vocab(i + 1)),
  grammar: [],
  exercises,
  updatedAt: 1,
});

const data: LearnerData = {
  lessons: {
    L01: lesson('L01', 1, [gap(1), gap(2), translate(1)]),
    L02: lesson('L02', 2, [gap(1), gap(2)]),
  },
  progress: {},
  words: {},
  removed: {},
  stats: {},
};

const NOW = Date.UTC(2026, 0, 20, 10);

test('quickCards builds the mix from every lesson with no translate cards while model grading is off', () => {
  const cards = quickCards(data, 15, NOW, mulberry32(1), false);
  const all = new Map(
    Object.values(data.lessons)
      .flatMap((doc) => lessonCards(doc))
      .map((card) => [card.key, card]),
  );
  expect(cards.length).toBeGreaterThan(0);
  for (const card of cards) {
    expect(card.type).not.toBe('translate');
    expect(card).toEqual(all.get(card.key));
  }
  const lessonIds = new Set(cards.map((card) => card.key.split(':')[0]));
  expect(lessonIds).toEqual(new Set(['L01', 'L02']));
});

test('quickCards adds translate cards while model grading is on', () => {
  const cards = quickCards(data, 15, NOW, mulberry32(1), true);
  expect(cards.filter((card) => card.type === 'translate').map((card) => card.key)).toEqual(['L01:ex:t1']);
});

test('quickCards gives the same cards for the same random seed', () => {
  const keys = () => quickCards(data, 10, NOW, mulberry32(7), false).map((card) => card.key);
  expect(keys()).toEqual(keys());
});

test('quickCards never picks a removed entry', () => {
  const removedItems = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`v${i + 1}`, 5]));
  const marked: LearnerData = {
    ...data,
    removed: { L01: { schemaVersion: 1, updatedAt: null, items: removedItems, exercises: { e1: 5 } } },
  };
  const keys = quickCards(marked, 15, NOW, mulberry32(1), false).map((card) => card.key);
  expect(keys.length).toBeGreaterThan(0);
  expect(keys.filter((key) => key.startsWith('L01:') && key !== 'L01:ex:e2')).toEqual([]);
});
