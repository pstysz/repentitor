import { describe, expect, test } from 'vitest';
import { NOW } from '../test-support.ts';
import { removedSchema } from './removed.ts';

const full = { schemaVersion: 1, updatedAt: NOW, items: { 'L01-c01': NOW }, exercises: { 'L01-e01': NOW } };

describe('removedSchema', () => {
  test.each([
    ['a removed document with marks', full],
    ['a removed document without marks', { schemaVersion: 1, updatedAt: NOW }],
    ['a removed document with empty maps', { schemaVersion: 1, updatedAt: NOW, items: {}, exercises: {} }],
    ['a removed document with only items', { schemaVersion: 1, updatedAt: NOW, items: { 'L01-c01': NOW } }],
    ['a null updatedAt', { ...full, updatedAt: null }],
  ])('accepts %s', (_name, input) => {
    expect(removedSchema.parse(input)).toEqual(input);
  });

  test.each([
    ['an extra field', { ...full, extra: 1 }],
    ['schemaVersion 2', { ...full, schemaVersion: 2 }],
    ['a missing updatedAt', { schemaVersion: 1, items: {} }],
    ['a negative mark', { ...full, items: { 'L01-c01': -1 } }],
    ['a fractional mark', { ...full, exercises: { 'L01-e01': 1.5 } }],
    ['a mark key with a colon', { ...full, items: { 'L01:L01-c01': NOW } }],
  ])('rejects %s', (_name, input) => {
    expect(removedSchema.safeParse(input).success).toBe(false);
  });
});
