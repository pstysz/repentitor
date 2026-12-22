import { platformConfigPath, platformUsagePath } from '@repentitor/core/store/paths';
import { type Limits, type ModelSettings, TASK_CLASSES } from '@repentitor/core/store/platform-config';
import type { MessagesApi } from '@repentitor/pipeline/client';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { modelCall, type TaskClassDefinition } from '../model/call.ts';
import type { AdminRequest } from './action.ts';
import { createAdminHandler } from './action.ts';
import { setModelFeaturesAction, setTaskModelAction } from './model-controls.ts';

const HAIKU = 'claude-haiku-5-5';
const OPUS = 'claude-opus-5-5';
const UNPRICED = 'claude-sonnet-5-5';
const PRICES = { input: 1, output: 5, cacheWrite5m: 1.25, cacheRead: 0.1 };
const LIMITS: Limits = {
  dailyRequests: 200,
  monthCost: 4,
  burstPerMinute: 10,
  weekOneCost: 1,
  weekOneDays: 7,
  learnerShare: 40,
  callTimeoutMs: 300_000,
};
const ADMIN_UID = 'model-controls-admin';
const LEARNER = 'model-controls-learner';
const MAX_TOKENS = 2048;

const config = (patch: Record<string, unknown> = {}): ModelSettings & Record<string, unknown> => ({
  prices: { [HAIKU]: PRICES, [OPUS]: PRICES },
  batchFactor: 0.5,
  limits: LIMITS,
  taskClasses: Object.fromEntries(
    TASK_CLASSES.map((name) => [name, { model: HAIKU, effort: name === 'hint' ? 'low' : 'medium', maxTokens: MAX_TOKENS }]),
  ) as ModelSettings['taskClasses'],
  ...patch,
});

const asAdmin = (data: unknown): AdminRequest => ({ auth: { uid: ADMIN_UID, token: { admin: true } }, data });

let app: App;
let db: Firestore;

const setFeatures = (data: unknown) => createAdminHandler(setModelFeaturesAction, { db })(asAdmin(data));
const setModel = (data: unknown) => createAdminHandler(setTaskModelAction, { db })(asAdmin(data));
const entries = async (): Promise<Record<string, unknown>[]> => (await db.collection('auditLog').get()).docs.map((doc) => doc.data());
const configData = async () => (await db.doc(platformConfigPath()).get()).data();

const hint = {
  taskClass: 'hint',
  input: { safeParse: (data) => ({ success: true, data: data as { text: string } }) },
  output: { safeParse: (data) => ({ success: true, data: data as { hint: string } }) },
  format: { type: 'json_schema' as const, schema: { type: 'object' } },
  promptVersion: 1,
  request: async ({ text }) => ({ system: 'Describe the answer.', messages: [{ role: 'user', content: text }] }),
} satisfies TaskClassDefinition<{ text: string }, { hint: string }>;

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'model-controls');
  db = getFirestore(app);
});

beforeEach(async () => {
  await db.recursiveDelete(db.collection('auditLog'));
  await db.recursiveDelete(db.collection('usage'));
  await db.doc(platformConfigPath()).delete();
  await db.recursiveDelete(db.doc(platformUsagePath()));
});

afterAll(async () => {
  await db.recursiveDelete(db.collection('auditLog'));
  await db.recursiveDelete(db.collection('usage'));
  await db.doc(platformConfigPath()).delete();
  await db.recursiveDelete(db.doc(platformUsagePath()));
  await deleteApp(app);
});

