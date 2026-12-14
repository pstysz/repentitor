import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  disableNetwork,
  doc,
  enableNetwork,
  FieldPath,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import { describe, it } from 'vitest';
import { learnerPath, platformConfigPath, progressPath } from '../../packages/core/src/store/paths.ts';
import { reviewState } from '../../packages/core/src/test-support.ts';
import { OWNER, rulesEnv } from './env.ts';

const { owner, other, anonymous, seed } = rulesEnv();

const path = progressPath(OWNER, 'L01');
const list = `${learnerPath(OWNER)}/progress`;
const state = reviewState(10);
const seeded = () => seed(path, { schemaVersion: 1, updatedAt: serverTimestamp(), items: { 'L01-c01': state } });

describe('progress rules', () => {
  it('lets the owner read', async () => {
    await seeded();
    await assertSucceeds(getDoc(doc(owner(), path)));
  });

  it('lets the owner list the collection', async () => {
    await seeded();
    await assertSucceeds(getDocs(collection(owner(), list)));
  });

  it('lets the owner create with a merge write', async () => {
    await assertSucceeds(
      setDoc(doc(owner(), path), { schemaVersion: 1, updatedAt: serverTimestamp(), items: { 'L01-c01': state } }, { merge: true }),
    );
  });

  it('lets the owner merge onto an existing document', async () => {
    await seeded();
    await assertSucceeds(
      setDoc(doc(owner(), path), { schemaVersion: 1, updatedAt: serverTimestamp(), exercises: { 'L01-e01': state } }, { merge: true }),
    );
  });

  it('lets the owner update an entry by field path', async () => {
    await seeded();
    await assertSucceeds(updateDoc(doc(owner(), path), new FieldPath('exercises', 'L01-e01'), state, 'updatedAt', serverTimestamp()));
  });

  it('accepts a queued field-path update without schemaVersion', async () => {
    await seeded();
    const db = owner();
    await disableNetwork(db);
    const write = updateDoc(doc(db, path), new FieldPath('items', 'L01-c02'), state, 'updatedAt', serverTimestamp());
    await enableNetwork(db);
    await assertSucceeds(write);
  });

  it('accepts a queued field-path update while the service state is hardStop', async () => {
    await seeded();
    await seed(platformConfigPath(), { serviceState: 'hardStop' });
    const db = owner();
    await disableNetwork(db);
    const write = updateDoc(doc(db, path), new FieldPath('items', 'L01-c02'), state, 'updatedAt', serverTimestamp());
    await enableNetwork(db);
    await assertSucceeds(write);
  });

  it('rejects another account', async () => {
    await seeded();
    await assertFails(getDoc(doc(other(), path)));
    await assertFails(getDocs(collection(other(), list)));
    await assertFails(updateDoc(doc(other(), path), new FieldPath('items', 'L01-c02'), state, 'updatedAt', serverTimestamp()));
  });

  it('rejects an unauthenticated client', async () => {
    await seeded();
    await assertFails(getDoc(doc(anonymous(), path)));
    await assertFails(updateDoc(doc(anonymous(), path), new FieldPath('items', 'L01-c02'), state, 'updatedAt', serverTimestamp()));
  });

  it('rejects a create by another account or an unauthenticated client', async () => {
    const data = { schemaVersion: 1, updatedAt: serverTimestamp(), items: { 'L01-c01': state } };
    await assertFails(setDoc(doc(other(), path), data, { merge: true }));
    await assertFails(setDoc(doc(anonymous(), path), data, { merge: true }));
  });

  it('rejects an unknown field on create', async () => {
    await assertFails(setDoc(doc(owner(), path), { schemaVersion: 1, updatedAt: serverTimestamp(), extra: true }));
  });

  it('rejects an unknown field on update', async () => {
    await seeded();
    await assertFails(updateDoc(doc(owner(), path), 'extra', true, 'updatedAt', serverTimestamp()));
  });

  it('rejects a create without schemaVersion', async () => {
    await assertFails(setDoc(doc(owner(), path), { updatedAt: serverTimestamp() }));
  });

  it('rejects schemaVersion 0 and 2', async () => {
    await assertFails(setDoc(doc(owner(), path), { schemaVersion: 0, updatedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(owner(), path), { schemaVersion: 2, updatedAt: serverTimestamp() }));
  });

  it('rejects a raise of schemaVersion to 2', async () => {
    await seeded();
    await assertFails(updateDoc(doc(owner(), path), 'schemaVersion', 2, 'updatedAt', serverTimestamp()));
  });

  it('rejects a schemaVersion drop', async () => {
    await seed(path, { schemaVersion: 2, updatedAt: serverTimestamp() });
    await assertFails(updateDoc(doc(owner(), path), 'schemaVersion', 1, 'updatedAt', serverTimestamp()));
  });

  it('rejects a wrong updatedAt', async () => {
    await assertFails(setDoc(doc(owner(), path), { schemaVersion: 1, updatedAt: Timestamp.fromMillis(0) }));
    await seeded();
    await assertFails(updateDoc(doc(owner(), path), new FieldPath('items', 'L01-c02'), state, 'updatedAt', Timestamp.fromMillis(0)));
  });

  it('rejects an omitted updatedAt', async () => {
    await assertFails(setDoc(doc(owner(), path), { schemaVersion: 1 }));
    await seeded();
    await assertFails(updateDoc(doc(owner(), path), new FieldPath('items', 'L01-c02'), state));
  });

  it('rejects a delete', async () => {
    await seeded();
    await assertFails(deleteDoc(doc(owner(), path)));
  });
});
