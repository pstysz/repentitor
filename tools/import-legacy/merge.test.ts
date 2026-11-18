import { describe, expect, test } from 'vitest';
import type { Collection, ImportDoc } from './map.ts';
import { mergeDoc } from './merge.ts';

const SERVER_TIME = 'server-time';
const STORED_TIME = 'stored-time';

const doc = (collection: Collection, data: Record<string, unknown>): ImportDoc => ({ collection, path: `learners/u1/${collection}/x`, data });

const entry = (lastReviewAt: number, reps: number) => ({ lastReviewAt, reps });

const day = (n: number) => ({ n, ok: n, typo: 0, wrong: 0, hint: 0, ms: 0, cat: {} });

describe('mergeDoc', () => {
  test.each<Collection>(['lessons', 'progress', 'reviewLog', 'stats'])('writes the imported %s document when none is stored', (collection) => {
    const imported = doc(collection, { schemaVersion: 1, a: 1 });
    expect(mergeDoc(imported, undefined)).toBe(imported);
  });

  test('progress keeps a stored entry with a later answer and the stored-only entries', () => {
    const imported = doc('progress', { schemaVersion: 1, updatedAt: SERVER_TIME, items: { a: entry(10, 1), b: entry(10, 1) } });
    const stored = { schemaVersion: 1, updatedAt: STORED_TIME, items: { a: entry(20, 2) }, exercises: { e: entry(5, 1) } };
    expect(mergeDoc(imported, stored).data).toEqual({
      schemaVersion: 1,
      updatedAt: SERVER_TIME,
      items: { a: entry(20, 2), b: entry(10, 1) },
      exercises: { e: entry(5, 1) },
    });
  });

  test('progress takes an imported entry with a later answer than the stored one', () => {
    const imported = doc('progress', { schemaVersion: 1, updatedAt: SERVER_TIME, exercises: { e: entry(30, 3) } });
    const stored = { schemaVersion: 1, updatedAt: STORED_TIME, exercises: { e: entry(20, 2) } };
    expect(mergeDoc(imported, stored).data).toEqual({ schemaVersion: 1, updatedAt: SERVER_TIME, exercises: { e: entry(30, 3) } });
  });

  test('progress keeps the stored entry on a tie', () => {
    const imported = doc('progress', { schemaVersion: 1, updatedAt: SERVER_TIME, items: { a: entry(20, 1) } });
    const stored = { schemaVersion: 1, updatedAt: STORED_TIME, items: { a: entry(20, 2) } };
    expect(mergeDoc(imported, stored).data).toMatchObject({ items: { a: entry(20, 2) } });
  });

  test('review log keeps the union of the records and the stored record of the same id', () => {
    const imported = doc('reviewLog', { schemaVersion: 1, r: { x: { t: 1, o: 'wrong' }, y: { t: 2, o: 'correct' } } });
    const stored = { schemaVersion: 1, r: { x: { t: 1, o: 'correct' }, z: { t: 3, o: 'typo' } } };
    expect(mergeDoc(imported, stored).data).toEqual({
      schemaVersion: 1,
      r: { x: { t: 1, o: 'correct' }, y: { t: 2, o: 'correct' }, z: { t: 3, o: 'typo' } },
    });
  });

  test('stats keeps a stored day with more answers and the stored-only days', () => {
    const imported = doc('stats', { schemaVersion: 1, activeDays: ['2026-11-03'], days: { '03': day(2), '04': day(1) } });
    const stored = { schemaVersion: 1, activeDays: ['2026-11-20', '2026-11-03'], days: { '03': day(5), '20': day(3) } };
    expect(mergeDoc(imported, stored).data).toEqual({
      schemaVersion: 1,
      activeDays: ['2026-11-03', '2026-11-20'],
      days: { '03': day(5), '04': day(1), '20': day(3) },
    });
  });

  test('stats takes an imported day with more answers than the stored one', () => {
    const imported = doc('stats', { schemaVersion: 1, activeDays: ['2026-10-20'], days: { '20': { ...day(4), approx: true } } });
    const stored = { schemaVersion: 1, days: { '20': { n: 1, ok: 1 } } };
    expect(mergeDoc(imported, stored).data).toEqual({ schemaVersion: 1, activeDays: ['2026-10-20'], days: { '20': { ...day(4), approx: true } } });
  });

  test('stats keeps a stored day on a tie and fills its missing counters', () => {
    const imported = doc('stats', { schemaVersion: 1, days: { '20': { ...day(2), approx: true } } });
    const stored = { schemaVersion: 1, days: { '20': { n: 2, ok: 1 } } };
    expect(mergeDoc(imported, stored).data).toEqual({ schemaVersion: 1, days: { '20': { ...day(2), ok: 1 } } });
  });

  test('a stored lesson stays and gets only its missing explanations', () => {
    const imported = doc('lessons', {
      title: 'Imported title',
      explanations: { items: { a: 'imported a', b: 'imported b' }, exercises: { e: 'imported e' } },
      updatedAt: SERVER_TIME,
    });
    const stored = { title: 'Stored title', explanations: { items: { a: 'stored a' } }, updatedAt: STORED_TIME };
    expect(mergeDoc(imported, stored).data).toEqual({
      title: 'Stored title',
      explanations: { items: { a: 'stored a', b: 'imported b' }, exercises: { e: 'imported e' } },
      updatedAt: SERVER_TIME,
    });
  });

  test('a stored lesson with every explanation stays as it is', () => {
    const imported = doc('lessons', { title: 'Imported title', explanations: { items: { a: 'imported a' } }, updatedAt: SERVER_TIME });
    const stored = { title: 'Stored title', explanations: { items: { a: 'stored a' } }, updatedAt: STORED_TIME };
    expect(mergeDoc(imported, stored).data).toBe(stored);
  });

  test('a stored lesson stays as it is when the import has no explanations', () => {
    const stored = { title: 'Stored title', updatedAt: STORED_TIME };
    expect(mergeDoc(doc('lessons', { title: 'Imported title', updatedAt: SERVER_TIME }), stored).data).toBe(stored);
  });
});
