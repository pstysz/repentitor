import { expect, test } from 'vitest';
import { pickLanguage } from './language.ts';

test.each([
  ['the account language wins', 'pl', ['en-US'], 'pl'],
  ['the browser language applies without an account language', undefined, ['pl-PL', 'en'], 'pl'],
  ['an unknown account language falls through to the browser', 'de', ['pl'], 'pl'],
  ['nothing known gives en', 'de', ['fr-FR'], 'en'],
  ['matching ignores case', undefined, ['PL-pl'], 'pl'],
])('%s', (_name, account, browser, expected) => {
  expect(pickLanguage(account, browser, ['en', 'pl'])).toBe(expected);
});

test('an exact region tag beats the primary subtag', () => {
  expect(pickLanguage(undefined, ['pt-BR'], ['en', 'pt', 'pt-BR'])).toBe('pt-BR');
  expect(pickLanguage(undefined, ['pt-PT'], ['en', 'pt', 'pt-BR'])).toBe('pt');
});
