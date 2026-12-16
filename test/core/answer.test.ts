import { describe, expect, test } from 'vitest';
import { type CheckTarget, checkAnswer, type Verdict } from '../../packages/core/src/answer/check.ts';
import { chance, intIn, pick, type Random, seeded } from '../support/random.ts';

const SEEDS = [1, 2, 78, 20_261_117];
const WORDS = ['live', 'work', 'bike', 'drink', 'house', 'water', 'deadline', 'birthday', 'beautiful', 'something'];
const FILLER = ['go', 'up', 'the', 'at', 'seven', 'comfortable', 'travel', 'coffee', 'is', 'not', 'do', 'you', 'we', 'it', 'home', 'cannot'];
const CONTRACTION_KEYS = ["don't", "I'm", "can't", "it's"];
const PREFIXES = ['to ', 'a ', 'an '];
const FLAGS = [
  { strictPunct: false, strictSpelling: false },
  { strictPunct: true, strictSpelling: false },
  { strictPunct: false, strictSpelling: true },
  { strictPunct: true, strictSpelling: true },
];

const target = (accept: readonly string[], flags: (typeof FLAGS)[number], alt: readonly string[] = []): CheckTarget => ({ accept, alt, ...flags });

const word = (random: Random): string => (chance(random, 0.5) ? pick(random, WORDS) : pick(random, FILLER));

const joiner = (random: Random): string => pick(random, [' ', ' ', ' ', ', ', ' - ', ' – ', '—', '; ', ': ']);

const phrase = (random: Random): string => {
  const words = Array.from({ length: intIn(random, 1, 4) }, () => word(random));
  if (chance(random, 0.3)) words.splice(intIn(random, 0, words.length), 0, pick(random, CONTRACTION_KEYS));
  if (chance(random, 0.15)) words[0] = `“${words[0]}”`;
  const body = words.reduce((text, each) => `${text}${joiner(random)}${each}`);
  const prefixed = (chance(random, 0.25) ? pick(random, PREFIXES) : '') + body + pick(random, ['', '', '.', '!', '?']);
  return chance(random, 0.3) ? prefixed.charAt(0).toUpperCase() + prefixed.slice(1) : prefixed;
};

const cardFor = (random: Random): CheckTarget =>
  target(
    Array.from({ length: intIn(random, 1, 3) }, () => phrase(random)),
    pick(random, FLAGS),
    Array.from({ length: intIn(random, 0, 2) }, () => phrase(random)),
  );

describe('checkAnswer', () => {
  test.each(SEEDS)('seed %i: every accept entry is correct for itself under every flag combination', (seed) => {
    const random = seeded(seed);
    for (let i = 0; i < 300; i++) {
      const card = cardFor(random);
      for (const entry of card.accept) {
        for (const flags of FLAGS) {
          expect(checkAnswer(entry, { ...card, ...flags }), `seed ${seed}, case ${i}: ${JSON.stringify({ entry, card })}`).toBe('correct');
        }
      }
    }
  });
});

type PunctRow = [string, string, string[], string[], Verdict];

const strictPunctRows: PunctRow[] = [
  ['trailing period is optional', 'Yes, I do', ['Yes, I do.'], [], 'correct'],
  ['trailing exclamation mark is optional', 'Watch out', ['Watch out!'], [], 'correct'],
  ['trailing question mark is required', 'Are you ready', ['Are you ready?'], [], 'wrong'],
  ['two trailing periods differ', 'Yes, I do..', ['Yes, I do.'], [], 'wrong'],
  ['space before a comma is free', 'Yes , I do', ['Yes, I do.'], [], 'correct'],
  ['missing space after a comma is free', 'Yes,I do', ['Yes, I do.'], [], 'correct'],
  ['semicolon is not a comma', 'I came, I saw', ['I came; I saw'], [], 'wrong'],
  ['colon is required', 'Note done', ['Note: done'], [], 'wrong'],
  ['colon matches', 'Note:done', ['Note: done'], [], 'correct'],
  ['spaced dashes are unified', 'well - maybe', ['well – maybe'], [], 'correct'],
  ['em dash without spaces stays a joined word', 'well—maybe', ['well - maybe'], [], 'wrong'],
  ['typographic quotes are unified', 'He said "no"', ['He said “no”'], [], 'correct'],
  ['quotes are required', 'He said no', ['He said "no"'], [], 'wrong'],
  ['contraction still expands', "I don't know.", ['I do not know.'], [], 'correct'],
  ['leading to is still optional', 'to wake up', ['wake up'], [], 'correct'],
  ['alt keeps its punctuation', 'Yes, I do', ['No, I do not.'], ['Yes, I do.'], 'alt'],
  ['alt without its comma is wrong', 'Yes I do', ['No, I do not.'], ['Yes, I do.'], 'wrong'],
  ['typo near a comma is wrong', 'Yes, I dio', ['Yes, I do.'], [], 'wrong'],
];

describe('strictPunct', () => {
  test.each(strictPunctRows)('%s', (_name, input, accept, alt, verdict) => {
    expect(checkAnswer(input, target(accept, { strictPunct: true, strictSpelling: false }, alt))).toBe(verdict);
  });
});
