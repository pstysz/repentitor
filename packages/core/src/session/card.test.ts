import { describe, expect, test } from 'vitest';
import l01 from '../../../../seed/L01.json' with { type: 'json' };
import { checkAnswer } from '../answer/check.ts';
import { exerciseKey, itemKey } from '../entry/key.ts';
import type { Lesson } from '../lesson/schema.ts';
import { gradeCard, lessonCards, type SessionCard, wordCount } from './card.ts';

type Exercise = Lesson['exercises'][number];

const lesson = l01 as Lesson;
const cards = lessonCards(lesson);
const byKey = (key: string) => cards.find((card) => card.key === key) as SessionCard;

const inlineFix: Lesson = {
  ...lesson,
  items: [
    {
      id: 'L01-c09',
      kind: 'correction',
      native: 'NATIVE: He goes home.',
      wrong: 'He go home.',
      answer: 'goes',
      full: 'He GOES home.',
      accept: ['goes'],
      alt: ['go'],
      note: 'Add -es.',
      tags: [],
      source: 'tutor',
      strictPunct: true,
    },
  ],
  exercises: [
    {
      id: 'L01-e09',
      type: 'gap',
      prompt: 'Fill in.',
      sentence: 'I ___ tea.',
      answer: 'drink',
      accept: ['drink'],
      alt: [],
      explain: 'Plain verb.',
    },
    {
      id: 'L01-e10',
      type: 'fix',
      prompt: 'Fix.',
      sentence: 'I drinks tea.',
      answer: 'I drink tea.',
      accept: ['I drink tea.'],
      alt: [],
      explain: 'No -s after I.',
      strictSpelling: true,
    },
    {
      id: 'L01-e11',
      type: 'choice',
      prompt: 'Choose.',
      sentence: 'I ___ tea.',
      options: ['drink', 'drinks'],
      answer: 'drink',
      explain: 'Plain verb.',
    },
  ],
};

const inlineVocab: Lesson = {
  ...lesson,
  items: [
    {
      id: 'L01-v09',
      kind: 'vocab',
      native: 'NATIVE: to rent',
      en: 'to rent',
      accept: ['to rent'],
      alt: [],
      note: 'regular verb',
      tags: [],
      source: 'tutor',
    },
  ],
  exercises: [],
};

