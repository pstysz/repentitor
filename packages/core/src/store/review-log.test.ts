import { describe, expect, test } from 'vitest';
import { NOW } from '../test-support.ts';
import { reviewLogDaySchema } from './review-log.ts';

const record = { k: 'L01:L01-c01', t: NOW, g: 3, o: 'correct', ms: 2100, fix: null };

const day = { schemaVersion: 1, r: { 'rv-1': record, 'rv-2': { ...record, g: 1, o: 'wrong', ms: null, fix: 'rv-1' } } };

describe('reviewLogDaySchema', () => {
  test.each([
    ['a day with records', day],
    ['a day without records', { schemaVersion: 1, r: {} }],
  ])('accepts %s', (_name, input) => {
    expect(reviewLogDaySchema.parse(input)).toEqual(input);
  });

  test.each([
    ['an extra field', { ...day, extra: 1 }],
    ['an extra field in a record', { ...day, r: { 'rv-1': { ...record, extra: 1 } } }],
    ['schemaVersion 2', { ...day, schemaVersion: 2 }],
    ['an empty review id', { ...day, r: { '': record } }],
    ['rating 0', { ...day, r: { 'rv-1': { ...record, g: 0 } } }],
  ])('rejects %s', (_name, input) => {
    expect(reviewLogDaySchema.safeParse(input).success).toBe(false);
  });
});
