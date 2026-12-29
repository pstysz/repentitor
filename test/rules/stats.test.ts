import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { arrayUnion, collection, deleteDoc, doc, FieldPath, getDoc, getDocs, increment, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { describe, it } from 'vitest';
import { learnerPath, statsMonthPath, statsSummaryPath } from '../../packages/core/src/store/paths.ts';
import { NOW } from '../../packages/core/src/test-support.ts';
import { OWNER, rulesEnv } from './env.ts';

const { owner, other, anonymous, seed } = rulesEnv();

const month = statsMonthPath(OWNER, '2026-11');
const summary = statsSummaryPath(OWNER);
const list = `${learnerPath(OWNER)}/stats`;
const summaryData = { schemaVersion: 1, at: NOW, streak: 1, lastDay: '2026-11-16', due: 2, hard: 0 };
const seeded = () => seed(month, { schemaVersion: 1, activeDays: ['2026-11-15'], days: { '15': { n: 3, ok: 2 } } });
const october = statsMonthPath(OWNER, '2026-10');
const december = statsMonthPath(OWNER, '2026-12');
const daysOf = (monthKey: string, count: number) =>
  Array.from({ length: count }, (_unused, index) => `${monthKey}-${String((index % 31) + 1).padStart(2, '0')}`);

describe('stats rules', () => {
  it('lets the owner read a month and the summary', async () => {
    await seeded();
    await seed(summary, summaryData);
    await assertSucceeds(getDoc(doc(owner(), month)));
    await assertSucceeds(getDoc(doc(owner(), summary)));
  });

  it('lets the owner list the collection', async () => {
    await seeded();
    await seed(summary, summaryData);
    await assertSucceeds(getDocs(collection(owner(), list)));
  });

  it('lets the owner create a month with increment and arrayUnion', async () => {
    await assertSucceeds(
      setDoc(doc(owner(), month), { schemaVersion: 1, activeDays: arrayUnion('2026-11-16'), days: { '16': { n: increment(1) } } }, { merge: true }),
    );
  });

  it('lets the owner merge onto an existing month', async () => {
    await seeded();
    await assertSucceeds(
      setDoc(doc(owner(), month), { schemaVersion: 1, activeDays: arrayUnion('2026-11-16'), days: { '16': { n: increment(1) } } }, { merge: true }),
    );
  });

  it('lets the owner increment a day counter by field path', async () => {
    await seeded();
    await assertSucceeds(updateDoc(doc(owner(), month), new FieldPath('days', '15', 'n'), increment(1), 'activeDays', arrayUnion('2026-11-16')));
  });

  it('lets the owner create a month without activeDays', async () => {
    await assertSucceeds(setDoc(doc(owner(), month), { schemaVersion: 1, days: { '16': { skip: increment(1) } } }, { merge: true }));
  });

  it('lets the owner create a month with 31 active days', async () => {
    await assertSucceeds(setDoc(doc(owner(), october), { schemaVersion: 1, activeDays: daysOf('2026-10', 31) }));
  });

  it('lets the owner add the 31st active day with arrayUnion and an increment', async () => {
    await seed(october, { schemaVersion: 1, activeDays: daysOf('2026-10', 30), days: { '01': { n: 1 } } });
    await assertSucceeds(updateDoc(doc(owner(), october), new FieldPath('days', '31', 'n'), increment(1), 'activeDays', arrayUnion('2026-10-31')));
  });

  it('lets the owner bring two months to 31 active days and set the summary in one batch', async () => {
    await seed(october, { schemaVersion: 1, activeDays: daysOf('2026-10', 30) });
    await seed(december, { schemaVersion: 1, activeDays: daysOf('2026-12', 30) });
    await seed(summary, summaryData);
    const db = owner();
    const batch = writeBatch(db);
    batch.update(doc(db, october), new FieldPath('days', '31', 'n'), increment(1), 'activeDays', arrayUnion('2026-10-31'));
    batch.update(doc(db, december), new FieldPath('days', '31', 'n'), increment(1), 'activeDays', arrayUnion('2026-12-31'));
    batch.set(doc(db, summary), { ...summaryData, streak: 2 });
    await assertSucceeds(batch.commit());
  });

  it.each(['notes', '2026-13', '2026-11x'])('rejects a create with the id %s', async (id) => {
    await assertFails(setDoc(doc(owner(), `${list}/${id}`), { schemaVersion: 1 }));
  });

  it('rejects a create with an active day of another month', async () => {
    await assertFails(setDoc(doc(owner(), month), { schemaVersion: 1, activeDays: ['2026-12-01'] }));
  });

  it('rejects an arrayUnion of an active day of another month', async () => {
    await seeded();
    await assertFails(updateDoc(doc(owner(), month), 'activeDays', arrayUnion('2026-12-01')));
  });

  it('rejects a create with 32 active days', async () => {
    await assertFails(setDoc(doc(owner(), october), { schemaVersion: 1, activeDays: daysOf('2026-10', 32) }));
  });

  it.each([
    ['holds a number', [5]],
    ['is a string', 'text'],
  ])('rejects activeDays that %s', async (_shape, activeDays) => {
    await assertFails(setDoc(doc(owner(), month), { schemaVersion: 1, activeDays }));
  });

  it.each(['2026-11-1', '2026-11-32'])('rejects the active day %s', async (day) => {
    await assertFails(setDoc(doc(owner(), month), { schemaVersion: 1, activeDays: [day] }));
  });

  it.each([
    ['a string', 'text'],
    ['a list', [1, 2]],
  ])('rejects days that is %s', async (_shape, days) => {
    await assertFails(setDoc(doc(owner(), month), { schemaVersion: 1, days }));
  });

  it('lets the owner write the summary', async () => {
    await assertSucceeds(setDoc(doc(owner(), summary), summaryData));
    await assertSucceeds(setDoc(doc(owner(), summary), { ...summaryData, streak: 2 }));
  });

  it('lets the owner write the summary with a forecast', async () => {
    await assertSucceeds(setDoc(doc(owner(), summary), { ...summaryData, forecast: [1, 0, 2, 0, 0, 3, 0] }));
  });

  it('rejects a summary create without all summary fields', async () => {
    await assertFails(setDoc(doc(owner(), summary), { schemaVersion: 1 }));
  });

  it('rejects another account', async () => {
    await seeded();
    await assertFails(getDoc(doc(other(), month)));
    await assertFails(getDocs(collection(other(), list)));
    await assertFails(updateDoc(doc(other(), month), new FieldPath('days', '15', 'n'), increment(1)));
    await assertFails(setDoc(doc(other(), summary), summaryData));
  });

  it('rejects an unauthenticated client', async () => {
    await seeded();
    await assertFails(getDoc(doc(anonymous(), month)));
    await assertFails(updateDoc(doc(anonymous(), month), new FieldPath('days', '15', 'n'), increment(1)));
    await assertFails(setDoc(doc(anonymous(), summary), summaryData));
  });

  it('rejects an unknown field on create', async () => {
    await assertFails(setDoc(doc(owner(), month), { schemaVersion: 1, extra: true }));
    await assertFails(setDoc(doc(owner(), summary), { ...summaryData, extra: true }));
  });

  it('rejects an unknown field on update', async () => {
    await seeded();
    await seed(summary, summaryData);
    await assertFails(updateDoc(doc(owner(), month), 'extra', true));
    await assertFails(updateDoc(doc(owner(), summary), 'extra', true));
  });

  it('rejects a summary with days and a month with streak', async () => {
    await assertFails(setDoc(doc(owner(), summary), { ...summaryData, days: {} }));
    await assertFails(setDoc(doc(owner(), month), { schemaVersion: 1, streak: 1 }));
  });

  it('rejects an update that adds days to the summary', async () => {
    await seed(summary, summaryData);
    await assertFails(updateDoc(doc(owner(), summary), new FieldPath('days', '16', 'n'), increment(1)));
  });

  it('rejects a create without schemaVersion', async () => {
    await assertFails(setDoc(doc(owner(), month), { activeDays: [] }));
  });

  it('rejects schemaVersion 0 and 2', async () => {
    await assertFails(setDoc(doc(owner(), month), { schemaVersion: 0 }));
    await assertFails(setDoc(doc(owner(), month), { schemaVersion: 2 }));
    await assertFails(setDoc(doc(owner(), summary), { ...summaryData, schemaVersion: 2 }));
  });

  it('rejects a raise of schemaVersion to 2', async () => {
    await seeded();
    await seed(summary, summaryData);
    await assertFails(updateDoc(doc(owner(), month), 'schemaVersion', 2));
    await assertFails(updateDoc(doc(owner(), summary), 'schemaVersion', 2));
  });

  it('rejects a schemaVersion drop', async () => {
    await seed(month, { schemaVersion: 2 });
    await seed(summary, { ...summaryData, schemaVersion: 2 });
    await assertFails(updateDoc(doc(owner(), month), 'schemaVersion', 1));
    await assertFails(setDoc(doc(owner(), summary), summaryData));
  });

  it('rejects a delete', async () => {
    await seeded();
    await seed(summary, summaryData);
    await assertFails(deleteDoc(doc(owner(), month)));
    await assertFails(deleteDoc(doc(owner(), summary)));
  });
});
