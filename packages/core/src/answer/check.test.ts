import { describe, expect, test } from 'vitest';
import { type CheckTarget, checkAnswer, type HintUse, outcomeOf, type Verdict } from './check.ts';

const target = (accept: string[], patch: Partial<CheckTarget> = {}): CheckTarget => ({
  accept,
  alt: [],
  strictPunct: false,
  strictSpelling: false,
  ...patch,
});

type Row = [string, string, string[], Partial<CheckTarget>, Verdict];

const rows: Row[] = [
  ['blank', '   ', ['wake up'], {}, 'empty'],
  ['case and punctuation', 'Wake up!', ['wake up'], {}, 'correct'],
  ['leading to', 'to wake up', ['wake up'], {}, 'correct'],
  ['other words', 'get up', ['wake up'], {}, 'wrong'],
  ['alt match', 'get up', ['wake up'], { alt: ['get up'] }, 'alt'],
  ['alt typo', 'get upp', ['wake up'], { alt: ['get up'] }, 'wrong'],
  ['leading a', 'a deadline', ['deadline'], {}, 'correct'],
  ['leading an', 'an apple', ['apple'], {}, 'correct'],
  ['one letter in 6 letters', 'drinkk', ['drinks'], {}, 'typo'],
  ['one letter in 8 letters', 'deadlne', ['deadline'], {}, 'typo'],
  ['two letters in 8 letters', 'dedlne', ['deadline'], {}, 'wrong'],
  ['transposition in 4 letters', 'liev', ['live'], {}, 'wrong'],
  ['two letters in 9 letters', 'beutifull', ['beautiful'], {}, 'typo'],
  ['three letters in 9 letters', 'butifull', ['beautiful'], {}, 'wrong'],
  ['one letter in 11 letters', 'comfrtable', ['comfortable'], {}, 'typo'],
  ['three letters in 11 letters', 'comftble', ['comfortable'], {}, 'wrong'],
  ['typo inside a sentence', 'I wake up at sevn.', ['I wake up at seven.'], {}, 'typo'],
  ['two words differ', 'Shee goess to work by bus.', ['She goes to work by bus.'], {}, 'wrong'],
  ['strictSpelling turns typo off', 'deadlne', ['deadline'], { strictSpelling: true }, 'wrong'],
  ['strictPunct turns typo off', 'deadlne', ['deadline'], { strictPunct: true }, 'wrong'],
  ['strictPunct needs the comma', 'Yes I do', ['Yes, I do.'], { strictPunct: true }, 'wrong'],
  ['strictPunct with the comma', 'Yes, I do', ['Yes, I do.'], { strictPunct: true }, 'correct'],
  ['punctuation is free by default', 'Yes I do', ['Yes, I do.'], {}, 'correct'],
  ['contraction expands', "I don't know", ['I do not know'], {}, 'correct'],
  ['contraction without apostrophe', 'I dont know', ['I do not know'], {}, 'correct'],
  ['typographic apostrophe', 'I don’t know', ['I do not know'], {}, 'correct'],
  ['ambiguous contraction stays wrong', 'ill go', ["I'll go"], {}, 'wrong'],
  ['can not is cannot', 'I can not swim', ["I can't swim"], {}, 'correct'],
  ['no accent folding', 'café', ['cafe'], {}, 'wrong'],
  ['typed skip', 'skip', ['wake up'], {}, 'wrong'],
  ['word naming a prototype member', 'constructor', ['constructor'], {}, 'correct'],
  ['typo in a word naming a prototype member', 'constructr', ['constructor'], {}, 'typo'],
  ['typo after leading to', 'to recive', ['receive'], {}, 'typo'],
  ['typo after leading an', 'an aple', ['apple'], {}, 'typo'],
  ['strictSpelling turns typo off after leading to', 'to recive', ['receive'], { strictSpelling: true }, 'wrong'],
  ['short word after leading a', 'a cat', ['act'], {}, 'wrong'],
];

describe('checkAnswer', () => {
  test.each(rows)('matches the legacy verdict: %s', (_name, input, accept, patch, verdict) => {
    expect(checkAnswer(input, target(accept, patch))).toBe(verdict);
  });
});

describe('outcomeOf', () => {
  test.each([
    ['skip', 'none', 'skip'],
    ['wrong', 'initials', 'wrong'],
    ['wrong', 'more', 'wrong'],
    ['correct', 'initials', 'initials'],
    ['alt', 'initials', 'initials'],
    ['typo', 'initials', 'initials'],
    ['correct', 'more', 'hint'],
    ['alt', 'more', 'hint'],
    ['typo', 'more', 'hint'],
    ['correct', 'none', 'correct'],
    ['alt', 'none', 'alt'],
    ['typo', 'none', 'typo'],
    ['wrong', 'none', 'wrong'],
  ] as const satisfies readonly (readonly [Exclude<Verdict, 'empty'> | 'skip', HintUse, string])[])(
    'derives the outcome of %s with hints %s',
    (verdict, hints, outcome) => {
      expect(outcomeOf(verdict, hints)).toBe(outcome);
    },
  );
});
