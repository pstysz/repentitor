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

test('revealOf fills the gap of an exercise with the answer in capitals', () => {
  expect(revealOf(card({}))).toBe('I usually GET UP at seven.');
  expect(revealOf(card({ type: 'choice', options: ['get up', 'gets up'] }))).toBe('I usually GET UP at seven.');
});

test('revealOf returns the answer of a fix exercise', () => {
  expect(revealOf(card({ type: 'fix', prompt: 'She work here.', answer: 'She works here.' }))).toBe('She works here.');
});
