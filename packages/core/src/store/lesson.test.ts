import { describe, expect, test } from 'vitest';
import lessonSeed from '../../../../seed/L01.json' with { type: 'json' };
import { NOW } from '../test-support.ts';
import { lessonDocSchema } from './lesson.ts';

const synced = { ...structuredClone(lessonSeed), updatedAt: NOW };

const full = {
  ...synced,
  promptVersion: 'lesson-v3',
  hash: 'h1',
  explanations: { items: { 'L01-c01': { text: 'why' } }, exercises: { 'L01-e01': { text: 'why' } } },
  deletedAt: NOW,
};

const failedPaths = (input: unknown): string[] => {
  const result = lessonDocSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
};

describe('lessonDocSchema', () => {
  test.each([
    ['a full lesson document', full],
    ['a lesson document without the optional fields', synced],
    ['a lesson document with only item explanations', { ...synced, explanations: { items: { 'L01-c01': 'why' } } }],
    ['a lesson document with only exercise explanations', { ...synced, explanations: { exercises: { 'L01-e01': 'why' } } }],
    ['a null updatedAt', { ...synced, updatedAt: null }],
    ['an object updatedAt', { ...synced, updatedAt: { seconds: 1, nanoseconds: 0 } }],
    ['a null deletedAt', { ...synced, deletedAt: null }],
    ['an object deletedAt', { ...synced, deletedAt: { seconds: 1, nanoseconds: 0 } }],
  ])('accepts %s', (_name, input) => {
    expect(lessonDocSchema.parse(input)).toEqual(input);
  });

  test.each([
    ['an extra field', { ...full, extra: 1 }, ''],
    ['an extra field in explanations', { ...full, explanations: { ...full.explanations, extra: {} } }, 'explanations'],
    ['an extra field in an item', { ...full, items: [{ ...lessonSeed.items[0], extra: 1 }, ...lessonSeed.items.slice(1)] }, 'items.0'],
    ['a missing updatedAt', { ...lessonSeed }, 'updatedAt'],
    ['an undefined deletedAt', { ...full, deletedAt: undefined }, 'deletedAt'],
    ['a non-string hash', { ...full, hash: 1 }, 'hash'],
    ['a bad explanation id', { ...full, explanations: { items: { 'a:b': 1 }, exercises: {} } }, 'explanations.items.a:b'],
    ['a bad exercise explanation id', { ...full, explanations: { items: {}, exercises: { 'e e': 1 } } }, 'explanations.exercises.e e'],
    ['an empty title', { ...full, title: '' }, 'title'],
    ['a lesson id that differs from number', { ...full, id: 'L02' }, 'id'],
  ])('rejects %s', (_name, input, path) => {
    expect(failedPaths(input)).toContain(path);
  });
});
