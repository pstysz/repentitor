import type { Word } from '@repentitor/core/store/words';
import { describe, expect, it } from 'vitest';
import type { LearnerData } from '../learner/port.ts';
import { targetOf } from './target.ts';

const item = { id: 'c01', en: 'house' };
const exercise = { id: 'e01', prompt: 'Fill the gap' };
const word: Word = { native: 'dom', en: 'house', example: '', note: '', accept: [], at: 1 };

const data = {
  lessons: { L01: { id: 'L01', items: [item], exercises: [exercise] } },
  progress: {},
  words: { '2026-12': { schemaVersion: 1, updatedAt: 7, words: { w1: word } } },
  removed: {},
  stats: {},
} as unknown as LearnerData;

describe('targetOf', () => {
  it('names the lesson and the item of an item key', () => {
    expect(targetOf('L01:c01', data)).toEqual({ lessonId: 'L01', kind: 'item', targetId: 'c01', snapshot: item });
  });

  it('names the lesson and the exercise of an exercise key', () => {
    expect(targetOf('L01:ex:e01', data)).toEqual({ lessonId: 'L01', kind: 'exercise', targetId: 'e01', snapshot: exercise });
  });

  it('names the word page and the word of an own key', () => {
    expect(targetOf('own:w1', data)).toEqual({ pageId: '2026-12', kind: 'own', targetId: 'w1', snapshot: word });
  });

  it('keeps the lesson and gives a null snapshot for a missing item', () => {
    expect(targetOf('L01:c99', data)).toEqual({ lessonId: 'L01', kind: 'item', targetId: 'c99', snapshot: null });
  });

  it('keeps the lesson and gives a null snapshot for a missing exercise', () => {
    expect(targetOf('L01:ex:e99', data)).toEqual({ lessonId: 'L01', kind: 'exercise', targetId: 'e99', snapshot: null });
  });

  it('keeps the lesson and gives a null snapshot for a lesson that is not loaded', () => {
    expect(targetOf('L02:c01', data)).toEqual({ lessonId: 'L02', kind: 'item', targetId: 'c01', snapshot: null });
  });

  it('gives null for an own word without a word page', () => {
    expect(targetOf('own:w9', data)).toBeNull();
  });

  it('holds no pageId on a lesson target and no lessonId on a word target', () => {
    expect(Object.keys(targetOf('L01:c01', data) ?? {})).not.toContain('pageId');
    expect(Object.keys(targetOf('own:w1', data) ?? {})).not.toContain('lessonId');
  });
});
