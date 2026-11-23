import { describe, expect, test } from 'vitest';
import type { Collection, ImportDoc } from './map.ts';
import { addBalance, emptyBalance, mergeDoc } from './merge.ts';

const SERVER_TIME = 'server-time';
const STORED_TIME = 'stored-time';

const doc = (collection: Collection, data: Record<string, unknown>): ImportDoc => ({ collection, path: `learners/u1/${collection}/x`, data });

const entry = (lastReviewAt: number, reps: number) => ({ lastReviewAt, reps });

const day = (n: number) => ({ n, ok: n, typo: 0, wrong: 0, hint: 0, ms: 0, skip: 0, cat: {} });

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

const balanceOf = (imported: ImportDoc, stored: Record<string, unknown> | undefined) => {
  const balance = emptyBalance();
  addBalance(balance, imported, stored, mergeDoc(imported, stored));
  return balance;
};

const none = { added: 0, replaced: 0, keptDiffers: 0, same: 0, storedOnly: 0 };

describe('addBalance', () => {
  test('counts every imported entry, record and day as added when nothing is stored', () => {
    const balance = emptyBalance();
    for (const imported of [
      doc('progress', { items: { a: entry(1, 1) }, exercises: { e: entry(1, 1) } }),
      doc('reviewLog', { r: { x: { t: 1 } } }),
      doc('stats', { days: { '03': day(1), '04': day(2) } }),
      doc('lessons', { explanations: { items: { a: 'imported a' } } }),
    ]) {
      addBalance(balance, imported, undefined, mergeDoc(imported, undefined));
    }
    expect(balance).toEqual({
      lessons: { added: 1, kept: 0, keptDiffers: 0, explanationsAdded: 0 },
      progress: { ...none, added: 2 },
      reviewLog: { ...none, added: 1 },
      stats: { ...none, added: 2 },
    });
  });

  test('progress counts added, replaced, keptDiffers, same and storedOnly entries', () => {
    const imported = doc('progress', {
      items: { added: entry(1, 1), replaced: entry(20, 2), tie: entry(10, 9), older: entry(20, 2), same: entry(10, 1) },
      exercises: { same: entry(5, 1) },
    });
    const stored = {
      items: { replaced: entry(10, 1), tie: entry(10, 1), older: entry(30, 3), same: entry(10, 1), storedOnly: entry(1, 1) },
      exercises: { same: entry(5, 1) },
    };
    expect(balanceOf(imported, stored).progress).toEqual({ added: 1, replaced: 1, keptDiffers: 2, same: 2, storedOnly: 1 });
  });

  test('review log counts added, keptDiffers, same and storedOnly records', () => {
    const imported = doc('reviewLog', { r: { added: { t: 1 }, differs: { t: 2, o: 'wrong' }, same: { t: 3 } } });
    const stored = { r: { differs: { t: 2, o: 'correct' }, same: { t: 3 }, storedOnly: { t: 4 } } };
    expect(balanceOf(imported, stored).reviewLog).toEqual({ added: 1, replaced: 0, keptDiffers: 1, same: 1, storedOnly: 1 });
  });

  test('stats counts added, replaced, keptDiffers, same and storedOnly days', () => {
    const imported = doc('stats', { days: { '03': day(2), '04': day(4), '05': day(2), '06': day(1) } });
    const stored = { days: { '03': day(5), '04': day(1), '05': day(2), '20': day(3) } };
    expect(balanceOf(imported, stored).stats).toEqual({ added: 1, replaced: 1, keptDiffers: 1, same: 1, storedOnly: 1 });
  });

  test('lessons count an unchanged stored lesson as kept, apart from explanations and updatedAt, with its added explanations', () => {
    const imported = doc('lessons', {
      title: 'Lesson 1',
      items: [{ id: 'a', en: 'wake up' }],
      explanations: { items: { a: 'imported a', b: 'imported b' }, exercises: { e: 'imported e' } },
      updatedAt: SERVER_TIME,
    });
    const stored = { title: 'Lesson 1', items: [{ id: 'a', en: 'wake up' }], explanations: { items: { a: 'stored a' } }, updatedAt: STORED_TIME };
    expect(balanceOf(imported, stored).lessons).toEqual({ added: 0, kept: 1, keptDiffers: 0, explanationsAdded: 2 });
  });

  test('lessons do not count a stored lesson whose only difference is an explanation as keptDiffers', () => {
    const imported = doc('lessons', { title: 'Lesson 1', explanations: { items: { a: 'imported a' } }, updatedAt: SERVER_TIME });
    const stored = { title: 'Lesson 1', explanations: { items: { a: 'stored a' } }, updatedAt: STORED_TIME };
    expect(balanceOf(imported, stored).lessons).toEqual({ added: 0, kept: 1, keptDiffers: 0, explanationsAdded: 0 });
  });

  test.each([
    ['a changed title', { title: 'Lesson 1, fixed', items: [{ id: 'a', en: 'wake up' }] }],
    ['a changed item field', { title: 'Lesson 1', items: [{ id: 'a', en: 'get up' }] }],
  ])('lessons count a stored lesson with %s as keptDiffers', (_case, content) => {
    const imported = doc('lessons', { ...content, updatedAt: SERVER_TIME });
    const stored = { title: 'Lesson 1', items: [{ id: 'a', en: 'wake up' }], updatedAt: STORED_TIME };
    expect(balanceOf(imported, stored).lessons).toEqual({ added: 0, kept: 0, keptDiffers: 1, explanationsAdded: 0 });
    expect(mergeDoc(imported, stored).data).toBe(stored);
  });

  test('the balance holds only counts', () => {
    const imported = doc('progress', { items: { secretKey: entry(1, 1) } });
    expect(JSON.stringify(balanceOf(imported, { items: { otherKey: entry(2, 2) } }))).not.toMatch(/secretKey|otherKey/);
  });
});
