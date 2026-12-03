import type { Word } from '@repentitor/core/store/words';
import { describe, expect, it } from 'vitest';
import type { LearnerData } from '../learner/port.ts';
import { cardsOf } from './cards.ts';

const word = (patch: Partial<Word> = {}): Word => ({ native: 'dom', en: 'house', example: '', note: '', accept: [], at: 1, ...patch });

const data = (words: Record<string, Word>): LearnerData => ({
  lessons: {},
  progress: {},
  words: { '2026-12': { schemaVersion: 1, updatedAt: null, words } },
  removed: {},
  stats: {},
});

describe('cardsOf', () => {
  it('builds a vocab card for a trainable own word', () => {
    expect(cardsOf(data({ w1: word({ example: 'A house.', note: 'Noun', accept: ['home'] }) }))).toEqual([
      {
        key: 'own:w1',
        type: 'vocab',
        prompt: 'dom',
        cue: null,
        answer: 'house',
        target: { accept: ['house', 'home'], alt: [], strictPunct: false, strictSpelling: false },
        options: null,
        reveal: 'A house.',
        explain: 'Noun',
        linkedKey: null,
        category: 'vocab',
      },
    ]);
  });

  it('reveals nothing for a blank example', () => {
    expect(cardsOf(data({ w1: word({ example: '' }) }))[0]?.reveal).toBeNull();
  });

  it('builds no card for a word without English', () => {
    expect(cardsOf(data({ w1: word({ en: ' ' }) }))).toEqual([]);
  });
});