describe('lessonCards', () => {
  test('lists items then exercises in lesson order', () => {
    expect(cards.map((card) => card.key)).toEqual([
      itemKey('L01', 'L01-v01'),
      itemKey('L01', 'L01-c01'),
      exerciseKey('L01', 'L01-e01'),
      exerciseKey('L01', 'L01-e02'),
      exerciseKey('L01', 'L01-e03'),
      exerciseKey('L01', 'L01-e04'),
    ]);
  });

  test('builds a vocab card without a context', () => {
    expect(lessonCards(inlineVocab)[0]).toMatchObject({ type: 'vocab', reveal: null });
  });

  test('builds a translate card from a translate exercise', () => {
    const card = byKey('L01:ex:L01-e04');
    expect(card).toMatchObject({
      type: 'translate',
      prompt: 'NATIVE: I wake up at seven.',
      cue: 'Translate into English.',
      answer: 'I wake up at seven.',
      options: null,
      reveal: null,
      linkedKey: 'L01:L01-v01',
      category: 'gram',
      explain: 'Wake up is a phrasal verb.',
    });
    expect(card.target).toEqual({ accept: ['I wake up at seven.'], alt: [], strictPunct: false, strictSpelling: false });
  });

  test('grades a translate card locally like a typed card', () => {
    const card = byKey('L01:ex:L01-e04');
    expect(gradeCard(card, 'I wake up at seven.')).toBe('correct');
    expect(gradeCard(card, 'I sleep.')).toBe('wrong');
  });

  test('builds a vocab card', () => {
    const card = byKey('L01:L01-v01');
    expect(card).toMatchObject({
      type: 'vocab',
      prompt: 'NATIVE: to wake up',
      answer: 'wake up',
      reveal: 'I wake up at seven every day.',
      cue: null,
      options: null,
      linkedKey: null,
      category: 'vocab',
      explain: 'Phrasal verb: wake up.',
    });
    expect(card.target).toEqual({ accept: ['wake up'], alt: [], strictPunct: false, strictSpelling: false });
  });

  test('builds a cloze card from a correction with cloze', () => {
    expect(byKey('L01:L01-c01')).toMatchObject({
      type: 'cloze',
      prompt: 'She ___ in an office.',
      cue: 'NATIVE: She works in an office.',
      answer: 'works',
      reveal: 'She WORKS in an office.',
      category: 'corr',
    });
  });

  test('grades a dash on a cloze card with a zero answer in alt', () => {
    const zeroCloze: Lesson = {
      ...lesson,
      items: [
        {
          id: 'L01-c08',
          kind: 'correction',
          native: 'NATIVE: I live in Berlin.',
          cloze: 'I live in ___ Berlin.',
          answer: 'the',
          full: 'I live in Berlin.',
          accept: ['the'],
          alt: ['∅'],
          note: 'No article before a city.',
          tags: [],
          source: 'tutor',
        },
      ],
      exercises: [],
    };
    const [card] = lessonCards(zeroCloze);
    expect(card?.type).toBe('cloze');
    expect(gradeCard(card as SessionCard, '-')).toBe('alt');
  });

  test('builds a fix card from a correction with wrong', () => {
    const [card] = lessonCards(inlineFix);
    expect(card).toMatchObject({ type: 'fix', prompt: 'He go home.', cue: 'NATIVE: He goes home.', category: 'corr' });
    expect(card?.target).toEqual({ accept: ['goes'], alt: ['go'], strictPunct: true, strictSpelling: false });
  });

  test('links an exercise to its item', () => {
    expect(byKey('L01:ex:L01-e01')).toMatchObject({
      type: 'gap',
      prompt: 'He ___ coffee every morning.',
      cue: 'Fill in the sentence.',
      answer: 'drinks',
      reveal: null,
      options: null,
      linkedKey: 'L01:L01-c01',
      category: 'gram',
      explain: 'After he/she/it we add -s.',
    });
  });

  test('a linked gap takes the native of its item as the cue', () => {
    const [, gap] = lessonCards({ ...inlineVocab, exercises: [{ ...inlineFix.exercises[0], itemId: 'L01-v09' } as Exercise] });
    expect(gap?.cue).toBe('NATIVE: to rent');
    expect(gap?.cueIsMeaning).toBe(true);
  });

  test('a gap linked to a correction item keeps its prompt as the cue', () => {
    const [, gap] = lessonCards({ ...inlineFix, exercises: [{ ...inlineFix.exercises[0], itemId: 'L01-c09' } as Exercise] });
    expect(gap?.cue).toBe('Fill in.');
    expect(gap?.cueIsMeaning).toBeUndefined();
    expect(gap?.linkedKey).toBe('L01:L01-c09');
  });

  test('an unlinked gap keeps its prompt as the cue', () => {
    const [, gap] = lessonCards(inlineFix);
    expect(gap?.cue).toBe('Fill in.');
    expect(gap?.cueIsMeaning).toBeUndefined();
  });

  test('a gap whose itemId matches no item keeps its prompt as the cue', () => {
    const [, gap] = lessonCards({ ...inlineVocab, exercises: [{ ...inlineFix.exercises[0], itemId: 'L01-x99' } as Exercise] });
    expect(gap?.cue).toBe('Fill in.');
    expect(gap?.cueIsMeaning).toBeUndefined();
  });

  test('leaves linkedKey null without itemId', () => {
    expect(byKey('L01:ex:L01-e03').linkedKey).toBeNull();
  });

  test('defaults the exercise target to its answer and honours strictSpelling', () => {
    const [, gap, fix, choice] = lessonCards(inlineFix);
    expect(gap?.target).toEqual({ accept: ['drink'], alt: [], strictPunct: false, strictSpelling: false });
    expect(fix?.target.strictSpelling).toBe(true);
    expect(choice?.target).toEqual({ accept: ['drink'], alt: [], strictPunct: false, strictSpelling: false });
  });

  test('keeps the choice options and grades them by exact pick', () => {
    const card = byKey('L01:ex:L01-e02');
    expect(card.options).toEqual(['live', 'lives']);
    expect(gradeCard(card, 'lives')).toBe('correct');
    expect(gradeCard(card, 'live')).toBe('wrong');
  });

  test('a choice pick must equal the answer, not match it fuzzily', () => {
    const card: SessionCard = { ...byKey('L01:ex:L01-e02'), options: ['to go', 'go', 'going'], answer: 'to go' };
    expect(gradeCard(card, 'go')).toBe('wrong');
    expect(gradeCard(card, 'going')).toBe('wrong');
    expect(gradeCard(card, 'to go')).toBe('correct');
  });

  test('grades a card without options with checkAnswer', () => {
    const card = byKey('L01:L01-c01');
    expect(gradeCard(card, 'works')).toBe(checkAnswer('works', card.target));
    expect(gradeCard(card, '')).toBe('empty');
  });
});

describe('wordCount', () => {
  test.each([
    ['works', 1],
    ['have lived', 2],
    ['run out of', 3],
    ['Fine, thanks.', 2],
    ['well-known', 1],
    ['', 1],
  ])('counts %j as %i', (text, count) => {
    expect(wordCount(text)).toBe(count);
  });
});
