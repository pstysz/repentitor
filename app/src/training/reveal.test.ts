import type { SessionCard } from '@repentitor/core/session/card';
import { expect, test } from 'vitest';
import { revealOf } from './reveal.ts';

const card = (over: Partial<SessionCard>): SessionCard => ({
  key: 'L01/e/e1',
  type: 'gap',
  prompt: 'I usually ___ at seven.',
  cue: null,
  answer: 'get up',
  target: { accept: ['get up'], alt: [], strictPunct: false, strictSpelling: false },
  options: null,
  reveal: null,
  explain: '',
  linkedKey: null,
  category: 'gram',
  ...over,
});

test('revealOf returns the answer of a vocab card, not its context sentence', () => {
  expect(revealOf(card({ type: 'vocab', reveal: 'I get up early.' }))).toBe('get up');
});

test('revealOf returns the item text of other types', () => {
  expect(revealOf(card({ type: 'fix', reveal: 'She WORKS here.' }))).toBe('She WORKS here.');
});

test('revealOf splits a gap exercise at the gap with the answer in capitals as the marked part', () => {
  const parts = [
    { text: 'I usually ', caps: false },
    { text: 'GET UP', caps: true },
    { text: ' at seven.', caps: false },
  ];
  expect(revealOf(card({}))).toEqual(parts);
  expect(revealOf(card({ type: 'choice', options: ['get up', 'gets up'] }))).toEqual(parts);
});

test('revealOf marks a one-letter answer and leaves an acronym of the sentence unmarked', () => {
  expect(revealOf(card({ prompt: 'She has ___ cat.', answer: 'a' }))).toEqual([
    { text: 'She has ', caps: false },
    { text: 'A', caps: true },
    { text: ' cat.', caps: false },
  ]);
  expect(revealOf(card({ prompt: 'The BBC ___ news.', answer: 'reads' }))).toEqual([
    { text: 'The BBC ', caps: false },
    { text: 'READS', caps: true },
    { text: ' news.', caps: false },
  ]);
});

test('revealOf drops an empty part at the edge of the sentence', () => {
  expect(revealOf(card({ prompt: '___ here.', answer: 'sit' }))).toEqual([
    { text: 'SIT', caps: true },
    { text: ' here.', caps: false },
  ]);
});

test('revealOf returns the answer of a fix exercise', () => {
  expect(revealOf(card({ type: 'fix', prompt: 'She work here.', answer: 'She works here.' }))).toBe('She works here.');
});
