import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { type DocumentData, doc, setDoc } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

export const OWNER = 'u1';

export function rulesEnv() {
  let env: RulesTestEnvironment;

  beforeAll(async () => {
    env = await initializeTestEnvironment({
      projectId: 'demo-repentitor',
      firestore: { rules: readFileSync(resolve(root, 'firestore.rules'), 'utf8') },
    });
  });

  beforeEach(async () => {
    await env.clearFirestore();
  });

  afterAll(async () => {
    await env?.cleanup();
  });

  return {
    owner: () => env.authenticatedContext(OWNER).firestore(),
    other: () => env.authenticatedContext('u2').firestore(),
    anonymous: () => env.unauthenticatedContext().firestore(),
    admin: () => env.authenticatedContext('a1', { admin: true }).firestore(),
    notAdmin: () => env.authenticatedContext('a2', { admin: false }).firestore(),
    seed: (path: string, data: DocumentData) => env.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), path), data)),
  };
}
