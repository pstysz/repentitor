import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  FieldPath,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import { describe, it } from 'vitest';
import { learnerPath, removedPath } from '../../packages/core/src/store/paths.ts';
import { OWNER, rulesEnv } from './env.ts';

const { owner, other, anonymous, seed } = rulesEnv();

const path = removedPath(OWNER, 'L01');
const list = `${learnerPath(OWNER)}/removed`;
const mark = Date.parse('2026-11-27T10:00:00+01:00');
const seeded = () => seed(path, { schemaVersion: 1, updatedAt: serverTimestamp(), items: { 'L01-c01': mark } });

describe('removed rules', () => {
  it('lets the owner read and list the collection', async () => {
    await seeded();
    await assertSucceeds(getDoc(doc(owner(), path)));
    await assertSucceeds(getDocs(collection(owner(), list)));
  });

  it('lets the owner create with a merge write', async () => {
    await assertSucceeds(setDoc(doc(owner(), path), { schemaVersion: 1, updatedAt: serverTimestamp(), items: { 'L01-c01': mark } }, { merge: true }));
  });

  it('lets the owner add a mark by field path', async () => {
    await seeded();
    await assertSucceeds(updateDoc(doc(owner(), path), new FieldPath('exercises', 'L01-e01'), mark, 'updatedAt', serverTimestamp()));
  });

  it('lets the owner remove a mark with deleteField', async () => {
    await seeded();
    await assertSucceeds(updateDoc(doc(owner(), path), new FieldPath('items', 'L01-c01'), deleteField(), 'updatedAt', serverTimestamp()));
  });

  it('rejects an unknown field on create and on update', async () => {
    await assertFails(setDoc(doc(owner(), path), { schemaVersion: 1, updatedAt: serverTimestamp(), extra: true }));
    await seeded();
    await assertFails(updateDoc(doc(owner(), path), 'extra', true, 'updatedAt', serverTimestamp()));
  });

  it('rejects a schemaVersion drop', async () => {
    await seed(path, { schemaVersion: 2, updatedAt: serverTimestamp() });
    await assertFails(updateDoc(doc(owner(), path), 'schemaVersion', 1, 'updatedAt', serverTimestamp()));
  });

  it('rejects a wrong or omitted updatedAt', async () => {
    await assertFails(setDoc(doc(owner(), path), { schemaVersion: 1, updatedAt: Timestamp.fromMillis(0) }));
    await assertFails(setDoc(doc(owner(), path), { schemaVersion: 1 }));
    await seeded();
    await assertFails(updateDoc(doc(owner(), path), new FieldPath('items', 'L01-c02'), mark, 'updatedAt', Timestamp.fromMillis(0)));
    await assertFails(updateDoc(doc(owner(), path), new FieldPath('items', 'L01-c02'), mark));
  });

  it('rejects another account and an unauthenticated client', async () => {
    await seeded();
    await assertFails(getDoc(doc(other(), path)));
    await assertFails(getDocs(collection(other(), list)));
    await assertFails(updateDoc(doc(other(), path), new FieldPath('items', 'L01-c02'), mark, 'updatedAt', serverTimestamp()));
    await assertFails(getDoc(doc(anonymous(), path)));
    await assertFails(updateDoc(doc(anonymous(), path), new FieldPath('items', 'L01-c02'), mark, 'updatedAt', serverTimestamp()));
  });

  it('rejects a delete', async () => {
    await seeded();
    await assertFails(deleteDoc(doc(owner(), path)));
  });
});
