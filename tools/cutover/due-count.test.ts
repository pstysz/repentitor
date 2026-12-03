import { describe, expect, it, test, vi } from 'vitest';
import { dueCount, main } from './due-count.ts';

const AT = Date.parse('2026-11-20T10:00:00+01:00');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function legacyExport(parts: {
  items?: { id: string; en?: string }[];
  words?: { id: string; en?: string }[];
  srs?: Record<string, { box: number; seen?: number; due: number }>;
}) {
  return { lessons: [{ id: 'L01', items: parts.items ?? [] }], words: parts.words ?? [], srs: parts.srs ?? {} };
}

const combined = legacyExport({
  items: [
    { id: 'a', en: 'one' },
    { id: 'b', en: 'two' },
    { id: 'c', en: 'three' },
  ],
  words: [{ id: 'w1', en: 'umbrella' }],
  srs: {
    'L01:a': { box: 2, seen: 3, due: AT - HOUR },
    'L01:b': { box: 0, seen: 0, due: AT + DAY },
    'own:w1': { box: 1, seen: 1, due: AT - HOUR },
  },
});

describe('dueCount', () => {
  it('counts an item with a record due before the time in legacy due', () => {
    const data = legacyExport({ items: [{ id: 'a', en: 'one' }], srs: { 'L01:a': { box: 1, seen: 1, due: AT - HOUR } } });
    expect(dueCount(data, AT)).toEqual({ legacyDue: 1, dueOwnWords: 0, newAhead: 0, expected: 1 });
  });

  it('counts a new item due later in new ahead and not in legacy due', () => {
    const data = legacyExport({ items: [{ id: 'a', en: 'one' }], srs: { 'L01:a': { box: 0, seen: 0, due: AT + DAY } } });
    expect(dueCount(data, AT)).toEqual({ legacyDue: 0, dueOwnWords: 0, newAhead: 1, expected: 1 });
  });

  it('counts an item with no record in legacy due', () => {
    const data = legacyExport({ items: [{ id: 'a', en: 'one' }] });
    expect(dueCount(data, AT)).toEqual({ legacyDue: 1, dueOwnWords: 0, newAhead: 0, expected: 1 });
  });

  it('counts a due own word in legacy due and in due own words', () => {
    const data = legacyExport({ words: [{ id: 'w1', en: 'umbrella' }], srs: { 'own:w1': { box: 1, seen: 1, due: AT - HOUR } } });
    expect(dueCount(data, AT)).toEqual({ legacyDue: 1, dueOwnWords: 1, newAhead: 0, expected: 0 });
  });

  it('counts a correction item with no en and a due record in legacy due', () => {
    const data = legacyExport({ items: [{ id: 'c' }], srs: { 'L01:c': { box: 1, seen: 1, due: AT - HOUR } } });
    expect(dueCount(data, AT)).toEqual({ legacyDue: 1, dueOwnWords: 0, newAhead: 0, expected: 1 });
  });

  it('counts an item due exactly at the time in legacy due and not in new ahead', () => {
    const data = legacyExport({ items: [{ id: 'a', en: 'one' }], srs: { 'L01:a': { box: 0, seen: 0, due: AT } } });
    expect(dueCount(data, AT)).toEqual({ legacyDue: 1, dueOwnWords: 0, newAhead: 0, expected: 1 });
  });

  it('counts an answered item due later in neither', () => {
    const data = legacyExport({ items: [{ id: 'a', en: 'one' }], srs: { 'L01:a': { box: 0, seen: 2, due: AT + DAY } } });
    expect(dueCount(data, AT)).toEqual({ legacyDue: 0, dueOwnWords: 0, newAhead: 0, expected: 0 });
  });

  it('counts a record with box 0 and no seen field due later in new ahead', () => {
    const data = legacyExport({ items: [{ id: 'a', en: 'one' }], srs: { 'L01:a': { box: 0, due: AT + DAY } } });
    expect(dueCount(data, AT)).toEqual({ legacyDue: 0, dueOwnWords: 0, newAhead: 1, expected: 1 });
  });

  it('counts an exercise record and an orphan record nowhere', () => {
    const data = legacyExport({
      items: [{ id: 'a', en: 'one' }],
      srs: {
        'L01:a': { box: 1, seen: 1, due: AT + DAY },
        'L01:ex:e1': { box: 0, seen: 0, due: AT + DAY },
        'L01:gone': { box: 0, seen: 0, due: AT + DAY },
      },
    });
    expect(dueCount(data, AT)).toEqual({ legacyDue: 0, dueOwnWords: 0, newAhead: 0, expected: 0 });
  });

  it('counts an own word without en and no record nowhere', () => {
    const data = legacyExport({ words: [{ id: 'w1' }] });
    expect(dueCount(data, AT)).toEqual({ legacyDue: 0, dueOwnWords: 0, newAhead: 0, expected: 0 });
  });

  it('counts a null record in legacy due', () => {
    const data = { ...legacyExport({ items: [{ id: 'a', en: 'one' }] }), srs: { 'L01:a': null } };
    expect(dueCount(data, AT)).toEqual({ legacyDue: 1, dueOwnWords: 0, newAhead: 0, expected: 1 });
  });

  it('counts a lesson with no items list as empty', () => {
    const data = { lessons: [{ id: 'L01' }], words: [], srs: {} };
    expect(dueCount(data, AT)).toEqual({ legacyDue: 0, dueOwnWords: 0, newAhead: 0, expected: 0 });
  });

  it('adds the cases of one combined export', () => {
    expect(dueCount(combined, AT)).toEqual({ legacyDue: 3, dueOwnWords: 1, newAhead: 1, expected: 3 });
  });
});

