import { expect, test } from 'vitest';
import { legalHref, legalPath } from './links.ts';

test('the English page of a text sits at its root path', () => {
  expect(legalHref('privacy', 'en')).toBe('/privacy/');
  expect(legalHref('terms', 'en')).toBe('/terms/');
});

test('the Polish page of a text sits under its language folder', () => {
  expect(legalHref('privacy', 'pl')).toBe('/privacy/pl/');
  expect(legalHref('terms', 'pl')).toBe('/terms/pl/');
});

test('a language without a page falls back to English', () => {
  expect(legalHref('privacy', 'de')).toBe('/privacy/');
  expect(legalHref('terms', 'de')).toBe('/terms/');
});

test('the page file of a text sits in its href folder', () => {
  expect(legalPath('privacy', 'en')).toBe('privacy/index.html');
  expect(legalPath('privacy', 'pl')).toBe('privacy/pl/index.html');
  expect(legalPath('terms', 'en')).toBe('terms/index.html');
  expect(legalPath('terms', 'pl')).toBe('terms/pl/index.html');
});
