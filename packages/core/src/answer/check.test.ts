import { describe, expect, test } from 'vitest';
import { type CheckTarget, checkAnswer, type HintUse, outcomeOf, sameAnswer, type Verdict } from './check.ts';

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
  ['lets is not let us', 'lets go', ['let us go'], {}, 'wrong'],
  ['can not is cannot', 'I can not swim', ["I can't swim"], {}, 'correct'],
  ['no accent folding', 'café', ['cafe'], {}, 'wrong'],
  ['typed skip', 'skip', ['wake up'], {}, 'wrong'],
  ['word naming a prototype member', 'constructor', ['constructor'], {}, 'correct'],
  ['typo in a word naming a prototype member', 'constructr', ['constructor'], {}, 'typo'],
  ['typo after leading to', 'to recive', ['receive'], {}, 'typo'],
  ['typo after leading an', 'an aple', ['apple'], {}, 'typo'],
  ['strictSpelling turns typo off after leading to', 'to recive', ['receive'], { strictSpelling: true }, 'wrong'],
  ['short word after leading a', 'a cat', ['act'], {}, 'wrong'],
  ['zero answer against alt', '-', ['the'], { alt: ['∅'] }, 'alt'],
  ['zero answer against accept', '-', ['∅'], {}, 'correct'],
  ['en dash as zero answer', '–', ['the'], { alt: ['∅'] }, 'alt'],
  ['typed empty set', '∅', ['the'], { alt: ['∅'] }, 'alt'],
  ['zero answer with strictPunct', '-', ['the'], { alt: ['∅'], strictPunct: true }, 'alt'],
  ['zero answer without a zero entry', '-', ['the'], {}, 'wrong'],
  ['word against a zero entry', 'the', ['a'], { alt: ['∅'] }, 'wrong'],
];

const twoFullForms: Row[] = [
  ['is or has: has', "It's been raining", ['It has been raining'], {}, 'correct'],
  ['is or has: is', "It's raining", ['It is raining'], {}, 'correct'],
  ['would or had: had', "I'd gone", ['I had gone'], {}, 'correct'],
  ['would or had: would', "I'd go", ['I would go'], {}, 'correct'],
  ['contraction in the input against an alt entry', "It's been raining", ['It was raining'], { alt: ['It has been raining'] }, 'alt'],
  ['without apostrophe: has', 'hes gone', ['he has gone'], {}, 'correct'],
  ['without apostrophe: had', 'youd gone', ['you had gone'], {}, 'correct'],
  ['full form never matches the other full form', 'It is been raining', ['It has been raining'], {}, 'wrong'],
  ['typo beside the contraction', "It's been rainin", ['It has been raining'], {}, 'typo'],
  ['typo of a word against a contraction in the input', "I'd go", ['I could go'], {}, 'typo'],
  ['typo of the full form against a contraction entry', 'I woud go', ["I'd go"], {}, 'typo'],
  ['same contraction in the entry', "It's raining", ["It's raining"], {}, 'correct'],
  ['first full form against a contraction entry', 'It is raining', ["It's raining"], {}, 'correct'],
  ['strictPunct with a comma after the contraction', "Yes, it's, I think", ['Yes, it has, I think'], { strictPunct: true }, 'correct'],
  ['strictPunct with a period after the contraction', "Yes, it's.", ['Yes, it has.'], { strictPunct: true }, 'correct'],
  ['strictPunct keeps the comma check', "Yes it's", ['Yes, it has.'], { strictPunct: true }, 'wrong'],
  ['second full form against a contraction entry', 'It has been raining', ["It's been raining"], {}, 'correct'],
  ['second full form against a contraction alt entry', 'It has been raining', ['It was raining'], { alt: ["It's been raining"] }, 'alt'],
  ['typo beside the second full form against a contraction entry', 'It has been rainin', ["It's been raining"], {}, 'typo'],
];

const contractions: [string, string][] = [
  ["they'll", 'they will'],
  ["they've", 'they have'],
  ["they'd", 'they would'],
  ["they'd", 'they had'],
  ["it'll", 'it will'],
  ["that'll", 'that will'],
  ["mustn't", 'must not'],
  ["needn't", 'need not'],
  ["what's", 'what is'],
  ["what's", 'what has'],
  ["who's", 'who is'],
  ["who's", 'who has'],
  ["where's", 'where is'],
  ["where's", 'where has'],
  ["let's", 'let us'],
  ["should've", 'should have'],
  ["could've", 'could have'],
  ["would've", 'would have'],
];

describe('checkAnswer', () => {
  test.each(contractions)('reads %s and %s as the same answer', (short, full) => {
    expect(checkAnswer(short, target([full]))).toBe('correct');
    expect(checkAnswer(full, target([short]))).toBe('correct');
  });

  test.each(rows)('matches the legacy verdict: %s', (_name, input, accept, patch, verdict) => {
    expect(checkAnswer(input, target(accept, patch))).toBe(verdict);
  });

  test.each(twoFullForms)('contraction with two full forms: %s', (_name, input, accept, patch, verdict) => {
    expect(checkAnswer(input, target(accept, patch))).toBe(verdict);
  });
});

describe('sameAnswer', () => {
  test.each<[string, string, string, boolean, boolean]>([
    ['case and spaces', 'Is  working', 'is working', false, true],
    ['a contraction', "It's raining.", 'It is raining.', false, true],
    ['a leading article', 'A cat sits on the mat.', 'Cat sits on the mat.', false, false],
    ['a leading to', 'to wake up', 'wake up', false, false],
    ['punctuation when not strict', 'Yes it is', 'Yes, it is.', false, true],
    ['punctuation when strict', 'Yes it is', 'Yes, it is.', true, false],
  ])('%s', (_name, a, b, strictPunct, same) => {
    expect(sameAnswer(a, b, strictPunct)).toBe(same);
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
