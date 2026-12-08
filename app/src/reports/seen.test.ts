import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { newAnswers, readSeen, useSeen, writeSeen } from './seen.ts';

const NOW = Date.parse('2026-12-08T10:30:00+01:00');
const throwing = {
  getItem: () => {
    throw new Error('denied');
  },
  setItem: () => {
    throw new Error('denied');
  },
} as unknown as Storage;

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => vi.useRealTimers());

test('a written seen state reads back under the key of the account', () => {
  writeSeen(localStorage, 'u1', { count: 2, at: NOW });
  expect(readSeen(localStorage, 'u1')).toEqual({ count: 2, at: NOW });
  expect(localStorage.getItem('repentitor.reportsSeen.u1')).toBe(JSON.stringify({ count: 2, at: NOW }));
});

test('two accounts keep their own seen state', () => {
  writeSeen(localStorage, 'u1', { count: 2, at: 10 });
  writeSeen(localStorage, 'u2', { count: 5, at: 20 });
  expect(readSeen(localStorage, 'u1')).toEqual({ count: 2, at: 10 });
  expect(readSeen(localStorage, 'u2')).toEqual({ count: 5, at: 20 });
});

test('a missing state reads as null', () => {
  expect(readSeen(localStorage, 'u1')).toBeNull();
});

test.each([['not json'], ['null'], ['[]'], ['{"count":"2","at":1}'], ['{"count":-1,"at":1}'], ['{"count":1.5,"at":1}'], ['{"count":1}']])(
  'the bad value %s reads as null',
  (value) => {
    localStorage.setItem('repentitor.reportsSeen.u1', value);
    expect(readSeen(localStorage, 'u1')).toBeNull();
  },
);

test.each([
  ['no seen state', 4, null, 0],
  ['a seen count below the answers', 4, { count: 1, at: 0 }, 3],
  ['an equal seen count', 4, { count: 4, at: 0 }, 0],
  ['a seen count above the answers', 2, { count: 5, at: 0 }, 0],
])('newAnswers with %s', (_name, answered, seen, expected) => {
  expect(newAnswers(answered, seen)).toBe(expected);
});

test('a throwing storage reads as null and writes without throwing', () => {
  expect(readSeen(throwing, 'u1')).toBeNull();
  expect(() => writeSeen(throwing, 'u1', { count: 1, at: 1 })).not.toThrow();
});

test('the seed stores the current count and time when the state is absent', () => {
  const { result } = renderHook(() => useSeen('u1', 3));
  expect(readSeen(localStorage, 'u1')).toEqual({ count: 3, at: NOW });
  expect(result.current).toEqual({ count: 3, at: NOW });
});

test('the seed keeps an existing state', () => {
  writeSeen(localStorage, 'u1', { count: 1, at: 5 });
  const { result } = renderHook(() => useSeen('u1', 3));
  expect(readSeen(localStorage, 'u1')).toEqual({ count: 1, at: 5 });
  expect(result.current).toEqual({ count: 1, at: 5 });
});

test('a subscriber sees a storage event for the key of an account', () => {
  const { result } = renderHook(() => useSeen('u1', 3));
  expect(result.current).toEqual({ count: 3, at: NOW });
  localStorage.setItem('repentitor.reportsSeen.u1', JSON.stringify({ count: 7, at: 9 }));
  act(() => {
    window.dispatchEvent(new StorageEvent('storage', { key: 'repentitor.reportsSeen.u1' }));
  });
  expect(result.current).toEqual({ count: 7, at: 9 });
});

test('a subscriber sees a write', () => {
  writeSeen(localStorage, 'u1', { count: 1, at: 5 });
  const { result } = renderHook(() => useSeen('u1', 3));
  act(() => writeSeen(localStorage, 'u1', { count: 3, at: 9 }));
  expect(result.current).toEqual({ count: 3, at: 9 });
});
