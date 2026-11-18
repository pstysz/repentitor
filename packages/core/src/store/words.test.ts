import { describe, expect, test } from 'vitest';
import { NOW, reviewState } from '../test-support.ts';
import { wordPageSchema } from './words.ts';

const state = reviewState(3);

const word = { native: 'NATIVE: apple', en: 'apple', example: 'An apple a day.', note: '', accept: ['an apple', 'apples', 'the apple'], at: NOW };

const page = { schemaVersion: 1, updatedAt: NOW, words: { w1: word }, items: { w1: state } };

const full = { ...page, explanations: { w1: { text: 'why' } } };

describe('wordPageSchema', () => {
  test.each([
    ['a full word page', full],
    ['a word page without explanations', page],
    ['an empty word page', { schemaVersion: 1, updatedAt: NOW, words: {}, items: {} }],
    ['a word page with only words', { schemaVersion: 1, updatedAt: NOW, words: { w1: word } }],
    ['a word page with only items', { schemaVersion: 1, updatedAt: NOW, items: { w1: state } }],
    ['a null updatedAt', { ...full, updatedAt: null }],
    ['an object updatedAt', { ...full, updatedAt: { seconds: 1, nanoseconds: 0 } }],
  ])('accepts %s', (_name, input) => {
    expect(wordPageSchema.parse(input)).toEqual(input);
  });

  test.each([
    ['an extra field', { ...full, extra: 1 }],
    ['an extra field in a word', { ...full, words: { w1: { ...word, extra: 1 } } }],
    ['an extra field in an entry state', { ...full, items: { w1: { ...state, extra: 1 } } }],
    ['schemaVersion 0', { ...full, schemaVersion: 0 }],
    ['a missing updatedAt', { schemaVersion: 1, words: {} }],
    ['four accepted variants', { ...full, words: { w1: { ...word, accept: ['a', 'b', 'c', 'd'] } } }],
    ['a word without its time', { ...full, words: { w1: { ...word, at: undefined } } }],
    ['a negative word time', { ...full, words: { w1: { ...word, at: -1 } } }],
    ['a word key with a colon', { ...full, words: { 'own:w1': word } }],
    ['an item key with a slash', { ...full, items: { 'w/1': state } }],
    ['an explanation key with a space', { ...full, explanations: { 'w 1': {} } }],
  ])('rejects %s', (_name, input) => {
    expect(wordPageSchema.safeParse(input).success).toBe(false);
  });
});