describe('setModelFeatures', () => {
  test('writes the switch and one audit entry and keeps the other fields', async () => {
    await db.doc(platformConfigPath()).set(config({ switches: { registration: 'open' } }));
    await setFeatures({ state: 'off' });
    expect(await configData()).toMatchObject({ switches: { registration: 'open', modelFeatures: 'off' }, prices: { [HAIKU]: PRICES } });
    const written = await entries();
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ action: 'setModelFeatures', actor: 'admin', actorUid: ADMIN_UID, details: { state: 'off' }, result: 'ok' });
  });

  test('turns the switch back on', async () => {
    await setFeatures({ state: 'off' });
    await setFeatures({ state: 'on' });
    expect(await configData()).toMatchObject({ switches: { modelFeatures: 'on' } });
  });

  test('refuses an unknown state and writes nothing', async () => {
    await expect(setFeatures({ state: 'paused' })).rejects.toMatchObject({ code: 'invalid-argument' });
    expect(await entries()).toStrictEqual([]);
    expect((await db.doc(platformConfigPath()).get()).exists).toBe(false);
  });
});

describe('setTaskModel', () => {
  test('changes only the model of the class and writes one audit entry', async () => {
    const before = config();
    await db.doc(platformConfigPath()).set(before);
    await setModel({ taskClass: 'hint', model: OPUS });
    const after = (await configData()) as ModelSettings;
    expect(after.taskClasses.hint).toStrictEqual({ model: OPUS, effort: 'low', maxTokens: MAX_TOKENS });
    expect(after.taskClasses.check).toStrictEqual(before.taskClasses.check);
    expect(after.taskClasses.lesson).toStrictEqual(before.taskClasses.lesson);
    expect(after.prices).toStrictEqual(before.prices);
    const written = await entries();
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({
      action: 'setTaskModel',
      actor: 'admin',
      actorUid: ADMIN_UID,
      details: { taskClass: 'hint', model: OPUS },
      result: 'ok',
    });
  });

  test('changes the lesson class too', async () => {
    await db.doc(platformConfigPath()).set(config());
    await setModel({ taskClass: 'lesson', model: OPUS });
    expect(((await configData()) as ModelSettings).taskClasses.lesson.model).toBe(OPUS);
  });

  test.each([
    ['a model outside the allowlist', { taskClass: 'hint', model: 'claude-unknown-1' }, config(), 'invalid-argument', 'MODEL_NOT_ALLOWED'],
    ['an allowlisted model without prices', { taskClass: 'hint', model: UNPRICED }, config(), 'failed-precondition', 'NO_MODEL_PRICES'],
    ['a config without model settings', { taskClass: 'hint', model: OPUS }, { serviceState: 'normal' }, 'failed-precondition', 'NO_MODEL_SETTINGS'],
    ['an unknown class', { taskClass: 'translate', model: OPUS }, config(), 'invalid-argument', 'INVALID_PAYLOAD'],
  ])('refuses %s and writes nothing', async (_name, input, seeded, code, message) => {
    await db.doc(platformConfigPath()).set(seeded);
    await expect(setModel(input)).rejects.toMatchObject({ code, message });
    expect(await configData()).toStrictEqual(seeded);
    expect(await entries()).toStrictEqual([]);
  });

  test('the next call of the class sends the new model to the client', async () => {
    await db.doc(platformConfigPath()).set(config());
    const stream = vi.fn((_params: unknown) => ({
      finalMessage: async () => ({
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        content: [{ type: 'text', text: JSON.stringify({ hint: 'a word for a bird' }) }],
        stop_reason: 'end_turn',
        stop_details: null,
        usage: { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
      }),
      on: () => undefined,
      currentMessage: undefined,
    }));
    const countTokens = vi.fn(async () => ({ input_tokens: 100 }));
    const call = modelCall(hint, {
      db,
      messages: () => ({ stream, countTokens }) as unknown as MessagesApi,
      allowlist: [HAIKU, OPUS],
      timeoutMs: 300_000,
      creationTime: async () => Date.now() - 86_400_000,
    });
    await call(LEARNER, { text: 'bird' });
    expect(stream.mock.calls[0]?.[0]).toMatchObject({ model: HAIKU });
    await setModel({ taskClass: 'hint', model: OPUS });
    await call(LEARNER, { text: 'bird' });
    expect(stream.mock.calls[1]?.[0]).toMatchObject({ model: OPUS });
  });
});