const USAGE = 'usage: node tools/cutover/due-count.ts --file <export.json> --at <RFC 3339 time>';

function deps(content: string | Error) {
  return {
    read: vi.fn((): string => {
      if (content instanceof Error) throw content;
      return content;
    }),
    log: vi.fn(),
  };
}

describe('main', () => {
  test.each([
    ['no flags', []],
    ['only --file', ['--file', 'x.json']],
    ['only --at', ['--at', '2026-11-20T10:00:00+01:00']],
    ['an empty --file', ['--file', '', '--at', '2026-11-20T10:00:00+01:00']],
    ['a positional', ['--file', 'x.json', '--at', '2026-11-20T10:00:00+01:00', 'extra']],
    ['an unknown flag', ['--file', 'x.json', '--at', '2026-11-20T10:00:00+01:00', '--nope']],
    ['an --at with no offset', ['--file', 'x.json', '--at', '2026-11-20T10:00:00']],
    ['an --at with month 13', ['--file', 'x.json', '--at', '2026-13-20T10:00:00Z']],
    ['an --at that is no time', ['--file', 'x.json', '--at', 'yesterday']],
    ['an --at on a day that does not exist', ['--file', 'x.json', '--at', '2026-02-30T10:00:00Z']],
    ['an --at with hour 24', ['--file', 'x.json', '--at', '2026-11-20T24:00:00Z']],
  ])('returns 2 with the usage for %s', (_name, argv) => {
    const d = deps('{}');
    expect(main(argv, d)).toBe(2);
    expect(d.log).toHaveBeenCalledWith(USAGE);
    expect(d.read).not.toHaveBeenCalled();
  });

  it('returns 1 when the file cannot be read', () => {
    const d = deps(new Error('ENOENT'));
    expect(main(['--file', 'x.json', '--at', '2026-11-20T10:00:00Z'], d)).toBe(1);
    expect(d.log).toHaveBeenCalledWith('cannot read the export file');
  });

  it('returns 1 when the file is not valid JSON', () => {
    const d = deps('{');
    expect(main(['--file', 'x.json', '--at', '2026-11-20T10:00:00Z'], d)).toBe(1);
    expect(d.log).toHaveBeenCalledWith('the export file is not valid JSON');
  });

  it('returns 1 when the export misses a words array and an srs object', () => {
    const d = deps('{"lessons": []}');
    expect(main(['--file', 'x.json', '--at', '2026-11-20T10:00:00Z'], d)).toBe(1);
    expect(d.log).toHaveBeenCalledWith('not a legacy export');
  });

  test.each([
    ['a null lesson', '{"lessons":[null],"words":[],"srs":{}}'],
    ['a lesson with a null item', '{"lessons":[{"id":"L01","items":[null]}],"words":[],"srs":{}}'],
    ['a lesson with items that are no array', '{"lessons":[{"id":"L01","items":{}}],"words":[],"srs":{}}'],
    ['a null word', '{"lessons":[],"words":[null],"srs":{}}'],
  ])('returns 1 when the export has %s', (_name, content) => {
    const d = deps(content);
    expect(main(['--file', 'x.json', '--at', '2026-11-20T10:00:00Z'], d)).toBe(1);
    expect(d.log).toHaveBeenCalledWith('not a legacy export');
  });

  test.each([
    ['an offset', '2026-11-20T10:00:00+01:00'],
    ['fractional seconds', '2026-11-20T10:00:00.123Z'],
    ['a leap day', '2028-02-29T10:00:00Z'],
  ])('accepts an --at with %s', (_name, at) => {
    const d = deps('{"lessons":[],"words":[],"srs":{}}');
    expect(main(['--file', 'x.json', '--at', at], d)).toBe(0);
  });

  it('prints the four numbers of the combined export', () => {
    const d = deps(JSON.stringify(combined));
    expect(main(['--file', 'x.json', '--at', '2026-11-20T10:00:00+01:00'], d)).toBe(0);
    expect(d.log.mock.calls).toEqual([['legacy due: 3'], ['due own words: 1'], ['new ahead: 1'], ['expected: 3']]);
  });
});
