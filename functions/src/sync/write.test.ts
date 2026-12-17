import type { SectionState } from '@repentitor/pipeline/run';
import { describe, expect, test } from 'vitest';
import { docGone, freeHeld, freeIds, keepExplanations, keepMarks, prepareState } from './write.ts';

type Sections = Record<string, SectionState>;

const lesson = (hash: string): SectionState => ({ hash });

const prepare = (own: Sections, others: readonly Sections[], docIds: readonly string[], hashes: Record<string, string> = {}): Sections =>
  prepareState(own, others, docIds, (id) => hashes[id]);

describe('prepareState', () => {
  test('a Doc id that another source holds gets the mark alone', () => {
    const next = prepare({}, [{ L01: lesson('a') }], ['L01', 'L02']);
    expect(next).toEqual({ L01: { inOtherSource: true } });
  });

  test('a not imported state of another source holds its id', () => {
    expect(prepare({}, [{ L01: { notImported: true } }], ['L01']).L01).toEqual({ inOtherSource: true });
  });

  test('an id that another source has only as missing copies its state', () => {
    const next = prepare({}, [{ L01: { hash: 'a', missing: true, short: true } }], ['L01']);
    expect(next.L01).toEqual({ hash: 'a', short: true });
  });

  test('a seeded empty state of another source copies as an empty state', () => {
    expect(prepare({}, [{ L01: { missing: true } }], ['L01'])).toEqual({ L01: {} });
  });

  test('the copy replaces the own old state of that id', () => {
    const own: Sections = { L01: { hash: 'old', missing: true } };
    expect(prepare(own, [{ L01: { hash: 'new', missing: true } }], ['L01']).L01).toEqual({ hash: 'new' });
  });

  test('a free id with an own mark loses the mark', () => {
    expect(prepare({ L01: { inOtherSource: true } }, [{}], ['L01'])).toEqual({});
  });

  test('a free id that only a mark of another source names is not held', () => {
    expect(prepare({ L01: { inOtherSource: true } }, [{ L01: { inOtherSource: true } }], ['L01'])).toEqual({});
  });

  test('an own mark of an id absent from the Doc goes', () => {
    expect(prepare({ L01: { inOtherSource: true }, L02: lesson('b') }, [{}], ['L02'])).toEqual({ L02: lesson('b') });
  });

  test('an own missing state goes once another source holds the id', () => {
    const own: Sections = { L01: { hash: 'a', missing: true }, L02: { hash: 'b', missing: true } };
    expect(prepare(own, [{ L01: lesson('a') }], ['L03'])).toEqual({ L02: { hash: 'b', missing: true } });
  });

  test('an own missing state stays while no other source holds the id', () => {
    const own: Sections = { L01: { hash: 'a', missing: true } };
    expect(prepare(own, [{ L01: { hash: 'a', missing: true } }], [])).toEqual(own);
  });

  test('an own lesson state stays and sections of the Doc without a state stay free', () => {
    const own: Sections = { L01: lesson('a'), L02: { hash: 'b', failures: { hash: 'c', count: 1 } } };
    expect(prepare(own, [{ L03: lesson('c') }], ['L01', 'L02', 'L04'])).toEqual(own);
  });

  test('an own lesson state wins over another holder of the same id', () => {
    expect(prepare({ L01: lesson('a') }, [{ L01: lesson('b') }], ['L01']).L01).toEqual(lesson('a'));
  });

  test('the own states are left unchanged', () => {
    const own: Sections = { L01: { inOtherSource: true } };
    prepare(own, [{}], ['L01']);
    expect(own).toEqual({ L01: { inOtherSource: true } });
  });

  test('two sources with one heading keep one holder across two runs each', () => {
    let a: Sections = {};
    let b: Sections = {};
    const ids = ['L01'];
    for (let round = 0; round < 2; round += 1) {
      a = prepare(a, [b], ids);
      if (a.L01 === undefined) a = { ...a, L01: lesson('a') };
      b = prepare(b, [a], ids);
      if (b.L01 === undefined) b = { ...b, L01: lesson('b') };
      expect(a.L01).toEqual(lesson('a'));
      expect(b.L01).toEqual({ inOtherSource: true });
    }
  });
});

