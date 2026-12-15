import { ADMIN_ACTIONS, type AdminAction } from '@repentitor/core/platform/admin-actions';
import { auditDetailsSchema } from '@repentitor/core/store/audit-log';
import { learnerPath, platformConfigPath, sourcePath, usagePath } from '@repentitor/core/store/paths';
import { TASK_CLASSES } from '@repentitor/core/store/platform-config';
import { newLearnerUsage } from '@repentitor/core/store/usage';
import { parsePipelineSettings } from '@repentitor/pipeline/models';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { type Firestore, getFirestore, type Timestamp } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import parameters from '../../../docs/parameters.md?raw';
import { createSetServiceStateAction } from '../platform/service-state.ts';
import { blockAccountDefinition, setLimitOverrideDefinition, unblockAccountDefinition } from './accounts.ts';
import { type AdminRequest, createAdminHandler } from './action.ts';
import { setModelFeaturesAction, setTaskModelAction } from './model-controls.ts';
import { regenerateLessonsDefinition } from './regenerate.ts';
import { recordIssueDefinition, rejectReportDefinition } from './reports.ts';
import { retrySyncDefinition } from './retry-sync.ts';
import { setRegistrationAction } from './set-registration.ts';
import { unlinkSourceDefinition } from './unlink-source.ts';

type ActionCase = {
  create: (deps: { db: Firestore }) => (request: AdminRequest) => Promise<unknown>;
  data: unknown;
  seed?: (db: Firestore) => Promise<unknown>;
};

const seedNeedsCode = (db: Firestore) => db.doc(`${learnerPath('case-learner')}/reports/r1`).set({ status: 'needs-code' });

const seedAccount = async (db: Firestore) => {
  await getAuth(app).createUser({ uid: 'case-account' });
  await db.doc(usagePath('case-account')).set(newLearnerUsage(Date.now(), Date.now() + 86_400_000));
};

