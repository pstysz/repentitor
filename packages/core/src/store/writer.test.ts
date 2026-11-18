import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { fn, learner, learnerFields } from './writer.ts';

describe('learnerFields', () => {
  test('returns the learner fields in shape order', () => {
    const schema = z.strictObject({
      a: learner(z.string()),
      b: fn(z.string().exactOptional()),
      c: learner(z.number().exactOptional()),
    });
    expect(learnerFields(schema)).toEqual(['a', 'c']);
  });

  test('throws on a field without a writer tag', () => {
    const schema = z.strictObject({ a: learner(z.string()), b: z.string() });
    expect(() => learnerFields(schema)).toThrow('b: no writer tag');
  });
});

describe('writer tags', () => {
  test('keep an optional field optional', () => {
    const schema = z.strictObject({ a: learner(z.string().exactOptional()), b: fn(z.string().exactOptional()) });
    expect(schema.parse({})).toEqual({});
  });
});
