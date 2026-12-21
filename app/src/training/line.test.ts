import { expect, test } from 'vitest';
import { compactLine, lineWindow, tinyLine } from './line.ts';

test('lineWindow shows every station up to FULL_MAX', () => {
  expect(lineWindow(25, 12)).toEqual({ from: 0, to: 25, fadeStart: false, fadeEnd: false });
});

test('lineWindow centres the current station', () => {
  expect(lineWindow(34, 20)).toEqual({ from: 12, to: 29, fadeStart: true, fadeEnd: true });
});

test('lineWindow stops at the ends', () => {
  expect(lineWindow(34, 2)).toEqual({ from: 0, to: 17, fadeStart: false, fadeEnd: true });
  expect(lineWindow(34, 33)).toEqual({ from: 17, to: 34, fadeStart: true, fadeEnd: false });
});

test('compactLine is true above FULL_MAX', () => {
  expect(compactLine(25)).toBe(false);
  expect(compactLine(26)).toBe(true);
});

test('tinyLine is true above COMPACT_MAX', () => {
  expect(tinyLine(60)).toBe(false);
  expect(tinyLine(61)).toBe(true);
});
