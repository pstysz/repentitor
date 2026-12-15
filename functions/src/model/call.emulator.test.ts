import { clientErrorSchema, FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import { platformConfigPath, platformUsagePath, usagePath } from '@repentitor/core/store/paths';
import { type Limits, type ModelSettings, TASK_CLASSES } from '@repentitor/core/store/platform-config';
import type { LearnerUsage, PlatformUsage } from '@repentitor/core/store/usage';
import { createSdk, type MessagesApi } from '@repentitor/pipeline/client';
import { cost, maxCost } from '@repentitor/pipeline/cost';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore } from 'firebase-admin/firestore';
import type { LogEntry } from 'firebase-functions/logger';
import type { Expression } from 'firebase-functions/params';
import { type CallableOptions, HttpsError, onCall } from 'firebase-functions/v2/https';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { type ModelCallDeps, modelCall, modelCallable, type TaskClassDefinition } from './call.ts';
import { firestoreGuard } from './guard.ts';

vi.mock('firebase-functions/v2/https', async (importOriginal) => {
  const original = await importOriginal<typeof import('firebase-functions/v2/https')>();
  return { ...original, onCall: vi.fn(original.onCall) };
});

vi.mock('@repentitor/pipeline/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('@repentitor/pipeline/client')>();
  return { ...original, createSdk: vi.fn(original.createSdk) };
});

vi.mock('firebase-admin/firestore', async (importOriginal) => {
  const original = await importOriginal<typeof import('firebase-admin/firestore')>();
  return { ...original, getFirestore: vi.fn(original.getFirestore) };
});

const MINUTE = 60_000;
const DAY = 86_400_000;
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
const CREATED = T - DAY;
const WEEK_ONE_END = CREATED + 7 * DAY;
const UID = 'learner-1';
const MODEL = 'claude-haiku-5-5';
const PRICES = { input: 1, output: 5, cacheWrite5m: 1.25, cacheRead: 0.1 };
const MAX_TOKENS = 2048;
const PROMPT_TOKENS = 1234;
const USAGE = {
  input_tokens: 1000,
  output_tokens: 200,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 0,
  output_tokens_details: { thinking_tokens: 50 },
};
const ACTUAL = cost(PRICES, { inputTokens: 1000, outputTokens: 200, cacheWriteTokens: 0, cacheReadTokens: 0 });
const RESERVED = maxCost(PRICES, PROMPT_TOKENS, MAX_TOKENS);
const FORMAT = { type: 'json_schema' as const, schema: { type: 'object' } };

let app: App;
let db: Firestore;
let clock: number;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const hint = {
  taskClass: 'hint',
  input: {
    safeParse: (data) =>
      isRecord(data) && typeof data.text === 'string' && data.text.length <= 200 ? { success: true, data: { text: data.text } } : { success: false },
  },
  output: {
    safeParse: (data) => (isRecord(data) && typeof data.hint === 'string' ? { success: true, data: { hint: data.hint } } : { success: false }),
  },
  format: FORMAT,
  promptVersion: 1,
  request: async ({ text }) => ({ system: 'Describe the answer.', messages: [{ role: 'user', content: text }] }),
} satisfies TaskClassDefinition<{ text: string }, { hint: string }>;

const settings = (patch: Partial<ModelSettings> = {}, model = MODEL): ModelSettings => ({
  prices: { [MODEL]: PRICES },
  batchFactor: 0.5,
  limits: LIMITS,
  taskClasses: Object.fromEntries(
    TASK_CLASSES.map((name) => [name, { model, effort: 'low', maxTokens: MAX_TOKENS }]),
  ) as ModelSettings['taskClasses'],
  ...patch,
});

const setConfig = (serviceState: string, values: ModelSettings = settings()) => db.doc(platformConfigPath()).set({ serviceState, ...values });

const message = (patch: Record<string, unknown> = {}) => ({
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  content: [{ type: 'text', text: JSON.stringify({ hint: 'a word for a bird' }) }],
  stop_reason: 'end_turn',
  stop_details: null,
  usage: USAGE,
  ...patch,
});

type StreamStub = { finalMessage?: (signal: AbortSignal | undefined) => Promise<unknown>; current?: unknown };