const CASES = {
  recordIssue: {
    create: ({ db }) => createAdminHandler(recordIssueDefinition, { db }),
    data: { uid: 'case-learner', reportId: 'r1', issue: 5 },
    seed: seedNeedsCode,
  },
  rejectReport: {
    create: ({ db }) => createAdminHandler(rejectReportDefinition, { db }),
    data: { uid: 'case-learner', reportId: 'r1' },
    seed: seedNeedsCode,
  },
  blockAccount: {
    create: ({ db }) =>
      createAdminHandler(
        blockAccountDefinition(() => getAuth(app)),
        { db },
      ),
    data: { uid: 'case-account' },
    seed: seedAccount,
  },
  unblockAccount: {
    create: ({ db }) =>
      createAdminHandler(
        unblockAccountDefinition(() => getAuth(app)),
        { db },
      ),
    data: { uid: 'case-account' },
    seed: seedAccount,
  },
  setLimitOverride: {
    create: ({ db }) =>
      createAdminHandler(
        setLimitOverrideDefinition(() => getAuth(app)),
        { db },
      ),
    data: { uid: 'case-account', override: { dailyRequests: 300 } },
    seed: seedAccount,
  },
  unlinkSource: {
    create: ({ db }) => createAdminHandler(unlinkSourceDefinition, { db }),
    data: { uid: 'case-account', sourceId: 'c'.repeat(64) },
    seed: async (db) => {
      await db.doc(`docLinks/${'c'.repeat(64)}`).set({ uid: 'case-account', sourceId: 'c'.repeat(64) });
      await db.doc(sourcePath('case-account', 'c'.repeat(64))).set({ docId: 'doc-case', sections: {} });
    },
  },
  retrySync: {
    create: ({ db }) => createAdminHandler(retrySyncDefinition, { db }),
    data: { uid: 'case-account', sourceId: 'c'.repeat(64) },
    seed: async (db) => {
      await db.doc(sourcePath('case-account', 'c'.repeat(64))).set({ docId: 'doc-case', sections: {}, sync: { failedRuns: 3, paused: true } });
    },
  },
  regenerateLessons: {
    create: ({ db }) => createAdminHandler(regenerateLessonsDefinition, { db }),
    data: { uid: 'case-account', dryRun: false },
    seed: async (db) => {
      await db.doc(platformConfigPath()).set({
        prices: { [parsePipelineSettings(parameters).model]: { input: 2, output: 10, cacheWrite5m: 2.5, cacheRead: 0.2 } },
        batchFactor: 0.5,
        limits: {
          dailyRequests: 200,
          monthCost: 4,
          burstPerMinute: 10,
          weekOneCost: 1,
          weekOneDays: 7,
          learnerShare: 40,
          callTimeoutMs: 300_000,
          lessonRegeneration: 10,
        },
        taskClasses: Object.fromEntries(
          TASK_CLASSES.map((name) => [
            name,
            { model: name === 'lesson' ? parsePipelineSettings(parameters).model : 'model-a', effort: 'low', maxTokens: 2048 },
          ]),
        ),
      });
      await db.doc(learnerPath('case-account')).set({ displayName: 'Anna' });
      await db.doc(`${learnerPath('case-account')}/lessons/L01`).set({ order: 1, promptVersion: 0 });
      await db.doc(sourcePath('case-account', 'c'.repeat(64))).set({ docId: 'doc-case', sections: { L01: { hash: 'h' } } });
    },
  },
  setModelFeatures: { create: ({ db }) => createAdminHandler(setModelFeaturesAction, { db }), data: { state: 'off' } },
  setTaskModel: {
    create: ({ db }) => createAdminHandler(setTaskModelAction, { db }),
    data: { taskClass: 'hint', model: parsePipelineSettings(parameters).model },
    seed: async (db) => {
      await db.doc(platformConfigPath()).set({
        prices: { [parsePipelineSettings(parameters).model]: { input: 2, output: 10, cacheWrite5m: 2.5, cacheRead: 0.2 } },
        batchFactor: 0.5,
        limits: {
          dailyRequests: 200,
          monthCost: 4,
          burstPerMinute: 10,
          weekOneCost: 1,
          weekOneDays: 7,
          learnerShare: 40,
          callTimeoutMs: 300_000,
        },
        taskClasses: Object.fromEntries(TASK_CLASSES.map((name) => [name, { model: 'model-a', effort: 'low', maxTokens: 2048 }])),
      });
    },
  },
  setRegistration: { create: ({ db }) => createAdminHandler(setRegistrationAction, { db }), data: { state: 'open' } },
  setServiceState: {
    create: ({ db }) =>
      createAdminHandler(createSetServiceStateAction({ scheduler: { pause: async () => undefined, resume: async () => undefined } }), { db }),
    data: { state: 'maintenance' },
  },
} satisfies Record<AdminAction, ActionCase>;

const ADMIN_UID = 'audit-admin';
const SUBJECT = 'audit-subject';
const DETAILS = { mode: 'strict', count: 3 };
const asAdmin = (data: unknown = DETAILS): AdminRequest => ({ auth: { uid: ADMIN_UID, token: { admin: true } }, data });

let app: App;
let db: Firestore;

const entries = async (): Promise<Record<string, unknown>[]> => (await db.collection('auditLog').get()).docs.map((doc) => doc.data());

const fixtureName = (name: string): AdminAction => name as AdminAction;

const transactionFixture = (db: Firestore) =>
  createAdminHandler(
    {
      name: fixtureName('fixtureTransaction'),
      input: auditDetailsSchema,
      run: ({ db, input, audit }) =>
        db.runTransaction(async (tx) => {
          tx.set(db.doc('fixtures/transaction'), { done: true });
          audit.inTransaction(tx, { subjectUid: SUBJECT, details: input });
          if (input.mode === 'rollback') throw new HttpsError('aborted', 'ROLLBACK');
          return 'done';
        }),
    },
    { db },
  );

const seen: { result?: unknown } = {};

