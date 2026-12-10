import { describe, expect, test } from 'vitest';
import homework from '../../../../seed/H01.json' with { type: 'json' };
import lessonSeed from '../../../../seed/L01.json' with { type: 'json' };
import { checkAnswer } from '../answer/check.ts';
import { type Lesson, lessonSchema, lessonShape } from './schema.ts';

type Path = (string | number)[];
type Change = [Path, unknown];
type Node = Record<string | number, unknown>;

const edited = (...changes: Change[]): unknown => {
  const doc = structuredClone(lessonSeed);
  for (const [path, value] of changes) {
    let node: unknown = doc;
    for (const key of path.slice(0, -1)) node = (node as Node)[key];
    const last = path.at(-1) as string | number;
    if (value === undefined) delete (node as Node)[last];
    else (node as Node)[last] = value;
  }
  return doc;
};

const failedPaths = (input: unknown): string[] => {
  const result = lessonSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
};

const byteLength = (input: unknown): number => new TextEncoder().encode(JSON.stringify(input)).length;

const withBytes = (size: number): unknown => {
  const padding = size - byteLength(edited([['topic'], '']));
  return edited([['topic'], 'x'.repeat(padding)]);
};

const secondGrammar = { ...lessonSeed.grammar[0], title: 'Another rule' };

describe('lessonSchema', () => {
  test('parses the seed lessons', () => {
    expect(lessonSchema.safeParse(lessonSeed).success).toBe(true);
    expect(lessonSchema.safeParse(homework).success).toBe(true);
  });

  const failing: [string, Change[], string][] = [
    ['an unknown key on the lesson', [[['extra'], 1]], ''],
    ['an unknown key on an item', [[['items', 0, 'extra'], 1]], 'items.0'],
    ['an unknown key on an exercise', [[['exercises', 0, 'extra'], 1]], 'exercises.0'],
    ['schemaVersion 2', [[['schemaVersion'], 2]], 'schemaVersion'],
    ['an id with an unknown letter', [[['id'], 'X01']], 'id'],
    ['an id with one digit', [[['id'], 'L1']], 'id'],
    ['an H id on kind lesson', [[['id'], 'H01']], 'id'],
    ['an id that differs from number', [[['id'], 'L02']], 'id'],
    [
      'an id padded beyond 2 digits',
      [
        [['id'], 'L001'],
        [['number'], 1],
      ],
      'id',
    ],
    ['an id of number 0 on number 1', [[['id'], 'L00']], 'id'],
    ['a date that does not exist', [[['date'], '2026-02-30']], 'date'],
    ['a date without zero padding', [[['date'], '2026-1-12']], 'date'],
    ['order 0', [[['order'], 0]], 'order'],
    ['a source outside the enum', [[['items', 0, 'source'], 'teacher']], 'items.0.source'],
    ['an empty native', [[['items', 0, 'native'], '']], 'items.0.native'],
    ['a legacy pl key on an item', [[['items', 0, 'pl'], 'NATIVE: to wake up']], 'items.0'],
    [
      'a translate exercise with pl instead of native',
      [
        [['exercises', 3, 'pl'], 'NATIVE: I wake up at seven.'],
        [['exercises', 3, 'native'], undefined],
      ],
      'exercises.3',
    ],
    ['a non-boolean strictSpelling on an exercise', [[['exercises', 0, 'strictSpelling'], 'yes']], 'exercises.0.strictSpelling'],
    ['an empty accept entry', [[['items', 0, 'accept', 0], '']], 'items.0.accept.0'],
    ['an empty accept', [[['items', 0, 'accept'], []]], 'items.0.accept'],
    ['a correction with cloze and wrong', [[['items', 1, 'wrong'], 'She work in an office.']], 'items.1'],
    ['a correction with neither cloze nor wrong', [[['items', 1, 'cloze'], undefined]], 'items.1'],
    ['a correction cloze without a blank', [[['items', 1, 'cloze'], 'She works in an office.']], 'items.1'],
    ['an empty vocab context', [[['items', 0, 'context'], '']], 'items.0.context'],
    ['a choice exercise with 1 option', [[['exercises', 1, 'options'], ['lives']]], 'exercises.1.options'],
    ['a choice answer that is no option', [[['exercises', 1, 'answer'], 'lived']], 'exercises.1.answer'],
    ['a gap sentence without a blank', [[['exercises', 0, 'sentence'], 'He drinks coffee.']], 'exercises.0.sentence'],
    ['an itemId that names no item', [[['exercises', 0, 'itemId'], 'L01-x99']], 'exercises.0.itemId'],
    ['an item id with a colon', [[['items', 0, 'id'], 'L01:v01']], 'items.0.id'],
    ['an exercise id of 33 characters', [[['exercises', 0, 'id'], 'e'.repeat(33)]], 'exercises.0.id'],
    ['a repeated item id', [[['items', 1, 'id'], 'L01-v01']], 'items.1.id'],
    ['a repeated grammar id', [[['grammar', 1], { ...secondGrammar }]], 'grammar.1.id'],
    ['a repeated exercise id', [[['exercises', 1, 'id'], 'L01-e01']], 'exercises.1.id'],
    ['grammar without examples', [[['grammar', 0, 'examples'], []]], 'grammar.0.examples'],
    ['a lesson of 100,000 bytes', [[['topic'], 'x'.repeat(100_000)]], ''],
  ];

  test('accepts a lesson of 99,999 bytes and rejects one of 100,000', () => {
    expect(byteLength(withBytes(99_999))).toBe(99_999);
    expect(byteLength(withBytes(100_000))).toBe(100_000);
    expect(failedPaths(withBytes(99_999))).toEqual([]);
    expect(failedPaths(withBytes(100_000))).toEqual(['']);
  });

  test.each(failing)('rejects %s', (_name, changes, path) => {
    expect(failedPaths(edited(...changes))).toContain(path);
  });

  const passing: [string, Change[]][] = [
    ['the date 0050-01-01', [[['date'], '0050-01-01']]],
    ['an empty item note', [[['items', 0, 'note'], '']]],
    ['a vocab item without context', [[['items', 0, 'context'], undefined]]],
    [
      'a correction with wrong and no cloze or context',
      [
        [['items', 1, 'cloze'], undefined],
        [['items', 1, 'context'], undefined],
        [['items', 1, 'wrong'], 'She work in an office.'],
      ],
    ],
    [
      'a choice exercise without accept and alt, and a sentence without a blank',
      [
        [['exercises', 1, 'accept'], undefined],
        [['exercises', 1, 'alt'], undefined],
        [['exercises', 1, 'sentence'], 'My sister lives near the station.'],
      ],
    ],
    ['a translate exercise without alt', [[['exercises', 3, 'alt'], undefined]]],
    ['an exercise with strictSpelling', [[['exercises', 0, 'strictSpelling'], true]]],
    ['the same id in items and grammar', [[['grammar', 0, 'id'], 'L01-v01']]],
    [
      'id L100 with number 100',
      [
        [['id'], 'L100'],
        [['number'], 100],
      ],
    ],
  ];

  test.each(passing)('accepts %s', (_name, changes) => {
    expect(failedPaths(edited(...changes))).toEqual([]);
  });
});