const harness = (deps: Partial<ModelCallDeps> = {}) => {
  const entries: LogEntry[] = [];
  const streams: StreamStub[] = [];
  const countTokens = vi.fn(async (_params: unknown) => ({ input_tokens: PROMPT_TOKENS }));
  const stream = vi.fn((_params: unknown, options?: { signal?: AbortSignal }) => {
    const stub = streams.shift() ?? {};
    return {
      finalMessage: () => (stub.finalMessage ?? (async () => message()))(options?.signal),
      on: () => undefined,
      get currentMessage() {
        return stub.current;
      },
    };
  });
  const call = <I, O>(definition: TaskClassDefinition<I, O>) =>
    modelCall(definition, {
      db,
      messages: () => ({ stream, countTokens }) as unknown as MessagesApi,
      allowlist: [MODEL],
      timeoutMs: 300_000,
      now: () => clock,
      creationTime: async () => CREATED,
      write: (entry) => entries.push(entry),
      ...deps,
    });
  return { handler: call(hint), call, entries, streams, countTokens, stream };
};

const learnerDoc = (current: Partial<LearnerUsage['current']> = {}): LearnerUsage => ({
  weekOneEnd: WEEK_ONE_END,
  current: {
    day: '2026-11-30',
    requests: 0,
    month: '2026-11',
    cost: 0,
    weekOneCost: 0,
    minute: Math.floor(T / MINUTE),
    burst: 0,
    reservations: {},
    ...current,
  },
});

const platformDoc = (current: Partial<PlatformUsage['current']> = {}): PlatformUsage => ({
  current: { month: '2026-11', cost: 0, reservations: {}, ...current },
});

const read = async (path: string) => (await db.doc(path).get()).data();
const learner = async () => (await read(usagePath(UID))) as LearnerUsage | undefined;
const platform = async () => (await read(platformUsagePath())) as PlatformUsage | undefined;
const messages = (entries: LogEntry[]) => entries.map((entry) => entry.message);

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'model-call');
  db = getFirestore(app);
});

afterAll(async () => {
  await db.doc(platformConfigPath()).delete();
  await deleteApp(app);
});

afterEach(() => {
  vi.restoreAllMocks();
});

beforeEach(async () => {
  clock = T;
  await db.recursiveDelete(db.collection('usage'));
  await db.recursiveDelete(db.doc(platformUsagePath()));
  await setConfig('normal');
});

describe('modelCallable', () => {
  test('sets the shared options', () => {
    vi.mocked(onCall).mockClear();
    modelCallable(hint);
    const options = vi.mocked(onCall).mock.calls[0]?.[0] as CallableOptions;
    expect(options).toMatchObject({
      region: FUNCTIONS_REGION,
      timeoutSeconds: 300,
      maxInstances: 2,
      enforceAppCheck: true,
      secrets: [expect.objectContaining({ name: 'ANTHROPIC_API_KEY' })],
    });
    expect((options.serviceAccount as Expression<string>).toCEL()).toBe('functions-runtime@{{ params.PROJECT_ID }}.iam.gserviceaccount.com');
  });

  test('the callable keeps one burst count across requests', async () => {
    const h = harness();
    vi.mocked(createSdk).mockReturnValue({ messages: { stream: h.stream, countTokens: h.countTokens } } as unknown as ReturnType<typeof createSdk>);
    vi.mocked(getFirestore).mockReturnValue(db);
    vi.mocked(onCall).mockClear();
    modelCallable(hint);
    const handler = (vi.mocked(onCall).mock.calls[0] as unknown as [unknown, (request: unknown) => Promise<unknown>])[1];
    await db.doc(usagePath(UID)).set(learnerDoc({ requests: 200 }));
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(T);
    try {
      for (let i = 0; i < 12; i++) await handler({ auth: { uid: UID, token: {} }, data: { text: 'bird' } }).catch(() => undefined);
    } finally {
      vi.useRealTimers();
    }
    expect(h.countTokens).toHaveBeenCalledTimes(LIMITS.burstPerMinute);
  });

  test('an admin token passes the learner share through the callable', async () => {
    const h = harness();
    vi.mocked(createSdk).mockReturnValue({ messages: { stream: h.stream, countTokens: h.countTokens } } as unknown as ReturnType<typeof createSdk>);
    vi.mocked(getFirestore).mockReturnValue(db);
    vi.mocked(onCall).mockClear();
    modelCallable(hint);
    const handler = (vi.mocked(onCall).mock.calls[0] as unknown as [unknown, (request: unknown) => Promise<unknown>])[1];
    await db.doc(usagePath(UID)).set(learnerDoc());
    await db.doc(platformUsagePath()).set(platformDoc({ cost: LIMITS.learnerShare }));
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(T);
    let answer: unknown;
    try {
      answer = await handler({ auth: { uid: UID, token: { admin: true } }, data: { text: 'bird' } });
    } finally {
      vi.useRealTimers();
    }
    expect(answer).toEqual({ hint: 'a word for a bird' });
    const spent = (await learner())?.current.cost;
    expect(spent).toBeGreaterThan(0);
    expect((await platform())?.current).toMatchObject({ cost: LIMITS.learnerShare, adminCost: spent });
  });
});

