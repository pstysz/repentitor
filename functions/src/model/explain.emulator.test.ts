import { lessonDocSchema } from '@repentitor/core/store/lesson';
import { lessonPath, platformConfigPath, platformUsagePath, wordPagePath } from '@repentitor/core/store/paths';
import { type Limits, type ModelSettings, TASK_CLASSES } from '@repentitor/core/store/platform-config';
import { wordPageSchema } from '@repentitor/core/store/words';
import type { MessagesApi } from '@repentitor/pipeline/client';
import { type Explanation, explanationSchema } from '@repentitor/pipeline/tasks/explain';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import lessonSeed from '../../../seed/L01.json' with { type: 'json' };
import { modelCall } from './call.ts';
import { explainDefinition } from './explain.ts';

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
const OTHER = 'learner-2';
const MODEL = 'claude-haiku-5-5';
const PRICES = { input: 1, output: 5, cacheWrite5m: 1.25, cacheRead: 0.1 };
const USAGE = {
  input_tokens: 1000,
  output_tokens: 200,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 0,
  output_tokens_details: { thinking_tokens: 50 },
};
const SEEDED = Timestamp.fromMillis(1000);
const FIRST: Explanation = { memo: 'first memo', compare: 'first compare', examples: ['one', 'two', 'three'] };
const SECOND: Explanation = { memo: 'second memo', compare: 'second compare', examples: ['four', 'five', 'six'] };
const SIBLING = { memo: 'sibling memo', compare: 'sibling compare', examples: ['a', 'b', 'c'] };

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

const message = (answer: Explanation) => ({
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  content: [{ type: 'text', text: JSON.stringify(answer) }],
  stop_reason: 'end_turn',
  stop_details: null,
  usage: USAGE,
});

const harness = (...answers: Explanation[]) => {
  const queue = [...answers];
  const countTokens = vi.fn(async (_params: unknown) => ({ input_tokens: 1234 }));
  const stream = vi.fn((_params: unknown, _options?: unknown) => {
    const answer = queue.shift() ?? FIRST;
    return { finalMessage: async () => message(answer), on: () => undefined, currentMessage: undefined };
  });
  const handler = modelCall(explainDefinition, {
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

const entry = { prompt: 'NATIVE: She works in an office.', answer: 'She works in an office.', note: 'Add -s.' };
const profile = { nativeLanguage: 'pl', level: 'B1' };
const request = (key: string, page: string | null = null, previous: Explanation | null = null) => ({
  target: { key, page },
  entry,
  profile,
  previous,
});

const lessonDoc = () => ({
  ...structuredClone(lessonSeed),
  id: 'L03',
  number: 3,
  updatedAt: SEEDED,
  explanations: { items: { sib: SIBLING }, exercises: { sib: SIBLING } },
});

const wordDoc = () => ({
  schemaVersion: 1,
  updatedAt: SEEDED,
  words: {},
  items: {},
  explanations: { sib: SIBLING },
});

const read = async (path: string) => (await db.doc(path).get()).data();
const millis = (value: unknown): number => (value instanceof Timestamp ? value.toMillis() : Number.NaN);

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'explain-callable');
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
  for (const uid of [UID, OTHER]) {
    await db.doc(lessonPath(uid, 'L03')).set(lessonDoc());
    await db.doc(wordPagePath(uid, '2026-11')).set(wordDoc());
  }
});

