import { describe, expect, test } from 'vitest';
import { type CheckTarget, checkAnswer, type Verdict } from '../../packages/core/src/answer/check.ts';
import { chance, intIn, pick, type Random, seeded } from '../support/random.ts';
import { loadLegacy } from './source.ts';

const SEEDS = [1, 2, 78, 20_261_117];
const CASES = 3000;
const WORDS: Readonly<Record<number, readonly string[]>> = {
  4: ['live', 'work', 'bike', 'rain', 'door'],
  5: ['drink', 'house', 'water', 'green', 'happy'],
  8: ['deadline', 'birthday', 'neighbor', 'tomorrow', 'building'],
  9: ['beautiful', 'something', 'important', 'vegetable', 'yesterday'],
};
const LENGTHS = [4, 5, 8, 9];
const FILLER = ['go', 'up', 'the', 'at', 'seven', 'comfortable', 'travel', 'coffee', 'is', 'not', 'do', 'you', 'we', 'it', 'home', 'cannot'];
const SUBSTITUTES = ['q', 'x', 'z'];
const PREFIXES = ['to ', 'a ', 'an '];
const APOSTROPHES = ["'", '’', '‘', '`', ''];
const FLAGS = [
  { strictPunct: false, strictSpelling: false },
  { strictPunct: true, strictSpelling: false },
  { strictPunct: false, strictSpelling: true },
  { strictPunct: true, strictSpelling: true },
];

const legacy = loadLegacy();
const contractions = Object.entries(legacy.CONTRACTIONS);
const noApostrophe = new Set(Object.keys(legacy.NO_APOS));

const target = (accept: readonly string[], flags: (typeof FLAGS)[number], alt: readonly string[] = []): CheckTarget => ({ accept, alt, ...flags });

const both = (input: string, card: CheckTarget): { legacy: string; port: Verdict } => ({
  legacy: legacy.checkText(input, card).verdict,
  port: checkAnswer(input, card),
});

const substitute = (random: Random, word: string, count: number): string => {
  const letters = [...word];
  const positions = new Set<number>();
  while (positions.size < count) positions.add(intIn(random, 0, letters.length - 1));
  for (const at of positions) letters[at] = pick(random, SUBSTITUTES);
  return letters.join('');
};

const MUTATIONS: readonly ((random: Random, word: string) => string)[] = [
  (random, word) => substitute(random, word, intIn(random, 1, Math.min(3, word.length))),
  (random, word) => {
    const at = intIn(random, 0, word.length);
    return word.slice(0, at) + pick(random, SUBSTITUTES) + word.slice(at);
  },
  (random, word) => {
    const at = intIn(random, 0, word.length - 1);
    return word.slice(0, at) + word.slice(at + 1);
  },
  (random, word) => {
    const at = intIn(random, 0, Math.max(0, word.length - 2));
    return word.slice(0, at) + word.slice(at + 1, at + 2) + word.slice(at, at + 1) + word.slice(at + 2);
  },
];

const word = (random: Random): string =>
  chance(random, 0.5) ? pick(random, WORDS[pick(random, LENGTHS)] as readonly string[]) : pick(random, FILLER);

const joiner = (random: Random): string => pick(random, [' ', ' ', ' ', ', ', ' - ', ' – ', '—', '; ', ': ']);

const phrase = (random: Random): string => {
  const words = Array.from({ length: intIn(random, 1, 4) }, () => word(random));
  if (chance(random, 0.3)) words.splice(intIn(random, 0, words.length), 0, pick(random, contractions)[0]);
  if (chance(random, 0.15)) words[0] = `“${words[0]}”`;
  const body = words.reduce((text, each) => `${text}${joiner(random)}${each}`);
  const prefixed = (chance(random, 0.25) ? pick(random, PREFIXES) : '') + body + pick(random, ['', '', '.', '!', '?']);
  return chance(random, 0.3) ? prefixed.charAt(0).toUpperCase() + prefixed.slice(1) : prefixed;
};

const mapWord = (random: Random, text: string, change: (word: string) => string): string => {
  const words = text.split(' ');
  const at = intIn(random, 0, words.length - 1);
  words[at] = change(words[at] as string);
  return words.join(' ');
};

