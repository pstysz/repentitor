import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  deleteField,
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
import { learnerPath, wordPagePath } from '../../packages/core/src/store/paths.ts';
import { NOW, reviewState } from '../../packages/core/src/test-support.ts';
import { OWNER, rulesEnv } from './env.ts';

const { owner, other, anonymous, seed } = rulesEnv();

const path = wordPagePath(OWNER, '2026-11');
const list = `${learnerPath(OWNER)}/words`;
const word = { native: 'kot', en: 'cat', example: 'The cat sleeps.', note: '', accept: [], at: NOW };
const state = reviewState(10);
const seeded = () =>
  seed(path, {
    schemaVersion: 1,
    updatedAt: serverTimestamp(),
    words: { w1: word, w2: word },
    items: { w1: state, w2: state },
    explanations: { w1: { text: 'a' }, w2: { text: 'b' } },
  });

describe('word page rules', () => {
  it('lets the owner read', async () => {
    await seeded();
    await assertSucceeds(getDoc(doc(owner(), path)));
  });

  it('lets the owner list the collection', async () => {
    await seeded();
    await assertSucceeds(getDocs(collection(owner(), list)));
  });

  it('lets the owner create with a merge write', async () => {
    await assertSucceeds(setDoc(doc(owner(), path), { schemaVersion: 1, updatedAt: serverTimestamp(), words: { w1: word } }, { merge: true }));
  });

  it('lets the owner merge onto an existing document', async () => {
    await seeded();
    await assertSucceeds(setDoc(doc(owner(), path), { schemaVersion: 1, updatedAt: serverTimestamp(), words: { w3: word } }, { merge: true }));
  });

  it('lets the owner add a word by field path', async () => {
    await seeded();
    await assertSucceeds(updateDoc(doc(owner(), path), new FieldPath('words', 'w3'), word, 'updatedAt', serverTimestamp()));
  });

  it('accepts a queued field-path update without schemaVersion', async () => {
    await seeded();
    const db = owner();
    await disableNetwork(db);
    const write = updateDoc(doc(db, path), new FieldPath('items', 'w1'), reviewState(20), 'updatedAt', serverTimestamp());
    await enableNetwork(db);
    await assertSucceeds(write);
  });

  it('rejects another account', async () => {
    await seeded();
    await assertFails(getDoc(doc(other(), path)));
    await assertFails(getDocs(collection(other(), list)));
    await assertFails(updateDoc(doc(other(), path), new FieldPath('words', 'w3'), word, 'updatedAt', serverTimestamp()));
  });

  it('rejects an unauthenticated client', async () => {
    await seeded();
    await assertFails(getDoc(doc(anonymous(), path)));
    await assertFails(updateDoc(doc(anonymous(), path), new FieldPath('words', 'w3'), word, 'updatedAt', serverTimestamp()));
  });

  it('rejects a create by another account or an unauthenticated client', async () => {
    const data = { schemaVersion: 1, updatedAt: serverTimestamp(), words: { w1: word } };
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
    await assertFails(updateDoc(doc(owner(), path), new FieldPath('words', 'w3'), word, 'updatedAt', Timestamp.fromMillis(0)));
  });

  it('rejects an omitted updatedAt', async () => {
    await assertFails(setDoc(doc(owner(), path), { schemaVersion: 1 }));
    await seeded();
    await assertFails(updateDoc(doc(owner(), path), new FieldPath('words', 'w3'), word));
  });

  it('rejects a delete', async () => {
    await seeded();
    await assertFails(deleteDoc(doc(owner(), path)));
  });

  it('rejects a create with explanations', async () => {
    await assertFails(setDoc(doc(owner(), path), { schemaVersion: 1, updatedAt: serverTimestamp(), explanations: { w1: { text: 'a' } } }));
  });

  it('rejects adding an explanation', async () => {
    await seeded();
    await assertFails(updateDoc(doc(owner(), path), new FieldPath('explanations', 'w3'), { text: 'c' }, 'updatedAt', serverTimestamp()));
  });

  it('rejects adding an empty explanations map', async () => {
    await seed(path, { schemaVersion: 1, updatedAt: serverTimestamp(), words: { w1: word }, items: { w1: state } });
    await assertFails(updateDoc(doc(owner(), path), 'explanations', {}, 'updatedAt', serverTimestamp()));
  });

  it('rejects changing an explanation', async () => {
    await seeded();
    await assertFails(updateDoc(doc(owner(), path), new FieldPath('explanations', 'w1'), { text: 'c' }, 'updatedAt', serverTimestamp()));
  });

  it('rejects removing an explanation without its word', async () => {
    await seeded();
    await assertFails(updateDoc(doc(owner(), path), new FieldPath('explanations', 'w1'), deleteField(), 'updatedAt', serverTimestamp()));
  });

  it('rejects removing an explanation with another word', async () => {
    await seeded();
    await assertFails(
      updateDoc(
        doc(owner(), path),
        new FieldPath('words', 'w2'),
        deleteField(),
        new FieldPath('explanations', 'w1'),
        deleteField(),
        'updatedAt',
        serverTimestamp(),
      ),
    );
  });

  it('rejects removing the explanations field while its words stay', async () => {
    await seeded();
    await assertFails(updateDoc(doc(owner(), path), 'explanations', deleteField(), 'updatedAt', serverTimestamp()));
  });

  it('rejects a replacing write that drops explanations while their words stay', async () => {
    await seeded();
    await assertFails(
      setDoc(doc(owner(), path), { schemaVersion: 1, updatedAt: serverTimestamp(), words: { w1: word, w2: word }, items: { w1: state, w2: state } }),
    );
  });

  it('accepts removing an explanation with its word', async () => {
    await seeded();
    await assertSucceeds(
      updateDoc(
        doc(owner(), path),
        new FieldPath('words', 'w1'),
        deleteField(),
        new FieldPath('explanations', 'w1'),
        deleteField(),
        'updatedAt',
        serverTimestamp(),
      ),
    );
  });

  it('accepts removing a word without an explanation from a page without explanations', async () => {
    await seed(path, { schemaVersion: 1, updatedAt: serverTimestamp(), words: { w1: word }, items: { w1: state } });
    await assertSucceeds(
      updateDoc(
        doc(owner(), path),
        new FieldPath('words', 'w1'),
        deleteField(),
        new FieldPath('items', 'w1'),
        deleteField(),
        new FieldPath('explanations', 'w1'),
        deleteField(),
        'updatedAt',
        serverTimestamp(),
      ),
    );
  });

  it('accepts the cleanup of an orphan state and its explanation', async () => {
    await seed(path, {
      schemaVersion: 1,
      updatedAt: serverTimestamp(),
      words: { w2: word },
      items: { w1: state, w2: state },
      explanations: { w1: { text: 'a' }, w2: { text: 'b' } },
    });
    await assertSucceeds(
      updateDoc(
        doc(owner(), path),
        new FieldPath('items', 'w1'),
        deleteField(),
        new FieldPath('explanations', 'w1'),
        deleteField(),
        'updatedAt',
        serverTimestamp(),
      ),
    );
  });

  it('keeps an orphan entry state writable', async () => {
    await seeded();
    const db = owner();
    await assertSucceeds(
      updateDoc(
        doc(db, path),
        new FieldPath('words', 'w1'),
        deleteField(),
        new FieldPath('items', 'w1'),
        deleteField(),
        new FieldPath('explanations', 'w1'),
        deleteField(),
        'updatedAt',
        serverTimestamp(),
      ),
    );
    await assertSucceeds(updateDoc(doc(db, path), new FieldPath('items', 'w1'), state, 'updatedAt', serverTimestamp()));
    await assertSucceeds(updateDoc(doc(db, path), new FieldPath('items', 'w1'), deleteField(), 'updatedAt', serverTimestamp()));
  });
});
