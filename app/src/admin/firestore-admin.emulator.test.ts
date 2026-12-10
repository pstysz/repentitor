import { assertFails, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { auditLogPath } from '@repentitor/core/store/paths';
import { type DocumentData, doc, type Firestore, setDoc, Timestamp } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AUDIT_PAGE_LENGTH, firestoreAdminPort } from './firestore-admin.ts';

const BASE = 1_790_000_000;

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-repentitor' });
});

beforeEach(async () => {
  await env.clearFirestore();
});

afterAll(async () => {
  await env?.cleanup();
});

const adminDb = () => env.authenticatedContext('admin1', { admin: true }).firestore() as unknown as Firestore;
const seed = (id: string, data: DocumentData) => env.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), auditLogPath(id)), data));

const entry = (n: number, extra: DocumentData = {}) => ({
  at: new Timestamp(BASE + n, 0),
  action: 'setBudget',
  actor: 'admin',
  actorUid: 'admin1',
  subjectUid: 'u1',
  details: { limit: n, mode: 'hardStop' },
  result: 'ok',
  ...extra,
});

describe('firestoreAdminPort', () => {
  it('returns the newest 50 entries first and the rest on the next page', async () => {
    for (let n = 0; n <= AUDIT_PAGE_LENGTH; n++) await seed(`e${String(n).padStart(2, '0')}`, entry(n));
    const port = firestoreAdminPort(adminDb());

    const first = await port.auditLog();
    expect(first.entries).toHaveLength(AUDIT_PAGE_LENGTH);
    expect(first.entries[0]?.id).toBe('e50');
    expect(first.entries[0]?.at).toBe((BASE + 50) * 1000);
    expect(first.entries.at(-1)?.id).toBe('e01');
    expect(first.next).not.toBeNull();

    const second = await port.auditLog(first.next ?? undefined);
    expect(second.entries.map(({ id }) => id)).toEqual(['e00']);
    expect(second.next).toBeNull();
  });

  it('returns every field of an entry', async () => {
    const { actorUid: _actorUid, ...byBudget } = entry(1, { actor: 'budget', result: { failed: 'internal' } });
    const { subjectUid: _subjectUid, ...withoutSubject } = entry(2, { result: 'pending' });
    await seed('a1', byBudget);
    await seed('a2', withoutSubject);
    const { entries, next } = await firestoreAdminPort(adminDb()).auditLog();

    expect(next).toBeNull();
    expect(entries).toEqual([
      {
        id: 'a2',
        at: (BASE + 2) * 1000,
        action: 'setBudget',
        actor: 'admin',
        actorUid: 'admin1',
        details: { limit: 2, mode: 'hardStop' },
        result: 'pending',
      },
      {
        id: 'a1',
        at: (BASE + 1) * 1000,
        action: 'setBudget',
        actor: 'budget',
        subjectUid: 'u1',
        details: { limit: 1, mode: 'hardStop' },
        result: { failed: 'internal' },
      },
    ]);
  });

  it('returns an empty list for an empty log', async () => {
    expect(await firestoreAdminPort(adminDb()).auditLog()).toEqual({ entries: [], next: null });
  });

  it('rejects an entry that does not match the schema', async () => {
    await seed('bad', entry(1, { extra: 'x' }));
    await expect(firestoreAdminPort(adminDb()).auditLog()).rejects.toThrow();
  });

  it('is refused without the admin claim', async () => {
    const learner = env.authenticatedContext('u1').firestore() as unknown as Firestore;
    await assertFails(firestoreAdminPort(learner).auditLog());
  });
});
