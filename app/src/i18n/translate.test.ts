import { expect, test } from 'vitest';
import { catalogs, type MessageKey } from './catalogs.ts';
import { createTranslate } from './translate.ts';

test('the build discovers every catalog file', () => {
  expect(Object.keys(catalogs)).toEqual(expect.arrayContaining(['en', 'pl']));
});

test('pl has every key of en', () => {
  expect(Object.keys(catalogs.pl ?? {}).sort()).toEqual(Object.keys(catalogs.en ?? {}).sort());
});

test('t returns the text of the chosen language', () => {
  expect(createTranslate('en')('nav.training')).toBe('Training');
  expect(createTranslate('pl')('nav.training')).toBe('Trening');
});

test('a key missing in the catalog falls back to en', () => {
  expect(createTranslate('pl', {})('frame.back')).toBe('Back');
});

test('Polish plurals use one, few, many and other', () => {
  const key = 'cards' as MessageKey;
  const t = createTranslate('pl', {
    [key]: '{count, plural, one {# karta} few {# karty} many {# kart} other {# karty}}',
  });
  expect([1, 2, 5, 22, 1.5].map((count) => t(key, { count }))).toEqual(['1 karta', '2 karty', '5 kart', '22 karty', '1,5 karty']);
});

test('numbers and dates format with the chosen language', () => {
  const key = 'stamp' as MessageKey;
  const catalog = { [key]: '{n, number} {d, date, long}' };
  const d = new Date(Date.UTC(2026, 10, 23, 12));
  expect(createTranslate('en', catalog)(key, { n: 12345.5, d })).toBe('12,345.5 November 23, 2026');
  expect(createTranslate('pl', catalog)(key, { n: 12345.5, d })).toBe('12\u00a0345,5 23 listopada 2026');
});
