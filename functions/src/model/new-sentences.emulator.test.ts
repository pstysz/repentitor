import { platformConfigPath, platformUsagePath } from '@repentitor/core/store/paths';
import { type Limits, type ModelSettings, TASK_CLASSES } from '@repentitor/core/store/platform-config';
import type { MessagesApi } from '@repentitor/pipeline/client';
import { type Sentences, sentencesSchema } from '@repentitor/pipeline/tasks/sentences';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { modelCall } from './call.ts';
import { newSentencesDefinition } from './new-sentences.ts';

const LIMITS: Limits = {
  dailyRequests: 200,
  monthCost: 4,
  burstPerMinute: 10,
  weekOneCost: 1,
  weekOneDays: 7,
  learnerShare: 40,
  callTimeoutMs: 300_000,
};
const T = Date.parse('2026-11-30T10:15:20+01:00');
const CREATED = T - 86_400_000;
const UID = 'learner-1';
const MODEL = 'claude-haiku-5-5';
const PRICES = { input: 1, output: 5, cacheWrite5m: 1.25, cacheRead: 0.1 };
const USAGE = {
  input_tokens: 1000,
  output_tokens: 200,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 0,
  output_tokens_details: { thinking_tokens: 50 },
};
const ITEM = {
  key: 'L01:a1',
  sentence: 'The ___ sleeps.',
  answer: 'cat',
  accept: [],
  native: 'NATIVE: The cat sleeps.',
  explain: 'NATIVE: A countable noun.',
};
const ANSWER = { items: [ITEM] };

let app: App;
let db: Firestore;

const settings = (): ModelSettings => ({
  prices: { [MODEL]: PRICES },
  batchFactor: 0.5,
  limits: LIMITS,
  taskClasses: Object.fromEntries(
    TASK_CLASSES.map((name) => [name, { model: MODEL, effort: 'low', maxTokens: 2048 }]),
  ) as ModelSettings['taskClasses'],
});

const setConfig = (serviceState: string) => db.doc(platformConfigPath()).set({ serviceState, ...settings() });

const message = (answer: unknown) => ({
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  content: [{ type: 'text', text: JSON.stringify(answer) }],
  stop_reason: 'end_turn',
  stop_details: null,
  usage: USAGE,
});

const harness = (answer: unknown = ANSWER) => {
  const countTokens = vi.fn(async (_params: unknown) => ({ input_tokens: 1234 }));
  const stream = vi.fn((_params: unknown, _options?: unknown) => ({
    finalMessage: async () => message(answer),
    on: () => undefined,
    currentMessage: undefined,
  }));
  const handler = modelCall(newSentencesDefinition, {
    db,
    messages: () => ({ stream, countTokens }) as unknown as MessagesApi,
    allowlist: [MODEL],
    timeoutMs: 300_000,
    now: () => T,
    creationTime: async () => CREATED,
    write: () => undefined,
  });
  return { handler, countTokens, stream };
};

const request = () => ({
  entries: [{ key: 'L01:a1', prompt: 'NATIVE: cat', answer: 'cat', note: '' }],
  profile: { nativeLanguage: 'pl', level: 'B1' },
});

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'new-sentences-callable');
  db = getFirestore(app);
});

afterAll(async () => {
  await db.doc(platformConfigPath()).delete();
  await deleteApp(app);
});

beforeEach(async () => {
  await db.recursiveDelete(db.collection('usage'));
  await db.recursiveDelete(db.doc(platformUsagePath()));
  await db.recursiveDelete(db.collection('learners'));
  await setConfig('normal');
});

describe('the newSentences callable on the emulator', () => {
  test('returns a schema-valid answer', async () => {
    const answer = await harness().handler(UID, request());
    expect(sentencesSchema.safeParse(answer).success).toBe(true);
  });

  test.each(['maintenance', 'hardStop'])('maintenance and hardStop refuse with unavailable: %s', async (state) => {
    await setConfig(state);
    const h = harness();
    await expect(h.handler(UID, request())).rejects.toMatchObject({ code: 'unavailable' });
    expect(h.countTokens).not.toHaveBeenCalled();
    expect(h.stream).not.toHaveBeenCalled();
  });

  test('writes no learner document', async () => {
    const h = harness();
    await h.handler(UID, request());
    const collections = await db.collection('learners').doc(UID).listCollections();
    expect(collections.map((collection) => collection.id)).not.toContain('lessons');
    expect(collections.map((collection) => collection.id)).not.toContain('words');
    expect(JSON.stringify(h.stream.mock.calls[0]?.[0])).not.toContain(UID);
  });

  test('a model item without a blank is dropped and a valid item stays', async () => {
    const dropped = { ...ITEM, key: 'L01:a2', sentence: 'The cat sleeps.' };
    const answer = (await harness({ items: [dropped, ITEM] }).handler(UID, request())) as Sentences;
    expect(answer.items).toEqual([ITEM]);
  });

  test('a model answer with 4 accept values fails with internal schema', async () => {
    const h = harness({ items: [{ ...ITEM, accept: ['a', 'b', 'c', 'd'] }] });
    await expect(h.handler(UID, request())).rejects.toMatchObject({ code: 'internal', message: 'schema' });
  });
});