const pendingFixture = (db: Firestore) =>
  createAdminHandler(
    {
      name: fixtureName('fixturePending'),
      input: auditDetailsSchema,
      run: async ({ db, input, audit }) => {
        const settle = await audit.pending({ subjectUid: SUBJECT, details: input });
        seen.result = (await db.collection('auditLog').get()).docs[0]?.get('result');
        if (input.mode === 'fail') throw new HttpsError('not-found', 'GONE');
        if (input.mode === 'crash') throw new Error('boom');
        if (input.mode === 'failSettled') {
          await settle({ failed: 'unavailable' }, { count: 9 });
          throw new Error('after settle');
        }
        await settle('ok', { done: 1 });
        return 'done';
      },
    },
    { db },
  );

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'admin-action');
  db = getFirestore(app);
});

const deleteAccounts = async () => {
  const auth = getAuth(app);
  const { users } = await auth.listUsers();
  await auth.deleteUsers(users.map((user) => user.uid));
  await db.recursiveDelete(db.collection('usage'));
  await db.recursiveDelete(db.collection('docLinks'));
};

beforeEach(async () => {
  await deleteAccounts();
  await db.recursiveDelete(db.collection('auditLog'));
  await db.recursiveDelete(db.collection('fixtures'));
  await db.recursiveDelete(db.collection('learners'));
  await db.doc(platformConfigPath()).delete();
  seen.result = undefined;
});

afterAll(async () => {
  await deleteAccounts();
  await db.recursiveDelete(db.collection('auditLog'));
  await db.recursiveDelete(db.collection('fixtures'));
  await db.recursiveDelete(db.collection('learners'));
  await db.doc(platformConfigPath()).delete();
  await deleteApp(app);
});

describe('the actions of ADMIN_ACTIONS', () => {
  test('have one case each', () => {
    expect(Object.keys(CASES).toSorted()).toStrictEqual([...ADMIN_ACTIONS].toSorted());
  });

  describe.each(Object.entries(CASES) as [AdminAction, ActionCase][])('%s', (name, { create, data, seed }) => {
    beforeEach(async () => {
      await seed?.(db);
    });

    test('writes one audit entry for an admin', async () => {
      await create({ db })(asAdmin(data));
      const written = await entries();
      expect(written).toHaveLength(1);
      expect(written[0]).toMatchObject({ action: name, actor: 'admin', actorUid: ADMIN_UID });
    });

    test('returns permission-denied without the claim and writes no entry', async () => {
      await expect(create({ db })({ auth: { uid: ADMIN_UID, token: {} }, data })).rejects.toMatchObject({ code: 'permission-denied' });
      expect(await entries()).toStrictEqual([]);
    });
  });
});

describe('an action that writes in a transaction', () => {
  test('writes its change and exactly one entry with every field of the table', async () => {
    const before = Date.now();
    await expect(transactionFixture(db)(asAdmin())).resolves.toBe('done');
    const written = await entries();
    expect(written).toHaveLength(1);
    expect(Object.keys(written[0] ?? {}).toSorted()).toStrictEqual(['action', 'actor', 'actorUid', 'at', 'details', 'result', 'subjectUid']);
    expect(written[0]).toMatchObject({
      action: 'fixtureTransaction',
      actor: 'admin',
      actorUid: ADMIN_UID,
      subjectUid: SUBJECT,
      details: DETAILS,
      result: 'ok',
    });
    expect(Math.abs((written[0] as { at: Timestamp }).at.toMillis() - before)).toBeLessThan(60_000);
    expect((await db.doc('fixtures/transaction').get()).exists).toBe(true);
  });

  test('rolls the entry back with the change', async () => {
    await expect(transactionFixture(db)(asAdmin({ mode: 'rollback' }))).rejects.toMatchObject({ code: 'aborted' });
    expect(await entries()).toStrictEqual([]);
    expect((await db.doc('fixtures/transaction').get()).exists).toBe(false);
  });
});

describe('an action with an effect outside Firestore', () => {
  test('writes the entry as pending first and ends it ok with the merged details', async () => {
    await expect(pendingFixture(db)(asAdmin())).resolves.toBe('done');
    expect(seen.result).toBe('pending');
    const written = await entries();
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ action: 'fixturePending', subjectUid: SUBJECT, details: { ...DETAILS, done: 1 }, result: 'ok' });
  });

  test.each([
    ['an HttpsError', 'fail', 'not-found', 'GONE'],
    ['another error', 'crash', 'internal', 'boom'],
  ])('ends the entry failed with the code of %s', async (_name, mode, code, message) => {
    await expect(pendingFixture(db)(asAdmin({ mode }))).rejects.toMatchObject({ message });
    const written = await entries();
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ result: { failed: code } });
  });

  test('keeps a result the action settled itself', async () => {
    await expect(pendingFixture(db)(asAdmin({ mode: 'failSettled' }))).rejects.toThrow('after settle');
    const written = await entries();
    expect(written[0]).toMatchObject({ result: { failed: 'unavailable' }, details: { mode: 'failSettled', count: 9 } });
  });
});