describe('lessonShape', () => {
  test('accepts what only the value rules reject', () => {
    const zeroOrder = edited([['order'], 0]);
    const noExamples = edited([['grammar', 0, 'examples'], []]);
    for (const input of [zeroOrder, noExamples]) {
      expect(lessonShape.safeParse(input).success).toBe(true);
      expect(lessonSchema.safeParse(input).success).toBe(false);
    }
  });

  test('lessonShape rejects an empty accept', () => {
    expect(lessonShape.safeParse(edited([['items', 0, 'accept'], []])).success).toBe(false);
  });

  test('rejects an item id outside the id pattern', () => {
    expect(lessonShape.safeParse(edited([['items', 0, 'id'], 'L01:v01'])).success).toBe(false);
  });
});

type VocabItem = Extract<Lesson['items'][number], { kind: 'vocab' }>;

const isVocab = (item: Lesson['items'][number]): item is VocabItem => item.kind === 'vocab';

describe('Lesson', () => {
  test('types an optional key as absent, not undefined', () => {
    const item = lessonSchema.parse(lessonSeed).items.find(isVocab);
    if (item === undefined) throw new Error('missing vocab item');
    // @ts-expect-error exactOptionalPropertyTypes rejects an explicit undefined
    const explicit: VocabItem = { ...item, strictPunct: undefined };
    expect(explicit).toBeDefined();
  });

  test('feeds a parsed item to checkAnswer', () => {
    const lesson: Lesson = lessonSchema.parse(lessonSeed);
    const item = lesson.items.find(isVocab);
    if (item === undefined) throw new Error('missing vocab item');
    const verdict = checkAnswer('wake up', {
      accept: item.accept,
      alt: item.alt,
      strictPunct: item.strictPunct ?? false,
      strictSpelling: item.strictSpelling ?? false,
    });
    expect(verdict).toBe('correct');
  });
});
