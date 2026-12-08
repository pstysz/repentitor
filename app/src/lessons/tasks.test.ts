import type { LessonDoc } from '@repentitor/core/store/lesson';
import type { WordPage } from '@repentitor/core/store/words';
import { expect, test } from 'vitest';
import { ownTasksOf, tasksOf } from './tasks.ts';

const lesson = {
  id: 'L03',
  kind: 'lesson',
  number: 3,
  items: [
    { id: 'c01', kind: 'correction', native: 'Ona pracuje w biurze.', full: 'She WORKS in an office.' },
    { id: 'v01', kind: 'vocab', native: 'obudzić się', en: 'wake up' },
  ],
  exercises: [
    { id: 'e01', type: 'translate', native: 'Pracuję w domu.' },
    { id: 'e02', type: 'fill', sentence: 'She ___ in an office.' },
  ],
} as unknown as LessonDoc;

const word = (en: string, native: string) => ({ native, en, example: '', note: '', accept: [], at: 1 });

test('a lesson yields a task for each item and each exercise', () => {
  expect(tasksOf(lesson)).toEqual([
    { key: 'L03:c01', lesson, type: 'correction', title: 'She WORKS in an office.' },
    { key: 'L03:v01', lesson, type: 'vocab', title: 'wake up', native: 'obudzić się' },
    { key: 'L03:ex:e01', lesson, type: 'exercise', title: 'Pracuję w domu.', nativeTitle: true },
    { key: 'L03:ex:e02', lesson, type: 'exercise', title: 'She ___ in an office.' },
  ]);
});

test('an own word is a task of type own with the English text as title and the native text as sub', () => {
  const pages = {
    p1: { words: { w1: word('wake up', 'obudzić się') } },
    p2: { words: { w2: word('sleep', 'spać') } },
  } as unknown as Record<string, WordPage>;
  expect(ownTasksOf(pages)).toEqual([
    { key: 'own:w1', type: 'own', title: 'wake up', native: 'obudzić się' },
    { key: 'own:w2', type: 'own', title: 'sleep', native: 'spać' },
  ]);
});

test('an own word without English text is no task', () => {
  const pages = { p1: { words: { w1: word('  ', 'obudzić się'), w2: word('sleep', 'spać') } } } as unknown as Record<string, WordPage>;
  expect(ownTasksOf(pages).map((task) => task.key)).toEqual(['own:w2']);
});

test('a word page without words yields no task', () => {
  expect(ownTasksOf({ p1: {} as WordPage })).toEqual([]);
});