describe('the explain callable on the emulator', () => {
  test('returns a schema-valid answer', async () => {
    const answer = await harness(FIRST).handler(UID, request('L03:abc'));
    expect(explanationSchema.safeParse(answer).success).toBe(true);
  });

  test.each(['maintenance', 'hardStop'])('maintenance and hardStop refuse with unavailable: %s', async (state) => {
    await setConfig(state);
    const h = harness(FIRST);
    await expect(h.handler(UID, request('L03:abc'))).rejects.toMatchObject({ code: 'unavailable' });
    expect(h.countTokens).not.toHaveBeenCalled();
    expect(h.stream).not.toHaveBeenCalled();
    expect(await read(lessonPath(UID, 'L03'))).toEqual(lessonDoc());
  });

  test('writes an item explanation by field path and sets updatedAt', async () => {
    await harness(FIRST).handler(UID, request('L03:abc'));
    const stored = await read(lessonPath(UID, 'L03'));
    expect(stored).toEqual({
      ...lessonDoc(),
      updatedAt: expect.any(Timestamp),
      explanations: { items: { sib: SIBLING, abc: FIRST }, exercises: { sib: SIBLING } },
    });
    expect(millis(stored?.updatedAt)).toBeGreaterThan(SEEDED.toMillis());
    expect(lessonDocSchema.safeParse(stored).success).toBe(true);
  });

  test('writes an exercise explanation', async () => {
    await harness(FIRST).handler(UID, request('L03:ex:abc'));
    const stored = await read(lessonPath(UID, 'L03'));
    expect(stored?.explanations).toEqual({ items: { sib: SIBLING }, exercises: { sib: SIBLING, abc: FIRST } });
    expect(lessonDocSchema.safeParse(stored).success).toBe(true);
  });

  test('writes an own word explanation into the word page', async () => {
    await harness(FIRST).handler(UID, request('own:abc', '2026-11'));
    const stored = await read(wordPagePath(UID, '2026-11'));
    expect(stored?.explanations).toEqual({ sib: SIBLING, abc: FIRST });
    expect(stored?.words).toEqual({});
    expect(millis(stored?.updatedAt)).toBeGreaterThan(SEEDED.toMillis());
    expect(wordPageSchema.safeParse(stored).success).toBe(true);
  });

  test('explain once more sends the previous explanation and replaces it', async () => {
    const h = harness(FIRST, SECOND);
    await h.handler(UID, request('L03:abc'));
    await h.handler(UID, request('L03:abc', null, FIRST));
    expect(JSON.stringify(h.stream.mock.calls[0]?.[0])).not.toContain(FIRST.memo);
    expect(JSON.stringify(h.stream.mock.calls[1]?.[0])).toContain(FIRST.memo);
    expect((await read(lessonPath(UID, 'L03')))?.explanations).toEqual({ items: { sib: SIBLING, abc: SECOND }, exercises: { sib: SIBLING } });
  });

  test('a missing document fails with not-found and creates nothing', async () => {
    const h = harness(FIRST);
    await expect(h.handler(UID, request('L09:abc'))).rejects.toMatchObject({ code: 'not-found', message: 'NOT_FOUND' });
    expect((await db.doc(lessonPath(UID, 'L09')).get()).exists).toBe(false);
    await expect(h.handler(UID, request('own:abc', '2026-10'))).rejects.toMatchObject({ code: 'not-found', message: 'NOT_FOUND' });
    expect((await db.doc(wordPagePath(UID, '2026-10')).get()).exists).toBe(false);
  });

  test.each([
    ['a path-like lesson entry', request('L03:../x')],
    ['a dotted own word', request('own:a.b', '2026-11')],
    ['an own word with an invalid page', request('own:abc', '2026-13')],
    ['an own word without a page', request('own:abc')],
    ['a lesson entry with a page', request('L03:abc', '2026-11')],
    ['a slash in the page', request('own:abc', '2026-11/../x')],
  ])('a path-like target refuses with invalid-argument: %s', async (_name, input) => {
    const h = harness(FIRST);
    await expect(h.handler(UID, input)).rejects.toMatchObject({ code: 'invalid-argument', message: 'INVALID_INPUT' });
    expect(h.countTokens).not.toHaveBeenCalled();
    expect(h.stream).not.toHaveBeenCalled();
  });

  test("writes only under the caller's uid", async () => {
    await harness(FIRST).handler(UID, request('L03:abc'));
    await harness(SECOND).handler(UID, request('own:abc', '2026-11'));
    expect(await read(lessonPath(OTHER, 'L03'))).toEqual(lessonDoc());
    expect(await read(wordPagePath(OTHER, '2026-11'))).toEqual(wordDoc());
  });
});