describe('prepareState with the hash of the stored lesson', () => {
  const missing = (hash: string): SectionState => ({ hash, missing: true });

  test('a copied missing state takes the lesson hash and keeps its other fields', () => {
    expect(prepare({}, [{ L01: { hash: 'a', missing: true, short: true } }], ['L01'], { L01: 'lesson' }).L01).toEqual({
      hash: 'lesson',
      short: true,
    });
  });

  test('a copied state keeps its own hash when the lesson has none', () => {
    expect(prepare({}, [{ L01: missing('a') }], ['L01']).L01).toEqual(lesson('a'));
  });

  test('a copied state without a hash takes the lesson hash', () => {
    expect(prepare({}, [{ L01: { missing: true } }], ['L01'], { L01: 'lesson' }).L01).toEqual(lesson('lesson'));
  });

  test('the lesson hash wins over the hash of the first missing state of two sources', () => {
    expect(prepare({}, [{ L01: missing('stale') }, { L01: missing('newer') }], ['L01'], { L01: 'newer' }).L01).toEqual(lesson('newer'));
  });

  test('the own missing state that returns with no other source on the id takes the lesson hash', () => {
    expect(prepare({ L01: missing('stale') }, [{}], ['L01'], { L01: 'lesson' }).L01).toEqual(missing('lesson'));
  });

  test('a free not imported state ignores the lesson hash', () => {
    const copied = prepare({}, [{ L01: { notImported: true, missing: true } }], ['L01'], { L01: 'lesson' });
    expect(copied.L01).toEqual({ notImported: true });
    const own = prepare({ L01: { notImported: true, missing: true } }, [{}], ['L01'], { L01: 'lesson' });
    expect(own.L01).toEqual({ notImported: true, missing: true });
  });

  test('a held own state, an inOtherSource state and a new section ignore the lesson hash', () => {
    const hashes = { L01: 'lesson', L02: 'lesson', L03: 'lesson' };
    const next = prepare({ L01: lesson('a') }, [{ L02: lesson('b') }], ['L01', 'L02', 'L03'], hashes);
    expect(next).toEqual({ L01: lesson('a'), L02: { inOtherSource: true } });
  });

  test('freeIds names the ids of the copy branch and of the own missing branch', () => {
    const own: Sections = { L01: lesson('a'), L02: missing('b'), L03: { inOtherSource: true }, L04: missing('d'), L05: missing('e') };
    const others: Sections[] = [{ L01: missing('x'), L03: missing('y'), L06: missing('f'), L05: lesson('z') }];
    expect(freeIds(own, others, ['L01', 'L02', 'L03', 'L04', 'L05', 'L06', 'L07'])).toEqual(['L02', 'L03', 'L04', 'L06']);
  });
});

describe('freeHeld', () => {
  test('it marks every held state missing and keeps its hash', () => {
    const own: Sections = { L01: lesson('a'), L02: { notImported: true }, L03: { hash: 'c', regenerate: true } };
    expect(freeHeld(own)).toEqual({
      L01: { hash: 'a', missing: true },
      L02: { notImported: true, missing: true },
      L03: { hash: 'c', missing: true },
    });
  });

  test('it keeps an inOtherSource state and a missing state', () => {
    const own: Sections = { L01: { inOtherSource: true }, L02: { hash: 'b', missing: true } };
    expect(freeHeld(own)).toEqual(own);
  });

  test('it leaves the input unchanged', () => {
    const own: Sections = { L01: { hash: 'a', regenerate: true } };
    freeHeld(own);
    expect(own).toEqual({ L01: { hash: 'a', regenerate: true } });
  });

  test('another source that waits on the id copies the freed state with its hash', () => {
    expect(prepare({ L02: { inOtherSource: true } }, [freeHeld({ L02: lesson('a') })], ['L02'])).toEqual({ L02: lesson('a') });
  });
});

