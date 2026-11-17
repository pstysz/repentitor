import { describe, expect, test } from 'vitest';
import { exerciseKey, itemKey, ownKey, parseKey, placeOf } from './key.ts';

describe('entry keys', () => {
  test.each([
    [itemKey('L01', 'L01-c01'), 'L01:L01-c01', { kind: 'item', lessonId: 'L01', id: 'L01-c01' }],
    [exerciseKey('L01', 'L01-e01'), 'L01:ex:L01-e01', { kind: 'exercise', lessonId: 'L01', id: 'L01-e01' }],
    [ownKey('w_1'), 'own:w_1', { kind: 'own', id: 'w_1' }],
    [itemKey('H100', 'ex'), 'H100:ex', { kind: 'item', lessonId: 'H100', id: 'ex' }],
  ])('builds %s and parses it back', (built, key, parsed) => {
    expect(built).toBe(key);
    expect(parseKey(key)).toEqual(parsed);
  });

  test('accepts an id of 32 characters', () => {
    expect(parseKey(`own:${'a'.repeat(32)}`)).toEqual({ kind: 'own', id: 'a'.repeat(32) });
  });

  test.each(['L01:a:b', 'L01:', 'own:', `L01:${'a'.repeat(33)}`, 'X01:a', 'L01:xx:a', 'l01:a', 'L1:a', 'own', ''])('rejects %j', (key) => {
    expect(() => parseKey(key)).toThrow(`${key}: not an entry key`);
  });

  test.each([
    ['itemKey with a lowercase lesson id', () => itemKey('l01', 'a'), 'l01: not a lesson id'],
    ['itemKey with an id that has a colon', () => itemKey('L01', 'a:b'), 'a:b: not an entry id'],
    ['exerciseKey with lesson id own', () => exerciseKey('own', 'a'), 'own: not a lesson id'],
    ['exerciseKey with an empty id', () => exerciseKey('L01', ''), ': not an entry id'],
    ['ownKey with a 33-character id', () => ownKey('a'.repeat(33)), `${'a'.repeat(33)}: not an entry id`],
  ])('rejects %s', (_name, build, message) => {
    expect(build).toThrow(message);
  });
});

describe('placeOf', () => {
  test.each([
    ['L01:L01-c01', { collection: 'progress', doc: 'L01', map: 'items', id: 'L01-c01' }],
    ['H01:ex:H01-e02', { collection: 'progress', doc: 'H01', map: 'exercises', id: 'H01-e02' }],
    ['own:w1', { collection: 'words', map: 'items', id: 'w1' }],
  ])('places %s', (key, place) => {
    expect(placeOf(key)).toEqual(place);
  });

  test('rejects an invalid key', () => {
    expect(() => placeOf('L01:xx:a')).toThrow('L01:xx:a: not an entry key');
  });
});
