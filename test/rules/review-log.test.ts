import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, deleteField, doc, FieldPath, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';
import { describe, expect, it } from 'vitest';
import { learnerPath, reviewLogPath } from '../../packages/core/src/store/paths.ts';
import { NOW } from '../../packages/core/src/test-support.ts';
import { OWNER, rulesEnv } from './env.ts';

const { owner, other, anonymous, seed } = rulesEnv();

const path = reviewLogPath(OWNER, '2026-11-16');
const list = `${learnerPath(OWNER)}/reviewLog`;
const record = { k: 'L01:L01-c01', t: NOW, g: 3, o: 'correct', ms: 2100, fix: null };
const seeded = () => seed(path, { schemaVersion: 1, r: { a1: record, a2: record } });

describe('review log rules', () => {
  it('lets the owner read', async () => {
    await seeded();
    await assertSucceeds(getDoc(doc(owner(), path)));
  });

  it('lets the owner list the collection', async () => {
    await seeded();
    await assertSucceeds(getDocs(collection(owner(), list)));
  });

  it('lets the owner create a day with a merge write', async () => {
    await assertSucceeds(setDoc(doc(owner(), path), { schemaVersion: 1, r: { a1: record } }, { merge: true }));
  });

  it('keeps the old records when a second device merges a new one', async () => {
    await seeded();
    const db = owner();
    await assertSucceeds(setDoc(doc(db, path), { schemaVersion: 1, r: { a3: record } }, { merge: true }));
    const day = await getDoc(doc(db, path));
    expect(Object.keys(day.get('r')).sort()).toEqual(['a1', 'a2', 'a3']);
  });

  it('accepts a new record', async () => {
    await seeded();
    await assertSucceeds(updateDoc(doc(owner(), path), new FieldPath('r', 'a3'), record));
  });

  it('rejects another account', async () => {
    await seeded();
    await assertFails(getDoc(doc(other(), path)));
    await assertFails(getDocs(collection(other(), list)));
    await assertFails(updateDoc(doc(other(), path), new FieldPath('r', 'a3'), record));
  });

  it('rejects an unauthenticated client', async () => {
    await seeded();
    await assertFails(getDoc(doc(anonymous(), path)));
    await assertFails(updateDoc(doc(anonymous(), path), new FieldPath('r', 'a3'), record));
  });

  it('rejects a create by another account or an unauthenticated client', async () => {
    const data = { schemaVersion: 1, r: { a1: record } };
    await assertFails(setDoc(doc(other(), path), data, { merge: true }));
    await assertFails(setDoc(doc(anonymous(), path), data, { merge: true }));
  });

  it('rejects an unknown field on create', async () => {
    await assertFails(setDoc(doc(owner(), path), { schemaVersion: 1, r: {}, extra: true }));
  });

  it('rejects an unknown field on update', async () => {
    await seeded();
    await assertFails(updateDoc(doc(owner(), path), 'extra', true));
  });

  it('rejects a create without schemaVersion or r', async () => {
    await assertFails(setDoc(doc(owner(), path), { r: { a1: record } }));
    await assertFails(setDoc(doc(owner(), path), { schemaVersion: 1 }));
  });

  it('rejects schemaVersion 0 and 2', async () => {
    await assertFails(setDoc(doc(owner(), path), { schemaVersion: 0, r: {} }));
    await assertFails(setDoc(doc(owner(), path), { schemaVersion: 2, r: {} }));
  });

  it('rejects a raise of schemaVersion to 2', async () => {
    await seeded();
    await assertFails(updateDoc(doc(owner(), path), 'schemaVersion', 2));
  });

  it('rejects a schemaVersion drop', async () => {
    await seed(path, { schemaVersion: 2, r: {} });
    await assertFails(updateDoc(doc(owner(), path), 'schemaVersion', 1));
  });

  it('rejects a changed record', async () => {
    await seeded();
    await assertFails(updateDoc(doc(owner(), path), new FieldPath('r', 'a1', 't'), NOW + 1));
  });

  it('rejects a removed record', async () => {
    await seeded();
    await assertFails(updateDoc(doc(owner(), path), new FieldPath('r', 'a1'), deleteField()));
  });

  it('rejects a replacing write that drops a record', async () => {
    await seeded();
    await assertFails(setDoc(doc(owner(), path), { schemaVersion: 1, r: { a1: record, a3: record } }));
  });

  it('rejects a delete', async () => {
    await seeded();
    await assertFails(deleteDoc(doc(owner(), path)));
  });
});
