import { expect, test } from 'vitest';
import { capsParts } from './caps.ts';

test('a capitalised word inside a sentence is one caps part', () => {
  expect(capsParts('She WORKS in an office.')).toEqual([
    { text: 'She ', caps: false },
    { text: 'WORKS', caps: true },
    { text: ' in an office.', caps: false },
  ]);
});

test('a run of capital words with an apostrophe part is one caps part', () => {
  expect(capsParts("He DOESN'T GO")).toEqual([
    { text: 'He ', caps: false },
    { text: "DOESN'T GO", caps: true },
  ]);
});

test('a typographic apostrophe stays inside the caps part', () => {
  expect(capsParts('He DOESN’T GO')).toEqual([
    { text: 'He ', caps: false },
    { text: 'DOESN’T GO', caps: true },
  ]);
});

test('a two letter word of capitals is caps', () => {
  expect(capsParts('I am OK')).toEqual([
    { text: 'I am ', caps: false },
    { text: 'OK', caps: true },
  ]);
});

test('text without capitals is one plain part', () => {
  expect(capsParts('I am fine')).toEqual([{ text: 'I am fine', caps: false }]);
});

test('a single capital letter is never caps', () => {
  expect(capsParts('I')).toEqual([{ text: 'I', caps: false }]);
});

test('empty text gives no parts', () => {
  expect(capsParts('')).toEqual([]);
});