const TRANSFORMS: readonly ((random: Random, text: string) => string)[] = [
  (random, text) => mapWord(random, text, (each) => pick(random, MUTATIONS)(random, each)),
  (random, text) =>
    mapWord(
      random,
      mapWord(random, text, (each) => substitute(random, each, 1)),
      (each) => substitute(random, each, 1),
    ),
  (random, text) => (PREFIXES.some((prefix) => text.startsWith(prefix)) ? text.replace(/^\S+ /, '') : pick(random, PREFIXES) + text),
  (random, text) => text.replaceAll("'", pick(random, APOSTROPHES)),
  (_random, text) => contractions.reduce((each, [key, value]) => each.replaceAll(key, value), text),
  (_random, text) => contractions.reduce((each, [key, value]) => each.replaceAll(value, key), text),
  (random, text) => text.replace(/[.,!?;:]/g, () => pick(random, ['', '.', ',', ' ,', '!', '?'])),
  (random, text) => `${text}${pick(random, ['.', '!', '?', '..', ' .', '"'])}`,
  (_random, text) => text.replaceAll('"', '“').replaceAll('“', '„'),
  (random, text) => text.replaceAll(' - ', pick(random, [' – ', '—', '-', ' — ', '  -  '])),
  (random, text) => text.replaceAll(' ', pick(random, [' ', '  ', '\t', ' \n '])),
  (_random, text) => text.toUpperCase(),
];

const inputFor = (random: Random, card: CheckTarget): string => {
  const roll = random();
  if (roll < 0.04) return pick(random, ['', '   ']);
  if (roll < 0.12) return phrase(random);
  let text = roll < 0.25 && card.alt.length > 0 ? pick(random, card.alt) : pick(random, card.accept);
  for (let i = intIn(random, 0, 3); i > 0; i--) text = pick(random, TRANSFORMS)(random, text);
  return text;
};

const cardFor = (random: Random): CheckTarget =>
  target(
    Array.from({ length: intIn(random, 1, 3) }, () => phrase(random)),
    pick(random, FLAGS),
    Array.from({ length: intIn(random, 0, 2) }, () => phrase(random)),
  );

const expectTypoUnderLooseFlags = (input: string, accept: string, typo: boolean) => {
  for (const flags of FLAGS) {
    const expected = typo && !flags.strictPunct && !flags.strictSpelling ? 'typo' : 'wrong';
    expect(both(input, target([accept], flags)), `${input} against ${accept}`).toEqual({ legacy: expected, port: expected });
  }
};

const portVerdict = (input: string, card: CheckTarget, legacyVerdict: string): string => {
  if (legacyVerdict !== 'wrong' || card.strictPunct || card.strictSpelling) return legacyVerdict;
  const mine = legacy.variants(input, false);
  const typo = card.accept.some((entry) => legacy.variants(entry, false).some((target) => mine.some((each) => legacy.isTypo(each, target))));
  return typo ? 'typo' : legacyVerdict;
};

const flagName = ({ strictPunct, strictSpelling }: CheckTarget): string => `strictPunct ${strictPunct}, strictSpelling ${strictSpelling}`;

