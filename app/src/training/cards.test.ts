import type { SessionCard } from '@repentitor/core/session/card';
import type { Word } from '@repentitor/core/store/words';
import { describe, expect, it } from 'vitest';
import type { LearnerData } from '../learner/port.ts';
import { cardsOf, gapWords, generatedCards, isGenerated, newSentenceEntries, type SentenceItem, shownCue } from './cards.ts';
import { revealOf } from './reveal.ts';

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

const card = (key: string, patch: Partial<SessionCard> = {}): SessionCard => ({
  key,
  type: 'cloze',
  prompt: `${key} prompt`,
  cue: `${key} cue`,
  answer: `${key} answer`,
  target: { accept: [`${key} answer`], alt: [], strictPunct: false, strictSpelling: false },
  options: null,
  reveal: null,
  explain: `${key} note`,
  linkedKey: null,
  category: 'vocab',
  ...patch,
});

const item = (key: string, patch: Partial<SentenceItem> = {}): SentenceItem => ({
  key,
  sentence: 'She ___ to work.',
  answer: 'goes',
  accept: ['walks'],
  native: 'Ona chodzi do pracy.',
  explain: 'Present simple.',
  ...patch,
});

describe('newSentenceEntries', () => {
  it('sends the first 8 of 9 marked keys in mark order', () => {
    const keys = Array.from({ length: 9 }, (_, index) => `L01:i${index}`);
    expect(
      newSentenceEntries(
        keys,
        keys.map((key) => card(key)),
      ).map((entry) => entry.key),
    ).toEqual(keys.slice(0, 8));
  });

  it('leaves out a marked key without a card', () => {
    expect(newSentenceEntries(['L01:gone', 'L01:i1'], [card('L01:i1')]).map((entry) => entry.key)).toEqual(['L01:i1']);
  });

  it('fills the 8 places past a marked key without a card', () => {
    const keys = Array.from({ length: 9 }, (_, index) => `L01:i${index}`);
    const cards = keys.slice(1).map((key) => card(key));
    expect(newSentenceEntries(keys, cards).map((entry) => entry.key)).toEqual(keys.slice(1));
  });

  it('sends the native cue of a cloze item and the prompt of an exercise', () => {
    expect(newSentenceEntries(['L01:i1', 'L01:ex:e1'], [card('L01:i1'), card('L01:ex:e1', { type: 'gap' })])).toEqual([
      { key: 'L01:i1', prompt: 'L01:i1 cue', answer: 'L01:i1 answer', note: 'L01:i1 note' },
      { key: 'L01:ex:e1', prompt: 'L01:ex:e1 prompt', answer: 'L01:ex:e1 answer', note: 'L01:ex:e1 note' },
    ]);
  });

  it('sends the prompt of a card without a cue', () => {
    expect(newSentenceEntries(['own:w1'], [card('own:w1', { type: 'vocab', cue: null })])[0]?.prompt).toBe('own:w1 prompt');
  });
});

describe('generatedCards', () => {
  const sources = new Map([
    ['L01:ex:e1', card('L01:ex:e1', { type: 'choice', category: 'gram', linkedKey: 'L01:i1' })],
    ['L01:i2', card('L01:i2', { category: 'corr' })],
  ]);

  it('builds a gap card that reviews only its source entry', () => {
    const [built] = generatedCards([item('L01:ex:e1')], sources);
    expect(built).toEqual({
      key: 'L01:ex:e1',
      type: 'gap',
      prompt: 'She ___ to work.',
      cue: 'Ona chodzi do pracy.',
      answer: 'goes',
      target: { accept: ['goes', 'walks'], alt: [], strictPunct: false, strictSpelling: false },
      options: null,
      reveal: null,
      explain: 'Present simple.',
      linkedKey: null,
      category: 'gram',
      generated: true,
    });
    expect(built !== undefined && isGenerated(built)).toBe(true);
  });

  it('keeps the order of the items and their source categories', () => {
    expect(generatedCards([item('L01:i2'), item('L01:ex:e1')], sources).map((each) => [each.key, each.category])).toEqual([
      ['L01:i2', 'corr'],
      ['L01:ex:e1', 'gram'],
    ]);
  });

  it('drops an unknown key and a second item of one key', () => {
    const built = generatedCards([item('L01:i9'), item('L01:i2'), item('L01:i2', { answer: 'runs' })], sources);
    expect(built.map((each) => [each.key, each.answer])).toEqual([['L01:i2', 'goes']]);
  });

  it('reveals the sentence with only the answer marked, not an acronym', () => {
    const [built] = generatedCards([item('L01:i2', { sentence: 'The BBC ___ the news.', answer: 'reads' })], sources);
    expect(built && revealOf(built)).toEqual([
      { text: 'The BBC ', caps: false },
      { text: 'READS', caps: true },
      { text: ' the news.', caps: false },
    ]);
  });
});

describe('gapWords', () => {
  it('counts the words of a cloze answer', () => {
    expect(gapWords(card('L01:i1', { type: 'cloze', answer: 'have lived' }))).toBe(2);
  });

  it('is 1 for a one-word gap', () => {
    expect(gapWords(card('L01:ex:e1', { type: 'gap', answer: 'works' }))).toBe(1);
  });

  it('counts the words of a generated gap answer', () => {
    const [built] = generatedCards([item('L01:i2', { answer: 'run out of' })], new Map([['L01:i2', card('L01:i2')]]));
    expect(built && gapWords(built)).toBe(3);
  });

  it('is 1 for a choice card with a two-word answer', () => {
    expect(gapWords(card('L01:ex:e1', { type: 'choice', answer: 'have lived' }))).toBe(1);
  });
});

describe('isGenerated', () => {
  it('is false for a lesson card', () => {
    expect(isGenerated(card('L01:i1'))).toBe(false);
  });
});

describe('shownCue', () => {
  it('is null for a card without a cue', () => {
    expect(shownCue(card('own:w1', { type: 'vocab', cue: null }))).toBeNull();
  });

  it('is null for a blank cue', () => {
    expect(shownCue(card('L01:i1', { cue: '' }))).toBeNull();
  });

  it('is null for a fix exercise card, whose cue is its task line', () => {
    expect(shownCue(card('L01:ex:e1', { type: 'fix' }))).toBeNull();
  });

  it('is the cue of a gap exercise card', () => {
    expect(shownCue(card('L01:ex:e1', { type: 'gap' }))).toBe('L01:ex:e1 cue');
  });

  it('is the native sentence of a card generated from an exercise', () => {
    const sources = new Map([['L01:ex:e1', card('L01:ex:e1', { type: 'gap' })]]);
    const [built] = generatedCards([item('L01:ex:e1')], sources);
    expect(built && shownCue(built)).toBe('Ona chodzi do pracy.');
  });

  it('is the cue of an item card', () => {
    expect(shownCue(card('L01:i1'))).toBe('L01:i1 cue');
  });
});
