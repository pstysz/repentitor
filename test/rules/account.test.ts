import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { arrayRemove, arrayUnion, deleteField, doc, setDoc, updateDoc } from 'firebase/firestore';
import { describe, it } from 'vitest';
import { PUSH_TOKEN_CAP, PUSH_TOKEN_MAX } from '../../packages/core/src/store/account.ts';
import { accountPath } from '../../packages/core/src/store/paths.ts';
import { BERLIN } from '../../packages/core/src/test-support.ts';
import { OWNER, rulesEnv } from './env.ts';

const { owner, seed } = rulesEnv();

const account = accountPath(OWNER);
const settings = { timezone: BERLIN, reminders: { on: true, time: '18:30', days: [1, 3, 5] } };

const id = (length: number) => 'c'.padEnd(length, 'x');
const ids = (count: number, length = PUSH_TOKEN_MAX) =>
  Array.from({ length: count }, (_, index) => `${id(length - 2)}${String(index).padStart(2, '0')}`);
const below = Array.from({ length: PUSH_TOKEN_CAP }, (_, index) => index);

const create = (pushTokens: unknown) => setDoc(doc(owner(), account), { ...settings, pushTokens });

describe('account push id rules', () => {
  it('accepts a create with a full list of ids at the length cap', async () => {
    await assertSucceeds(create(ids(PUSH_TOKEN_CAP)));
  });

  it('accepts a create with an empty list', async () => {
    await assertSucceeds(create([]));
  });

  it('accepts an id at exactly the length cap', async () => {
    await assertSucceeds(create([id(PUSH_TOKEN_MAX)]));
  });

  it('accepts an arrayUnion of one id to a list one below the cap', async () => {
    await seed(account, { ...settings, pushTokens: ids(PUSH_TOKEN_CAP - 1) });
    await assertSucceeds(updateDoc(doc(owner(), account), 'pushTokens', arrayUnion(id(22))));
  });

  it('rejects an arrayUnion to a list at the cap', async () => {
    await seed(account, { ...settings, pushTokens: ids(PUSH_TOKEN_CAP) });
    await assertFails(updateDoc(doc(owner(), account), 'pushTokens', arrayUnion(id(22))));
  });

  it('rejects a create with a list one over the cap', async () => {
    await assertFails(create(ids(PUSH_TOKEN_CAP + 1)));
  });

  it('rejects a string and a map on create', async () => {
    await assertFails(create('c'.padEnd(10, 'x')));
    await assertFails(create({ a: 'b' }));
  });

  it('rejects deleting the list on update', async () => {
    await seed(account, { ...settings, pushTokens: [] });
    await assertFails(updateDoc(doc(owner(), account), 'pushTokens', deleteField()));
  });

  it.each([0, PUSH_TOKEN_CAP - 1])('rejects a non-string entry at index %i', async (index) => {
    const list: unknown[] = ids(PUSH_TOKEN_CAP);
    list[index] = 7;
    await assertFails(create(list));
  });

  it.each(below)('rejects an id one unit over the length cap at index %i', async (index) => {
    const list = ids(PUSH_TOKEN_CAP);
    list[index] = id(PUSH_TOKEN_MAX + 1);
    await assertFails(create(list));
  });

  it('accepts an arrayRemove from a full list', async () => {
    const list = ids(PUSH_TOKEN_CAP);
    await seed(account, { ...settings, pushTokens: list });
    await assertSucceeds(updateDoc(doc(owner(), account), 'pushTokens', arrayRemove(list[0])));
  });

  it('accepts a uiLanguage update on an account whose list is full', async () => {
    await seed(account, { ...settings, pushTokens: ids(PUSH_TOKEN_CAP) });
    await assertSucceeds(updateDoc(doc(owner(), account), 'uiLanguage', 'en'));
  });
});