describe('checkAnswer against legacy checkText', () => {
  test.each(SEEDS)('seed %i: generated corpus gives the same verdict', (seed) => {
    const random = seeded(seed);
    const seen = new Map<string, Set<string>>();
    for (let i = 0; i < CASES; i++) {
      const card = cardFor(random);
      const input = inputFor(random, card);
      const result = both(input, card);
      expect(result.port, `seed ${seed}, case ${i}: ${JSON.stringify({ input, card })}`).toBe(portVerdict(input, card, result.legacy));
      seen.set(flagName(card), (seen.get(flagName(card)) ?? new Set()).add(result.port));
    }
    for (const flags of FLAGS) {
      const verdicts =
        flags.strictPunct || flags.strictSpelling ? ['alt', 'correct', 'empty', 'wrong'] : ['alt', 'correct', 'empty', 'typo', 'wrong'];
      expect([...(seen.get(flagName(target([], flags))) ?? [])].sort(), `seed ${seed}`).toEqual(verdicts);
    }
  });

  const distances = LENGTHS.flatMap((length) => [1, 2, 3].map((distance) => [length, distance] as const));

  test.each(distances)('a word of %i letters at distance %i gives the verdict of its length', (length, distance) => {
    const random = seeded(length * 10 + distance);
    const typo = (length >= 5 && distance === 1) || (length >= 9 && distance === 2);
    for (const each of WORDS[length] as readonly string[]) {
      const changed = substitute(random, each, distance);
      expect(legacy.lev(each, changed)).toBe(distance);
      expect(legacy.lev(changed, each)).toBe(distance);
      expect(legacy.isTypo(`i see the ${changed} today`, `i see the ${each} today`)).toBe(typo);
      expectTypoUnderLooseFlags(changed, each, typo);
      expectTypoUnderLooseFlags(`I see the ${changed} today.`, `I see the ${each} today.`, typo);
      expectTypoUnderLooseFlags(changed, `an ${each}`, typo);
      for (const flags of FLAGS) {
        const port = typo && !flags.strictPunct && !flags.strictSpelling ? 'typo' : 'wrong';
        expect(both(`to ${changed}`, target([each], flags)), `to ${changed} against ${each}`).toEqual({ legacy: 'wrong', port });
      }
    }
  });

  test.each(LENGTHS)('a word of %i letters with one letter added or dropped', (length) => {
    const typo = length >= 5;
    for (const each of WORDS[length] as readonly string[]) {
      for (const changed of [`${each}q`, each.slice(1)]) {
        expect(legacy.lev(each, changed)).toBe(1);
        expect(both(changed, target([each], FLAGS[0] as (typeof FLAGS)[0])), changed).toEqual({
          legacy: typo ? 'typo' : 'wrong',
          port: typo ? 'typo' : 'wrong',
        });
      }
    }
  });

  test.each(PREFIXES)('the leading "%s" is optional on both sides', (prefix) => {
    for (const each of Object.values(WORDS).flat()) {
      expect(legacy.variants(`${prefix}${each}`, false)).toEqual([`${prefix}${each}`, each]);
      for (const flags of FLAGS) {
        expect(both(`${prefix}${each}`, target([each], flags))).toEqual({ legacy: 'correct', port: 'correct' });
        expect(both(each, target([`${prefix}${each}`], flags))).toEqual({ legacy: 'correct', port: 'correct' });
      }
    }
  });

  test.each(contractions)('the contraction %s expands to %s with and without the apostrophe', (key, value) => {
    expect(legacy.norm(key, false)).toBe(value);
    expect(legacy.norm(key.replace("'", '’'), true)).toBe(value);
    const bare = key.replace("'", '');
    for (const flags of FLAGS) {
      for (const accept of [key, value, `${value}.`]) {
        for (const input of [key, key.replace("'", '’'), key.replace("'", '`'), key.toUpperCase()]) {
          expect(both(input, target([accept], flags)), `${input} against ${accept}`).toEqual({ legacy: 'correct', port: 'correct' });
          expect(both(`Maybe ${input} now`, target([`maybe ${accept.replace(/\.$/, '')} now`], flags)), `${input} in a sentence`).toEqual({
            legacy: 'correct',
            port: 'correct',
          });
        }
        const expected = noApostrophe.has(bare) ? 'correct' : 'wrong';
        expect(both(bare, target([accept], flags)), `${bare} against ${accept}`).toEqual({ legacy: expected, port: expected });
      }
    }
  });

  test.each(SEEDS)('seed %i: every accept entry is correct for itself under every flag combination', (seed) => {
    const random = seeded(seed);
    for (let i = 0; i < 300; i++) {
      const card = cardFor(random);
      for (const entry of card.accept) {
        for (const flags of FLAGS) {
          const result = both(entry, { ...card, ...flags });
          expect(result, `seed ${seed}, case ${i}: ${JSON.stringify({ entry, card })}`).toEqual({ legacy: 'correct', port: 'correct' });
        }
      }
    }
  });

  test('port reads the contraction tables by own keys only, legacy matched prototype names', () => {
    const card = target(['constructor'], FLAGS[0] as (typeof FLAGS)[0]);
    expect(legacy.norm('constructor', false)).not.toBe('constructor');
    expect(both('constructr', card)).toEqual({ legacy: 'wrong', port: 'typo' });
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
    expect(both(input, target(accept, { strictPunct: true, strictSpelling: false }, alt))).toEqual({ legacy: verdict, port: verdict });
  });
});