const pendingTransactionFixture = (db: Firestore) =>
  createAdminHandler(
    {
      name: fixtureName('fixturePendingTransaction'),
      input: auditDetailsSchema,
      run: async ({ db, input, audit }) => {
        const settle = await db.runTransaction(async (tx) => {
          tx.set(db.doc('fixtures/transaction'), { done: true });
          const settleEntry = audit.inTransaction(tx, { subjectUid: SUBJECT, details: input }, { pending: true });
          if (input.mode === 'rollback') throw new HttpsError('aborted', 'ROLLBACK');
          return settleEntry;
        });
        seen.result = (await db.collection('auditLog').get()).docs[0]?.get('result');
        if (input.mode === 'fail') throw new HttpsError('unavailable', 'LATER');
        await settle('ok', { done: 1 });
        return 'done';
      },
    },
    { db },
  );

describe('an action that writes a pending entry in a transaction', () => {
  test('commits the change with the pending entry and then ends it ok', async () => {
    await expect(pendingTransactionFixture(db)(asAdmin())).resolves.toBe('done');
    expect(seen.result).toBe('pending');
    expect((await db.doc('fixtures/transaction').get()).exists).toBe(true);
    const written = await entries();
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ action: 'fixturePendingTransaction', subjectUid: SUBJECT, details: { ...DETAILS, done: 1 }, result: 'ok' });
  });

  test('leaves neither the change nor the entry after a rollback', async () => {
    await expect(pendingTransactionFixture(db)(asAdmin({ mode: 'rollback' }))).rejects.toMatchObject({ code: 'aborted' });
    expect(await entries()).toStrictEqual([]);
    expect((await db.doc('fixtures/transaction').get()).exists).toBe(false);
  });

  test('ends the entry failed with the code of an error thrown after the commit', async () => {
    await expect(pendingTransactionFixture(db)(asAdmin({ mode: 'fail' }))).rejects.toMatchObject({ code: 'unavailable' });
    expect(seen.result).toBe('pending');
    const written = await entries();
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ result: { failed: 'unavailable' } });
    expect((await db.doc('fixtures/transaction').get()).exists).toBe(true);
  });
});

describe('a call that is not allowed', () => {
  test.each([
    ['without auth', { data: DETAILS }],
    ['without the claim', { auth: { uid: ADMIN_UID, token: {} }, data: DETAILS }],
    ['with a false claim', { auth: { uid: ADMIN_UID, token: { admin: false } }, data: DETAILS }],
  ])('returns permission-denied %s and writes no entry', async (_name, request) => {
    await expect(transactionFixture(db)(request)).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(pendingFixture(db)(request)).rejects.toMatchObject({ code: 'permission-denied' });
    expect(await entries()).toStrictEqual([]);
    expect((await db.doc('fixtures/transaction').get()).exists).toBe(false);
  });

  test('returns invalid-argument for a bad input and writes no entry', async () => {
    await expect(transactionFixture(db)(asAdmin({ nested: { a: 1 } }))).rejects.toMatchObject({ code: 'invalid-argument' });
    await expect(pendingFixture(db)(asAdmin('text'))).rejects.toMatchObject({ code: 'invalid-argument' });
    expect(await entries()).toStrictEqual([]);
  });
});

describe('in every service state', () => {
  test.each(['normal', 'maintenance', 'hardStop'])('the action succeeds in %s', async (serviceState) => {
    await db.doc(platformConfigPath()).set({ serviceState });
    await expect(transactionFixture(db)(asAdmin())).resolves.toBe('done');
    expect(await entries()).toHaveLength(1);
  });
});
