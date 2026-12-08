import { describe, expect, test } from 'vitest';
import { ENTRY_ID } from '../entry/key.ts';
import { NOW, reviewState } from '../test-support.ts';
import { newWordId, WORD_PAGE_CAP, type WordPage, wordPageFor, wordPageSchema, wordSchema } from './words.ts';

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

describe('wordSchema', () => {
  test('accepts a word', () => {
    expect(wordSchema.parse(word)).toEqual(word);
  });

  test.each([
    ['an extra field', { ...word, extra: 1 }],
    ['four accepted variants', { ...word, accept: ['a', 'b', 'c', 'd'] }],
    ['a word without its time', { ...word, at: undefined }],
  ])('rejects %s', (_name, input) => {
    expect(wordSchema.safeParse(input).success).toBe(false);
  });
});

describe('newWordId', () => {
  test('maps each byte to the alphabet by its low six bits', () => {
    expect(newWordId(Uint8Array.from([0, 25, 26, 51, 52, 61, 62, 63, 64, 127, 128, 255]))).toBe('AZaz09_-A-A-');
  });

  test('gives 12 characters that match the entry id', () => {
    const id = newWordId(Uint8Array.from({ length: 12 }, (_, index) => index * 21));
    expect(id).toHaveLength(12);
    expect(id).toMatch(ENTRY_ID);
  });

  test.each([0, 11, 13])('throws for %i bytes', (length) => {
    expect(() => newWordId(new Uint8Array(length))).toThrow();
  });
});

describe('wordPageFor', () => {
  const pageOf = (count: number): WordPage => ({
    schemaVersion: 1,
    updatedAt: NOW,
    words: Object.fromEntries(Array.from({ length: count }, (_, index) => [`w${index}`, word])),
  });

  test('the cap is 200', () => {
    expect(WORD_PAGE_CAP).toBe(200);
  });

  test('uses the month when there are no pages', () => {
    expect(wordPageFor({}, '2026-12')).toBe('2026-12');
  });

  test('keeps a page with room', () => {
    expect(wordPageFor({ '2026-12': pageOf(199) }, '2026-12')).toBe('2026-12');
  });

  test('keeps a page with no words field', () => {
    expect(wordPageFor({ '2026-12': { schemaVersion: 1, updatedAt: NOW } }, '2026-12')).toBe('2026-12');
  });

  test('opens page 2 when the month page is full', () => {
    expect(wordPageFor({ '2026-12': pageOf(200) }, '2026-12')).toBe('2026-12-2');
  });

  test('opens the next page when every page is full', () => {
    expect(wordPageFor({ '2026-12': pageOf(200), '2026-12-2': pageOf(200) }, '2026-12')).toBe('2026-12-3');
  });

  test('orders pages by the number, not the text', () => {
    const pages = { '2026-12': pageOf(200), '2026-12-10': pageOf(3), '2026-12-9': pageOf(200) };
    expect(wordPageFor(pages, '2026-12')).toBe('2026-12-10');
  });

  test('opens the page after the highest full one', () => {
    const pages = { '2026-12': pageOf(200), '2026-12-9': pageOf(200), '2026-12-10': pageOf(200) };
    expect(wordPageFor(pages, '2026-12')).toBe('2026-12-11');
  });

  test('ignores the pages of other months', () => {
    expect(wordPageFor({ '2026-11': pageOf(200), '2026-11-2': pageOf(200) }, '2026-12')).toBe('2026-12');
  });
});
