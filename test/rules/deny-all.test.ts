import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertFails, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collectionGroup, doc, getDoc, getDocs, setDoc } from 'firebase/firestore';
import { afterAll, beforeAll, describe, it } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-repentitor',
    firestore: { rules: readFileSync(resolve(root, 'firestore.rules'), 'utf8') },
  });
});

afterAll(async () => {
  await env?.cleanup();
});

describe('deny-all rules', () => {
  it('rejects an unauthenticated read', async () => {
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'accounts/u1')));
  });

  it('rejects an authenticated read', async () => {
    await assertFails(getDoc(doc(env.authenticatedContext('u1').firestore(), 'accounts/u2')));
  });

  it('rejects an unauthenticated write', async () => {
    await assertFails(setDoc(doc(env.unauthenticatedContext().firestore(), 'accounts/u1'), { a: 1 }));
  });

  it('rejects an authenticated write', async () => {
    await assertFails(setDoc(doc(env.authenticatedContext('u1').firestore(), 'accounts/u2'), { a: 1 }));
  });

  it.each(['reports', 'stats', 'sources'])('rejects an authenticated collection group query of %s', async (name) => {
    await assertFails(getDocs(collectionGroup(env.authenticatedContext('u1').firestore(), name)));
  });
});