describe('modelCall on the emulator', () => {
  test('the admin skips the in-memory burst check', async () => {
    const h = harness();
    for (let i = 0; i < 12; i++) expect(await h.handler(UID, { text: 'bird' }, true)).toEqual({ hint: 'a word for a bird' });
  });

  test('returns the parsed answer, settles the actual cost and writes one modelCall line', async () => {
    const h = harness();
    expect(await h.handler(UID, { text: 'bird' })).toEqual({ hint: 'a word for a bird' });
    expect((await learner())?.current).toMatchObject({ cost: ACTUAL, reservations: {} });
    expect((await platform())?.current).toMatchObject({ cost: ACTUAL, reservations: {} });
    expect(h.entries).toEqual([
      {
        severity: 'INFO',
        message: 'modelCall',
        uid: UID,
        taskClass: 'hint',
        model: MODEL,
        effort: 'low',
        promptVersion: 1,
        inputTokens: 1000,
        outputTokens: 200,
        thinkingTokens: 50,
        cacheWriteTokens: 0,
        cacheReadTokens: 0,
        durationMs: 0,
        costUsd: ACTUAL,
        result: 'ok',
      },
    ]);
  });

  test('accepts a core zod schema as a parser', async () => {
    const h = harness();
    const handler = h.call({
      ...hint,
      input: clientErrorSchema,
      request: async ({ name }) => ({ system: 'Describe.', messages: [{ role: 'user', content: name }] }),
    });
    expect(await handler(UID, { name: 'TypeError', frames: [], route: '/', version: '1' })).toEqual({ hint: 'a word for a bird' });
  });

  test('sends adaptive thinking, the effort, the format and the max_tokens of the task class', async () => {
    const h = harness();
    await h.handler(UID, { text: 'bird' });
    const params = h.stream.mock.calls[0]?.[0];
    expect(params).toMatchObject({
      model: MODEL,
      thinking: { type: 'adaptive' },
      output_config: { effort: 'low', format: FORMAT },
      max_tokens: MAX_TOKENS,
    });
    expect(params).not.toHaveProperty('fallbacks');
  });

  test.each([
    ['day', () => db.doc(usagePath(UID)).set(learnerDoc({ requests: 200 }))],
    ['month', () => db.doc(usagePath(UID)).set(learnerDoc({ cost: 4 }))],
    ['weekOne', () => db.doc(usagePath(UID)).set(learnerDoc({ weekOneCost: 1 }))],
    ['learnerShare', () => db.doc(platformUsagePath()).set(platformDoc({ cost: 40 }))],
    ['burst', () => db.doc(usagePath(UID)).set(learnerDoc({ burst: 10 }))],
  ])('each limit rejects with resource-exhausted, starts no model call and writes one modelCallRejected line: %s', async (limit, seed) => {
    await seed();
    const h = harness();
    await expect(h.handler(UID, { text: 'bird' })).rejects.toMatchObject({ code: 'resource-exhausted', message: limit, details: { limit } });
    expect(h.countTokens).toHaveBeenCalledTimes(1);
    expect(h.stream).not.toHaveBeenCalled();
    expect(h.entries).toEqual([{ severity: 'WARNING', message: 'modelCallRejected', uid: UID, taskClass: 'hint', reason: limit }]);
  });

  describe('the model features switch', () => {
    const switchOff = () => db.doc(platformConfigPath()).set({ serviceState: 'normal', switches: { modelFeatures: 'off' }, ...settings() });

    test('off rejects a learner call with modelFeatures, starts no model call and writes one modelCallRejected line', async () => {
      await switchOff();
      const h = harness();
      await expect(h.handler(UID, { text: 'bird' })).rejects.toMatchObject({
        code: 'resource-exhausted',
        message: 'modelFeatures',
        details: { limit: 'modelFeatures' },
      });
      expect(h.stream).not.toHaveBeenCalled();
      expect(h.entries).toEqual([{ severity: 'WARNING', message: 'modelCallRejected', uid: UID, taskClass: 'hint', reason: 'modelFeatures' }]);
      expect((await learner())?.current.reservations).toEqual({});
    });

    test('off passes an admin call', async () => {
      await switchOff();
      const h = harness();
      expect(await h.handler(UID, { text: 'bird' }, true)).toEqual({ hint: 'a word for a bird' });
      expect(h.stream).toHaveBeenCalledTimes(1);
    });

    test('on passes a learner call', async () => {
      await db.doc(platformConfigPath()).set({ serviceState: 'normal', switches: { modelFeatures: 'on' }, ...settings() });
      expect(await harness().handler(UID, { text: 'bird' })).toEqual({ hint: 'a word for a bird' });
    });
  });

  test('the burst limit returns a retry time', async () => {
    await db.doc(usagePath(UID)).set(learnerDoc({ burst: 10 }));
    const retryAt = (Math.floor(T / MINUTE) + 1) * MINUTE;
    await expect(harness().handler(UID, { text: 'bird' })).rejects.toMatchObject({ details: { limit: 'burst', retryAt } });
  });

  describe('the in-memory burst check', () => {
    const script = async (h: ReturnType<typeof harness>, calls: number) => {
      const errors: unknown[] = [];
      for (let i = 0; i < calls; i++) errors.push(await h.handler(UID, { text: 'bird' }).catch((caught: unknown) => caught));
      return errors;
    };

    test('a script refused by the guard reaches the token count at most burstPerMinute times a minute', async () => {
      await db.doc(usagePath(UID)).set(learnerDoc({ requests: 200 }));
      const h = harness();
      const errors = await script(h, 12);
      expect(h.countTokens).toHaveBeenCalledTimes(10);
      expect(errors).toEqual(Array(12).fill(expect.objectContaining({ code: 'resource-exhausted' })));
      const reasons = h.entries.map((entry) => entry.reason);
      expect(messages(h.entries)).toEqual(Array(12).fill('modelCallRejected'));
      expect(reasons).toEqual([...Array(10).fill('day'), 'burst', 'burst']);
      const retryAt = (Math.floor(T / MINUTE) + 1) * MINUTE;
      expect(errors[11]).toMatchObject({ message: 'burst', details: { limit: 'burst', retryAt } });
    });

    test('the in-memory count resets in the next minute', async () => {
      await db.doc(usagePath(UID)).set(learnerDoc({ requests: 200 }));
      const h = harness();
      await script(h, 11);
      expect(h.countTokens).toHaveBeenCalledTimes(10);
      clock = T + MINUTE;
      await script(h, 1);
      expect(h.countTokens).toHaveBeenCalledTimes(11);
    });
  });

  test.each(['maintenance', 'hardStop'])('maintenance and hardStop refuse with unavailable: %s', async (state) => {
    await setConfig(state);
    const h = harness();
    await expect(h.handler(UID, { text: 'bird' })).rejects.toMatchObject({ code: 'unavailable', message: 'SERVICE_UNAVAILABLE' });
    expect(h.countTokens).not.toHaveBeenCalled();
    expect(h.stream).not.toHaveBeenCalled();
    expect(h.entries).toEqual([{ severity: 'WARNING', message: 'modelCallRejected', uid: UID, taskClass: 'hint', reason: state }]);
  });

  test('a service state change applies on the next call', async () => {
    const h = harness();
    await h.handler(UID, { text: 'bird' });
    await setConfig('maintenance');
    await expect(h.handler(UID, { text: 'bird' })).rejects.toMatchObject({ code: 'unavailable', message: 'SERVICE_UNAVAILABLE' });
  });

  test('an unreadable platform/config refuses with unavailable', async () => {
    const down = {
      doc: () => ({
        get: async () => {
          throw new Error('down');
        },
      }),
    } as unknown as Firestore;
    const h = harness({ db: down });
    await expect(h.handler(UID, { text: 'bird' })).rejects.toMatchObject({ code: 'unavailable', message: 'SERVICE_UNAVAILABLE' });
    expect(h.countTokens).not.toHaveBeenCalled();
    expect(h.stream).not.toHaveBeenCalled();
    expect(h.entries).toEqual([]);
  });

  test('a model outside the allowlist sends no request', async () => {
    await setConfig('normal', settings({ prices: { [MODEL]: PRICES, 'claude-unknown': PRICES } }, 'claude-unknown'));
    const h = harness();
    const error = await h.handler(UID, { text: 'bird' }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(HttpsError);
    expect((error as Error).message).toContain('claude-unknown');
    expect(h.countTokens).not.toHaveBeenCalled();
    expect(h.stream).not.toHaveBeenCalled();
    expect(h.entries).toEqual([]);
    expect(await learner()).toBeUndefined();
  });

  test('a model with no prices rejects with a plain error and sends no request', async () => {
    await setConfig('normal', settings({ prices: {} }));
    const h = harness();
    const error = await h.handler(UID, { text: 'bird' }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(HttpsError);
    expect((error as Error).message).toContain(MODEL);
    expect(h.countTokens).not.toHaveBeenCalled();
    expect(h.stream).not.toHaveBeenCalled();
    expect(h.entries).toEqual([]);
  });

  test('the configured values override what request returns', async () => {
    const h = harness();
    const handler = h.call({
      ...hint,
      request: async () =>
        ({
          system: 'S',
          messages: [{ role: 'user', content: 'x' }],
          model: 'other',
          effort: 'high',
          maxTokens: 1,
          format: { type: 'json_schema', schema: {} },
        }) as never,
    });
    await handler(UID, { text: 'bird' });
    expect(h.stream.mock.calls[0]?.[0]).toMatchObject({ model: MODEL, max_tokens: MAX_TOKENS, output_config: { effort: 'low', format: FORMAT } });
  });

  const apiLine = {
    message: 'modelCall',
    result: 'api',
    inputTokens: 0,
    outputTokens: 0,
    thinkingTokens: null,
    cacheWriteTokens: 0,
    cacheReadTokens: 0,
    costUsd: 0,
  };

  test('a non-finite maximum cost writes an api line and reserves nothing', async () => {
    await setConfig('normal', settings({ prices: { [MODEL]: { ...PRICES, output: 1e308 } } }));
    const h = harness();
    await expect(h.handler(UID, { text: 'bird' })).rejects.toMatchObject({ code: 'internal', message: 'api' });
    expect(h.stream).not.toHaveBeenCalled();
    expect(h.entries).toEqual([expect.objectContaining(apiLine)]);
    expect(await learner()).toBeUndefined();
  });

  test.each([
    ['refusal', 'refusal'],
    ['max_tokens', 'truncated'],
    ['pause_turn', 'stopped'],
  ])('refusal, truncated and stopped responses are classified before any parse: %s', async (stopReason, failure) => {
    const h = harness();
    h.streams.push({ finalMessage: async () => message({ stop_reason: stopReason }) });
    await expect(h.handler(UID, { text: 'bird' })).rejects.toMatchObject({ code: 'internal', message: failure });
    expect(h.entries).toEqual([expect.objectContaining({ message: 'modelCall', result: failure, costUsd: ACTUAL })]);
    expect((await learner())?.current).toMatchObject({ cost: ACTUAL, reservations: {} });
  });

  test('a failed token count writes an api line and reserves nothing', async () => {
    const h = harness();
    h.countTokens.mockRejectedValueOnce(new Error('overloaded'));
    await expect(h.handler(UID, { text: 'bird' })).rejects.toMatchObject({ code: 'internal', message: 'api' });
    expect(h.stream).not.toHaveBeenCalled();
    expect(h.entries).toEqual([expect.objectContaining(apiLine)]);
    expect(await learner()).toBeUndefined();
  });

  test('a prompt above the priced limit writes an api line and reserves nothing', async () => {
    await setConfig('normal', settings({ prices: { [MODEL]: { ...PRICES, promptTokenLimit: PROMPT_TOKENS - 1 } } }));
    const h = harness();
    await expect(h.handler(UID, { text: 'bird' })).rejects.toMatchObject({ code: 'internal', message: 'api' });
    expect(h.stream).not.toHaveBeenCalled();
    expect(h.entries).toEqual([expect.objectContaining(apiLine)]);
    expect(await learner()).toBeUndefined();
  });

  test('a failed model call settles its actual cost and releases the reservation', async () => {
    const h = harness();
    h.streams.push({
      finalMessage: async () => {
        throw new Error('connection reset');
      },
      current: { usage: { ...USAGE, output_tokens: 3 } },
    });
    await expect(h.handler(UID, { text: 'bird' })).rejects.toMatchObject({ code: 'internal', message: 'api' });
    expect((await learner())?.current).toMatchObject({ cost: RESERVED, reservations: {} });
    expect((await platform())?.current).toMatchObject({ cost: RESERVED, reservations: {} });
    expect((await platform())?.current.hours).toEqual({
      '2026-11-30T09': { cost: RESERVED, adminCost: 0, requests: 1, failed: { api: 1 } },
    });
    expect(h.entries).toEqual([
      expect.objectContaining({ message: 'modelCall', result: 'api', inputTokens: 1000, outputTokens: 3, costUsd: RESERVED }),
    ]);
  });

  test('a failed model call without a response settles 0', async () => {
    const h = harness();
    h.streams.push({
      finalMessage: async () => {
        throw new Error('connection refused');
      },
    });
    await expect(h.handler(UID, { text: 'bird' })).rejects.toMatchObject({ code: 'internal', message: 'api' });
    expect((await learner())?.current).toMatchObject({ cost: 0, reservations: {} });
    expect((await platform())?.current).toMatchObject({ cost: 0, reservations: {} });
    expect(h.entries).toEqual([expect.objectContaining(apiLine)]);
  });

  test.each([
    ['the callable timeout', 15_025, LIMITS.callTimeoutMs],
    ['the config timeout', 300_000, 15_025],
  ])('the abort fires at the timeout minus the settle margin: %s', async (_name, timeoutMs, callTimeoutMs) => {
    await setConfig('normal', settings({ limits: { ...LIMITS, callTimeoutMs } }));
    const timers = vi.spyOn(globalThis, 'setTimeout');
    const h = harness({ timeoutMs });
    h.countTokens.mockImplementationOnce(async () => {
      clock = T + 5000;
      return { input_tokens: PROMPT_TOKENS };
    });
    let aborted: AbortSignal | undefined;
    h.streams.push({
      finalMessage: (signal) =>
        new Promise((_resolve, reject) => {
          aborted = signal;
          signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    });
    await expect(h.handler(UID, { text: 'bird' })).rejects.toMatchObject({ code: 'internal', message: 'api' });
    expect(timers).toHaveBeenCalledWith(expect.any(Function), 25);
    expect(aborted?.aborted).toBe(true);
    expect((await learner())?.current.reservations).toEqual({});
    expect(h.entries).toEqual([expect.objectContaining({ message: 'modelCall', result: 'api', durationMs: 5000 })]);
  });

  test('a response that fails the output schema settles its usage and returns internal with schema', async () => {
    const h = harness();
    h.streams.push({ finalMessage: async () => message({ content: [{ type: 'text', text: '{"answer":"bird"}' }] }) });
    await expect(h.handler(UID, { text: 'bird' })).rejects.toMatchObject({ code: 'internal', message: 'schema' });
    expect((await learner())?.current).toMatchObject({ cost: ACTUAL, reservations: {} });
    expect(h.entries).toEqual([expect.objectContaining({ message: 'modelCall', result: 'schema', costUsd: ACTUAL })]);
  });

  test('runs store with the uid, the parsed input and the answer after the settle', async () => {
    const h = harness();
    const seen: unknown[] = [];
    const handler = h.call({
      ...hint,
      store: async (context) => {
        seen.push({ ...context, usage: (await learner())?.current });
      },
    });
    expect(await handler(UID, { text: 'bird' })).toEqual({ hint: 'a word for a bird' });
    expect(seen).toEqual([
      { db, uid: UID, input: { text: 'bird' }, answer: { hint: 'a word for a bird' }, usage: expect.objectContaining({ cost: ACTUAL }) },
    ]);
  });

  test('finish returns the finished answer and store receives it', async () => {
    const h = harness();
    const store = vi.fn(async () => undefined);
    const handler = h.call({ ...hint, finish: (_input, answer) => ({ ...answer, extra: 1 }), store });
    expect(await handler(UID, { text: 'bird' })).toEqual({ hint: 'a word for a bird', extra: 1 });
    expect(store).toHaveBeenCalledWith(expect.objectContaining({ answer: { hint: 'a word for a bird', extra: 1 } }));
  });

  test('a schema failure skips store', async () => {
    const h = harness();
    const store = vi.fn(async () => undefined);
    h.streams.push({ finalMessage: async () => message({ content: [{ type: 'text', text: '{"answer":"bird"}' }] }) });
    await expect(h.call({ ...hint, store })(UID, { text: 'bird' })).rejects.toMatchObject({ code: 'internal', message: 'schema' });
    expect(store).not.toHaveBeenCalled();
  });

  test('a failed store keeps the settled cost and one modelCall line', async () => {
    const h = harness();
    const failure = new Error('store down');
    const handler = h.call({
      ...hint,
      store: async () => {
        throw failure;
      },
    });
    await expect(handler(UID, { text: 'bird' })).rejects.toBe(failure);
    expect((await learner())?.current).toMatchObject({ cost: ACTUAL, reservations: {} });
    expect(h.entries).toEqual([expect.objectContaining({ message: 'modelCall', result: 'ok', costUsd: ACTUAL })]);
  });

  test('two calls in a row hold distinct reservations', async () => {
    const h = harness();
    const held: string[][] = [];
    const holding = async () => {
      held.push(Object.keys((await learner())?.current.reservations ?? {}));
      return message();
    };
    h.streams.push({ finalMessage: holding }, { finalMessage: holding });
    await h.handler(UID, { text: 'bird' });
    await h.handler(UID, { text: 'bird' });
    expect(held.map((ids) => ids.length)).toEqual([1, 1]);
    expect(held[0]?.[0]).not.toBe(held[1]?.[0]);
  });

  test('a non-finite actual cost throws before the settle, and a later guard check releases the reservation', async () => {
    await setConfig('normal', settings({ prices: { [MODEL]: { ...PRICES, cacheRead: 1e308 } } }));
    const h = harness();
    h.streams.push({ finalMessage: async () => message({ usage: { ...USAGE, cache_read_input_tokens: 100 } }) });
    const error = await h.handler(UID, { text: 'bird' }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(HttpsError);
    expect((error as Error).message).toContain('not finite');
    expect(Object.keys((await learner())?.current.reservations ?? {})).toHaveLength(1);
    expect(h.entries).toEqual([]);
    const later = firestoreGuard({ db, limits: LIMITS, now: () => T + LIMITS.callTimeoutMs, creationTime: async () => CREATED });
    const entries = [{ id: 'later', model: MODEL, batch: false, maxCost: 0.001 }];
    expect(await later.reserve({ learner: UID, budget: 'interactive', entries, counts: { daily: 1, burst: 1 } })).toEqual({ ok: true });
    expect(Object.keys((await learner())?.current.reservations ?? {})).toEqual(['later']);
    expect((await learner())?.current.cost).toBe(0);
  });

  test('a settle that throws still writes one modelCall line with the actual cost', async () => {
    const h = harness();
    h.streams.push({
      finalMessage: async () => {
        await db.doc(usagePath(UID)).set({ invalid: true });
        return message();
      },
    });
    await expect(h.handler(UID, { text: 'bird' })).rejects.toThrow();
    expect(h.entries).toEqual([expect.objectContaining({ message: 'modelCall', result: 'ok', costUsd: ACTUAL })]);
  });

  test('the log lines hold no input or answer text', async () => {
    const h = harness();
    h.streams.push({ finalMessage: async () => message({ content: [{ type: 'text', text: JSON.stringify({ hint: 'secret-answer' }) }] }) });
    await h.handler(UID, { text: 'secret-input' });
    await setConfig('maintenance');
    await h.handler(UID, { text: 'secret-input' }).catch(() => undefined);
    expect(messages(h.entries)).toEqual(['modelCall', 'modelCallRejected']);
    const json = JSON.stringify(h.entries);
    expect(json).not.toContain('secret-input');
    expect(json).not.toContain('secret-answer');
  });

  test('rejects a missing caller and an invalid input without a line', async () => {
    const h = harness();
    await expect(h.handler(undefined, { text: 'bird' })).rejects.toMatchObject({ code: 'unauthenticated', message: 'UNAUTHENTICATED' });
    await expect(h.handler(UID, { text: 'x'.repeat(201) })).rejects.toMatchObject({ code: 'invalid-argument', message: 'INVALID_INPUT' });
    await expect(h.handler(UID, 'bird')).rejects.toMatchObject({ code: 'invalid-argument', message: 'INVALID_INPUT' });
    expect(h.countTokens).not.toHaveBeenCalled();
    expect(h.entries).toEqual([]);
  });
});
