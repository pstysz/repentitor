import { ADMIN_ACTIONS } from '@repentitor/core/platform/admin-actions';
import { docLinkKey } from '@repentitor/core/store/ids';
import { docLinkPath, learnerPath, lessonPath, platformConfigPath, platformUsagePath, sourcePath } from '@repentitor/core/store/paths';
import { TASK_CLASSES } from '@repentitor/core/store/platform-config';
import type { MessagesApi } from '@repentitor/pipeline/client';
import { type Firestore, getFirestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import lessonSeed from '../../seed/L01.json' with { type: 'json' };
import { createLinkDoc } from './doc-link.ts';
import * as functions from './index.ts';
import { modelCall } from './model/call.ts';
import { explainDefinition } from './model/explain.ts';
import { createDeleteAccount } from './platform/delete-account.ts';
import { createRefreshSync } from './sync/refresh.ts';

vi.stubEnv('GOOGLE_OAUTH_CLIENT', JSON.stringify({ web: { client_id: 'a', client_secret: 'b' } }));

const A = 'callers-a';
const B = 'callers-b';
const DOC_ID = 'callers-Doc_1';
const MODEL = 'claude-haiku-5-5';
const NOW = Date.parse('2026-12-08T10:00:00+01:00');

const CALLABLES = {
  blockAccount: 'admin',
  unblockAccount: 'admin',
  setLimitOverride: 'admin',
  listAccounts: 'admin',
  setModelFeatures: 'admin',
  setTaskModel: 'admin',
  regenerateLessons: 'admin',
  recordIssue: 'admin',
  rejectReport: 'admin',
  retrySync: 'admin',
  setRegistration: 'admin',
  unlinkSource: 'admin',
  setServiceState: 'admin',
  deleteAccount: 'learner',
  clientError: 'learner',
  recordConsent: 'learner',
  linkDoc: 'learner',
  exportData: 'learner',
  storeGrant: 'learner',
  check: 'learner',
  explain: 'learner',
  hint: 'learner',
  newSentences: 'learner',
  suggestLevel: 'learner',
  suggestWord: 'learner',
  refreshSync: 'learner',
} as const;

type Name = keyof typeof CALLABLES;
type Request = { auth?: { uid: string; token: Record<string, unknown> }; data: unknown; rawRequest: { headers: Record<string, string> } };

const NO_AUTH = { admin: 'permission-denied', learner: 'unauthenticated' } as const;
const names = Object.keys(CALLABLES) as Name[];
const adminNames = names.filter((name) => CALLABLES[name] === 'admin');

const exported = new Map<string, unknown>(Object.entries(functions));

const run = (name: Name, request: Omit<Request, 'rawRequest'>): Promise<unknown> =>
  (exported.get(name) as { run: (request: Request) => Promise<unknown> }).run({ ...request, rawRequest: { headers: {} } });

let db: Firestore;
let key: string;

const dataOf = async (path: string): Promise<unknown> => (await db.doc(path).get()).data();

const reset = async (): Promise<void> => {
  await db.recursiveDelete(db.collection('auditLog'));
  await db.recursiveDelete(db.collection('usage'));
  await db.recursiveDelete(db.doc(platformUsagePath()));
  await db.doc(docLinkPath(key)).delete();
  await Promise.all([A, B].map((uid) => db.recursiveDelete(db.doc(learnerPath(uid)))));
};

beforeAll(async () => {
  db = getFirestore();
  key = await docLinkKey(DOC_ID);
});

beforeEach(async () => {
  await reset();
});

afterAll(async () => {
  await reset();
  await db.doc(platformConfigPath()).delete();
});

describe('the callables of index.ts', () => {
  test('have one row each', () => {
    const callables = [...exported]
      .filter(([, fn]) => (fn as { __endpoint: { callableTrigger?: unknown } }).__endpoint.callableTrigger !== undefined)
      .map(([name]) => name);
    expect(names.toSorted()).toStrictEqual(callables.toSorted());
  });

  test('name every admin action as admin', () => {
    expect(adminNames.toSorted()).toStrictEqual([...ADMIN_ACTIONS, 'listAccounts'].toSorted());
  });

  test.each(names)('%s refuses a request without auth', async (name) => {
    await expect(run(name, { data: {} })).rejects.toMatchObject({ code: NO_AUTH[CALLABLES[name]] });
  });
});

describe.each(adminNames)('the admin callable %s', (name) => {
  test.each([
    ['without the claim', {}],
    ['with a false claim', { admin: false }],
  ])('refuses a learner %s and writes no entry', async (_name, token) => {
    await expect(run(name, { auth: { uid: B, token }, data: { uid: A } })).rejects.toMatchObject({ code: 'permission-denied' });
    expect((await db.collection('auditLog').get()).size).toBe(0);
  });
});

const lesson = { ...structuredClone(lessonSeed), id: 'L03', number: 3 };
const linked = { docId: DOC_ID, sections: {} };

const explainRequest = {
  target: { key: 'L03:abc', page: null },
  entry: { prompt: 'NATIVE: She works in an office.', answer: 'She works in an office.', note: 'Add -s.' },
  profile: { nativeLanguage: 'pl', level: 'B1' },
  previous: null,
};

const answer = {
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  content: [{ type: 'text', text: JSON.stringify({ memo: 'memo', compare: 'compare', examples: ['one', 'two', 'three'] }) }],
  stop_reason: 'end_turn',
  stop_details: null,
  usage: { input_tokens: 1000, output_tokens: 200, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
};

const messages = {
  countTokens: async () => ({ input_tokens: 1234 }),
  stream: () => ({ finalMessage: async () => answer, on: () => undefined, currentMessage: undefined }),
} as unknown as MessagesApi;

type ObjectCase = { call: () => Promise<unknown>; refusal: { code: string; message: string }; victim: () => string };

const OBJECT_CASES: Record<string, ObjectCase> = {
  deleteAccount: {
    call: () =>
      createDeleteAccount({
        db,
        auth: {
          updateUser: async () => ({}) as never,
          revokeRefreshTokens: async () => undefined,
          setCustomUserClaims: async () => undefined,
          deleteUser: async () => undefined,
        },
        enqueue: async () => undefined,
        now: () => NOW,
        log: () => undefined,
      })({ auth: { uid: B, token: { auth_time: NOW / 1000 } }, data: { uid: A } }),
    refusal: { code: 'permission-denied', message: 'PERMISSION_DENIED' },
    victim: () => learnerPath(A),
  },
  refreshSync: {
    call: () => createRefreshSync({ db, enqueue: async () => undefined, now: () => NOW, timeoutMs: 1_800_000 })({ uid: B }, { sourceId: key }),
    refusal: { code: 'failed-precondition', message: 'NO_SOURCE' },
    victim: () => sourcePath(A, key),
  },
  linkDoc: {
    call: () =>
      createLinkDoc({
        db,
        enqueue: async () => undefined,
        now: () => NOW,
        timeoutMs: 1_800_000,
        drive: {
          fileOf: async () => ({ mimeType: 'application/vnd.google-apps.document', name: 'Notes' }),
          permissionsOf: async () => [{ type: 'user', role: 'writer', emailAddress: 'callers-b@example.com' }],
        },
      })({ uid: B, token: { email: 'callers-b@example.com', email_verified: true } }, { docId: DOC_ID, token: 'picker-token' }),
    refusal: { code: 'already-exists', message: 'LINKED_ELSEWHERE' },
    victim: () => docLinkPath(key),
  },
  explain: {
    call: () =>
      modelCall(explainDefinition, {
        db,
        messages: () => messages,
        allowlist: [MODEL],
        timeoutMs: 300_000,
        now: () => NOW,
        creationTime: async () => NOW - 86_400_000,
        write: () => undefined,
      })(B, explainRequest),
    refusal: { code: 'not-found', message: 'NOT_FOUND' },
    victim: () => lessonPath(A, 'L03'),
  },
};

describe.each(Object.entries(OBJECT_CASES))('%s with the object of another account', (_name, { call, refusal, victim }) => {
  beforeEach(async () => {
    await db.doc(platformConfigPath()).set({
      serviceState: 'normal',
      prices: { [MODEL]: { input: 1, output: 5, cacheWrite5m: 1.25, cacheRead: 0.1 } },
      batchFactor: 0.5,
      limits: { dailyRequests: 200, monthCost: 4, burstPerMinute: 10, weekOneCost: 1, weekOneDays: 7, learnerShare: 40, callTimeoutMs: 300_000 },
      taskClasses: Object.fromEntries(TASK_CLASSES.map((taskClass) => [taskClass, { model: MODEL, effort: 'low', maxTokens: 2048 }])),
    });
    await db.doc(learnerPath(A)).set({ displayName: 'Ada' });
    await db.doc(lessonPath(A, 'L03')).set(lesson);
    await db.doc(sourcePath(A, key)).set(linked);
    await db.doc(docLinkPath(key)).set({ uid: A, sourceId: key });
  });

  test('refuses the caller and leaves the object as it was', async () => {
    const before = await dataOf(victim());
    expect(before).toBeDefined();
    await expect(call()).rejects.toMatchObject(refusal);
    expect(await dataOf(victim())).toStrictEqual(before);
  });
});