describe('docGone', () => {
  test.each([
    ['emptyBody', undefined],
    ['noSections', undefined],
    ['readError', 401],
    ['readError', 403],
    ['readError', 404],
  ] as const)('%s with status %s says the Doc is gone', (cause, status) => {
    expect(docGone(cause, status)).toBe(true);
  });

  test.each([
    ['readError', 500],
    ['readError', 503],
    ['readError', 429],
    ['readError', undefined],
    ['error', undefined],
    ['error', 404],
    ['duplicateHeadings', undefined],
  ] as const)('%s with status %s does not', (cause, status) => {
    expect(docGone(cause, status)).toBe(false);
  });
});

describe('keepMarks', () => {
  test('it keeps a current mark that the lease-time state lacked', () => {
    const next = keepMarks({ L01: { hash: 'a' } }, { L01: { hash: 'a' } }, { L01: { hash: 'a', regenerate: true } }, []);
    expect(next).toEqual({ L01: { hash: 'a', regenerate: true } });
  });

  test('it drops the mark of a written id', () => {
    const next = keepMarks({ L01: { hash: 'b' } }, { L01: { hash: 'a' } }, { L01: { hash: 'a', regenerate: true } }, ['L01']);
    expect(next).toEqual({ L01: { hash: 'b' } });
  });

  test.each([
    ['an id that the next state lacks', {}],
    ['an id that the next state no longer holds', { L01: { hash: 'a', missing: true as const } }],
    ['an id that another source holds', { L01: { inOtherSource: true as const } }],
  ])('it drops the mark of %s', (_name, next: Sections) => {
    expect(keepMarks(next, { L01: { hash: 'a' } }, { L01: { hash: 'a', regenerate: true } }, [])).toEqual(next);
  });

  test('it leaves a removal of the run, which leased the mark', () => {
    const marked: Sections = { L01: { hash: 'a', regenerate: true } };
    expect(keepMarks({ L01: { hash: 'a' } }, marked, marked, [])).toEqual({ L01: { hash: 'a' } });
  });

  test('it keeps a mark that the run holds', () => {
    const marked: Sections = { L01: { hash: 'a', regenerate: true } };
    expect(keepMarks(marked, marked, marked, [])).toEqual(marked);
  });

  test('it leaves the other states and does not change the input', () => {
    const next: Sections = { L01: { hash: 'a' }, L02: { hash: 'b' } };
    const result = keepMarks(next, next, { L01: { hash: 'a' }, L02: { hash: 'b', regenerate: true } }, []);
    expect(result).toEqual({ L01: { hash: 'a' }, L02: { hash: 'b', regenerate: true } });
    expect(next.L02).toEqual({ hash: 'b' });
  });
});

describe('keepExplanations', () => {
  const lessonOf = { items: [{ id: 'i1' }, { id: 'i2' }], exercises: [{ id: 'e1' }] };

  test('it keeps the entries whose id is in the new lesson and drops the rest', () => {
    const stored = { items: { i1: { text: 'a' }, i9: { text: 'b' } }, exercises: { e1: { text: 'c' }, e9: { text: 'd' } } };
    expect(keepExplanations(stored, lessonOf)).toEqual({ items: { i1: { text: 'a' } }, exercises: { e1: { text: 'c' } } });
  });

  test('it leaves out a map with no kept entry', () => {
    expect(keepExplanations({ items: { i9: 1 }, exercises: { e1: 2 } }, lessonOf)).toEqual({ exercises: { e1: 2 } });
  });

  test('it gives nothing when no entry is kept or none is stored', () => {
    expect(keepExplanations({ items: { i9: 1 } }, lessonOf)).toBeUndefined();
    expect(keepExplanations(undefined, lessonOf)).toBeUndefined();
  });
});
