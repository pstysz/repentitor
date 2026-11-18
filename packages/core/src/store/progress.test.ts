import { describe, expect, test } from 'vitest';
import { NOW, reviewState } from '../test-support.ts';
import { progressSchema } from './progress.ts';

const state = reviewState(3);

const full = { schemaVersion: 1, updatedAt: NOW, items: { 'L01-c01': state }, exercises: { 'L01-e01': state } };

describe('progressSchema', () => {
  test.each([
    ['a progress document with entries', full],
    ['a progress document without entries', { schemaVersion: 1, updatedAt: NOW, items: {}, exercises: {} }],
    ['a progress document with only items', { schemaVersion: 1, updatedAt: NOW, items: { 'L01-c01': state } }],
    ['a progress document with only exercises', { schemaVersion: 1, updatedAt: NOW, exercises: { 'L01-e01': state } }],
    ['a null updatedAt', { ...full, updatedAt: null }],
    ['an object updatedAt', { ...full, updatedAt: { seconds: 1, nanoseconds: 0 } }],
  ])('accepts %s', (_name, input) => {
    expect(progressSchema.parse(input)).toEqual(input);
  });

  test.each([
    ['an extra field', { ...full, extra: 1 }],
    ['an extra field in an entry state', { ...full, items: { 'L01-c01': { ...state, extra: 1 } } }],
    ['schemaVersion 2', { ...full, schemaVersion: 2 }],
    ['a missing updatedAt', { schemaVersion: 1, items: {} }],
    ['an item key with a colon', { ...full, items: { 'L01:L01-c01': state } }],
    ['an exercise key of 33 characters', { ...full, exercises: { ['e'.repeat(33)]: state } }],
  ])('rejects %s', (_name, input) => {
    expect(progressSchema.safeParse(input).success).toBe(false);
  });
});
