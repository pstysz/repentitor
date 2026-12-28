import type { docs_v1 } from '@googleapis/docs';
import { hashSection } from '@repentitor/core/lesson/hash';
import { type Lesson, lessonSchema } from '@repentitor/core/lesson/schema';
import { type Limits, type ModelSettings, TASK_CLASSES } from '@repentitor/core/store/platform-config';
import type { BatchesApi } from '@repentitor/pipeline/batch';
import type { buildParams, CallOutcome, MessagesApi, readUsage } from '@repentitor/pipeline/client';
import type { ActualCost, CostGuard, ReserveCall } from '@repentitor/pipeline/guard';
import type { PipelineSettings } from '@repentitor/pipeline/models';
import type { BatchRecord, SourceState } from '@repentitor/pipeline/run';
import type { LogEntry } from 'firebase-functions/logger';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import lessonSeed from '../../../seed/L01.json' with { type: 'json' };
import type { ReadDoc } from '../grant/read-doc.ts';
import { createSyncRun, type SyncRunDeps } from './run.ts';
import type { Lease, Store } from './write.ts';

type Usage = Parameters<typeof readUsage>[0];
type Message = Extract<CallOutcome, { ok: true }>['message'];
type Params = ReturnType<typeof buildParams>;

const MODEL = 'claude-sonnet-5-5';
const START = Date.parse('2026-12-10T00:30:00+01:00');
const TIMEOUT_MS = 1_800_000;
const MARGIN_MS = 60_000;
const CALL_TIMEOUT_MS = 300_000;
const TASK = { uid: 'learner-1', sourceId: 'source-1', trigger: 'refresh' } as const;
const RUN_ID = 'run-1';
const IDS = { ...TASK, runId: RUN_ID };
const LESSON = lessonSchema.parse(lessonSeed);
const PRICES = { input: 3, output: 15, cacheWrite5m: 3.75, cacheRead: 0.3 };

const SETTINGS: PipelineSettings = {
  allowlist: [MODEL],
  model: MODEL,
  effort: 'medium',
  maxTokens: 32000,
  firstImportSize: 2,
  callTimeoutMs: CALL_TIMEOUT_MS,
  pendingBatchLifetimeMs: 90_000_000,
  resultRetentionMs: 2_505_600_000,
  shortSectionThreshold: 0,
};

const LIMITS: Limits = {
  dailyRequests: 200,
  monthCost: 4,
  burstPerMinute: 10,
  weekOneCost: 1,
  weekOneDays: 7,
  learnerShare: 40,
  callTimeoutMs: CALL_TIMEOUT_MS,
};

const CONFIG: { serviceState: string } & ModelSettings = {
  serviceState: 'normal',
  prices: { [MODEL]: PRICES, 'claude-opus-5-5': PRICES },
  batchFactor: 0.5,
  limits: LIMITS,
  taskClasses: Object.fromEntries(
    TASK_CLASSES.map((name) => [name, { model: MODEL, effort: 'low', maxTokens: 2048 }]),
  ) as ModelSettings['taskClasses'],
};

const LEARNER = { displayName: 'Ada', nativeLanguage: 'pl', level: 'B1', interests: ['music'], openReports: 1, reportSeq: 3 };

const LINES = ['# Lesson 1', 'apple', '# Lesson 2', 'banana', '# Lesson 3', 'cherry'];
const CHANGED = ['# Lesson 1', 'apple', '# Lesson 2', 'blueberry', '# Lesson 3', 'cranberry'];

const documentOf = (lines: string[]): docs_v1.Schema$Document => ({
  title: 'Notes 2026',
  body: {
    content: lines.map((line) => ({
      paragraph: { elements: [{ textRun: { content: `${line}\n`, textStyle: {} } }], paragraphStyle: {} },
    })),
  },
});

const storedState = async (): Promise<SourceState> => {
  const texts = { L01: '# Lesson 1\napple', L02: '# Lesson 2\nbanana', L03: '# Lesson 3\ncherry' };
  const sections: SourceState['sections'] = {};
  for (const [id, text] of Object.entries(texts)) sections[id] = { hash: await hashSection(text) };
  return { sections };
};

const usage = (): Usage => ({
  cache_creation: null,
  cache_creation_input_tokens: 2000,
  cache_read_input_tokens: 3000,
  inference_geo: null,
  input_tokens: 10,
  output_tokens: 500,
  output_tokens_details: { thinking_tokens: 300 },
  server_tool_use: null,
  service_tier: 'standard',
  speed: null,
});

const message = (): Message =>
  ({
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    content: [{ type: 'text', text: JSON.stringify(lessonSeed) }],
    stop_reason: 'end_turn',
    stop_details: null,
    usage: usage(),
  }) as unknown as Message;

const succeeded = (custom_id: string) => ({ custom_id, result: { type: 'succeeded', message: message() } });

type Options = {
  lease?: Lease;
  read?: ReadDoc | (() => Promise<ReadDoc>);
  learner?: unknown;
  sourceExists?: boolean;
  config?: unknown;
  admin?: boolean;
  others?: SourceState['sections'][];
  stored?: Record<string, Lesson>;
  storedHashes?: Record<string, string>;
  statuses?: ('in_progress' | 'ended')[];
  refuse?: boolean;
  limit?: string;
  reserveError?: Error;
  settleError?: Error;
  retrieveError?: Error;
  onStream?: () => void;
  finish?: Awaited<ReturnType<Store['finish']>>;
  failed?: Awaited<ReturnType<Store['fail']>>;
};

const harness = async (options: Options = {}) => {
  const state = await storedState();
  const lease: Lease = options.lease ?? { kind: 'taken', docId: 'doc-1', state };
  const writes: LogEntry[] = [];
  const store = {
    takeLease: vi.fn(async (_at: number, _timeoutMs: number) => lease),
    otherSources: vi.fn(async () => options.others ?? []),
    storedLessons: vi.fn(async (ids: readonly string[]) => {
      const stored = options.stored ?? { L02: LESSON, L03: LESSON };
      return new Map(
        ids.flatMap((id) => {
          const hash = options.storedHashes?.[id];
          return stored[id] === undefined ? [] : [[id, { lesson: stored[id], ...(hash === undefined ? {} : { hash }) }] as const];
        }),
      );
    }),
    save: vi.fn(async (_state: SourceState) => undefined),
    finish: vi.fn(async (input: Parameters<Store['finish']>[0]) => options.finish ?? { result: input.outcome.result, taken: [] }),
    fail: vi.fn(async (_cause: Parameters<Store['fail']>[0], _status?: number) => options.failed ?? { failedRuns: 1, pausedNow: false }),
  } satisfies Store;
  const reserves: ReserveCall[] = [];
  const settles: ActualCost[][] = [];
  const settle = vi.fn(async ({ costs }: Parameters<CostGuard['settle']>[0]) => {
    if (options.settleError !== undefined) throw options.settleError;
    settles.push([...costs]);
  });
  const guard: CostGuard = {
    callTimeoutMs: CALL_TIMEOUT_MS,
    reserve: async (call) => {
      if (options.reserveError !== undefined) throw options.reserveError;
      reserves.push(call);
      if (options.refuse !== true) return { ok: true };
      return { ok: false, remaining: 0.5, ...(options.limit === undefined ? {} : { limit: options.limit }) };
    },
    settle,
  };
  const streams: Params[] = [];
  const messages = {
    countTokens: vi.fn(async () => ({ input_tokens: 1234 })),
    stream: vi.fn((params: Params) => {
      streams.push(params);
      options.onStream?.();
      return { finalMessage: async () => message(), on: () => undefined, currentMessage: undefined };
    }),
  } as unknown as MessagesApi;
  const statuses = [...(options.statuses ?? [])];
  let submitted: string[] = [];
  const batches = {
    create: vi.fn(async (body: { requests: { custom_id: string }[] }) => {
      submitted = body.requests.map(({ custom_id }) => custom_id);
      return { id: 'msgbatch_1' };
    }),
    retrieve: vi.fn(async (_batchId: string) => {
      if (options.retrieveError !== undefined) throw options.retrieveError;
      const status = statuses.shift() ?? 'in_progress';
      return {
        id: 'msgbatch_1',
        processing_status: status,
        created_at: '2026-12-10T00:30:00+01:00',
        ended_at: status === 'ended' ? '2026-12-10T00:42:00+01:00' : null,
      };
    }),
    results: vi.fn(async () =>
      (async function* () {
        yield* submitted.map(succeeded);
      })(),
    ),
  };
  const read = options.read ?? { document: documentOf(CHANGED) };
  const guardOptions: { limits: Limits; admin: boolean }[] = [];
  const wait = vi.fn(async (ms: number) => {
    vi.setSystemTime(Date.now() + ms);
  });
  const level = vi.fn(async (_call: Parameters<SyncRunDeps['level']>[0]) => undefined);
  const count = vi.fn(async (_counters: Parameters<SyncRunDeps['count']>[0]) => undefined);
  const deps: SyncRunDeps = {
    store: vi.fn(() => store),
    learner: async () => ('learner' in options ? options.learner : LEARNER),
    sourceExists: async () => options.sourceExists ?? true,
    config: async () => ('config' in options ? options.config : CONFIG),
    timezone: async () => 'Europe/Berlin',
    isAdmin: async () => options.admin ?? false,
    readDoc: vi.fn(typeof read === 'function' ? read : async () => read),
    guard: (chosen) => {
      guardOptions.push(chosen);
      return guard;
    },
    messages: () => messages,
    batches: () => {
      const record = lease.kind === 'taken' ? lease.state.batch : lease.kind === 'paused' ? lease.batch : undefined;
      submitted = Object.keys(record?.sections ?? {});
      return batches as unknown as BatchesApi;
    },
    settings: SETTINGS,
    prompt: { version: 5, body: 'Build the lesson.' },
    timeoutMs: TIMEOUT_MS,
    marginMs: MARGIN_MS,
    now: () => Date.now(),
    wait,
    newRunId: () => RUN_ID,
    level,
    write: (entry) => {
      writes.push(entry);
    },
    count,
  };
  const lines = (name: string) => writes.filter((entry) => entry.message === name);
  return { deps, store, level, count, guardOptions, reserves, settle, settles, streams, batches, wait, lines, writes, run: createSyncRun(deps) };
};

const recordOf = (patch: Partial<BatchRecord> = {}): BatchRecord => ({
  runId: 'run-0',
  model: 'claude-opus-5-5',
  promptVersion: 4,
  submittedAt: new Date(START).toISOString(),
  sections: { L02: { hash: 'h2', fields: { id: 'L02', kind: 'lesson', number: 2, title: 'Lesson 2', order: 2 }, change: 'changed' } },
  ...patch,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(START);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('payload and exits', () => {
  test('an invalid payload writes one syncError line without ids and ends', async () => {
    const h = await harness();
    await h.run({ ...TASK, trigger: 'manual' });
    expect(h.writes).toHaveLength(1);
    expect(h.writes[0]).toMatchObject({ severity: 'ERROR', message: 'syncError' });
    expect(Object.keys(h.writes[0] ?? {})).not.toContain('uid');
    expect(h.deps.store).not.toHaveBeenCalled();
  });

  test.each([
    ['noLearner', { learner: undefined }],
    ['noSource', { sourceExists: false }],
    ['serviceState', { config: { ...CONFIG, serviceState: 'maintenance' } }],
    ['leased', { lease: { kind: 'leased' } }],
    ['paused', { lease: { kind: 'paused' } }],
    ['deferred', { lease: { kind: 'deferred' } }],
    ['noSource', { lease: { kind: 'noSource' } }],
  ] as const)('exits with %s and reads no Doc and no stored lesson', async (reason, options) => {
    const h = await harness(options);
    await h.run(TASK);
    expect(h.writes).toStrictEqual([{ severity: 'INFO', message: 'syncSkipped', ...TASK, reason }]);
    expect(h.deps.readDoc).not.toHaveBeenCalled();
    expect(h.store.storedLessons).not.toHaveBeenCalled();
    expect(h.store.fail).not.toHaveBeenCalled();
  });

  test('the lease uses the run start and the task timeout', async () => {
    const h = await harness({ read: { document: documentOf(LINES) } });
    await h.run(TASK);
    expect(h.deps.store).toHaveBeenCalledWith(IDS);
    expect(h.store.takeLease).toHaveBeenCalledWith(START, TIMEOUT_MS);
  });
});

describe('Doc read', () => {
  test.each([
    ['readError', { status: 403 }, 403],
    ['emptyBody', { document: documentOf([' ']) }, undefined],
    ['noSections', { document: documentOf(['just text']) }, undefined],
  ] as const)('%s records failed with its cause and writes one syncDocFailed line', async (cause, read, status) => {
    const h = await harness({ read });
    await h.run(TASK);
    expect(h.store.fail).toHaveBeenCalledExactlyOnceWith(cause, status);
    expect(h.lines('syncDocFailed')).toStrictEqual([
      { severity: 'WARNING', message: 'syncDocFailed', ...IDS, case: cause, ...(status === undefined ? {} : { status }) },
    ]);
    expect(h.lines('syncRun')).toMatchObject([{ result: 'failed', cause, sent: [], batch: 'none' }]);
    expect(h.store.finish).not.toHaveBeenCalled();
  });

  test('duplicateHeadings records failed and writes no syncDocFailed line', async () => {
    const h = await harness({ read: { document: documentOf(['# Lesson 1', 'a', '# Lesson 1', 'b']) } });
    await h.run(TASK);
    expect(h.store.fail).toHaveBeenCalledExactlyOnceWith('duplicateHeadings', undefined);
    expect(h.lines('syncDocFailed')).toStrictEqual([]);
    expect(h.lines('syncRun')).toMatchObject([{ result: 'failed', cause: 'duplicateHeadings' }]);
  });

  test('a source without a docId records readError without a status and reads no Doc', async () => {
    const h = await harness({ lease: { kind: 'taken', docId: undefined, state: await storedState() } });
    await h.run(TASK);
    expect(h.deps.readDoc).not.toHaveBeenCalled();
    expect(h.store.fail).toHaveBeenCalledExactlyOnceWith('readError', undefined);
    expect(h.lines('syncDocFailed')).toStrictEqual([{ severity: 'WARNING', message: 'syncDocFailed', ...IDS, case: 'readError' }]);
  });

  test('a failed Doc read with a lesson model outside the allowlist records the Doc failure', async () => {
    const lesson = { model: 'claude-opus-5-5', effort: 'low', maxTokens: 2048 };
    const config = { ...CONFIG, taskClasses: { ...CONFIG.taskClasses, lesson } };
    const h = await harness({ config, read: { status: 403 } });
    await h.run(TASK);
    expect(h.store.fail).toHaveBeenCalledExactlyOnceWith('readError', 403);
    expect(h.lines('syncDocFailed')).toHaveLength(1);
    expect(h.lines('syncError')).toStrictEqual([]);
  });

  test('a lost lease at the failure write writes no syncRun line and no syncPaused line', async () => {
    const h = await harness({ read: { status: 404 }, failed: false });
    await h.run(TASK);
    expect(h.lines('syncDocFailed')).toHaveLength(1);
    expect(h.lines('syncRun')).toStrictEqual([]);
    expect(h.lines('syncPaused')).toStrictEqual([]);
  });

  test('a counted failure that reaches the limit writes one syncPaused line', async () => {
    const h = await harness({ read: { status: 404 }, failed: { failedRuns: 3, pausedNow: true } });
    await h.run(TASK);
    expect(h.lines('syncPaused')).toStrictEqual([
      { severity: 'WARNING', message: 'syncPaused', uid: TASK.uid, sourceId: TASK.sourceId, failedRuns: 3 },
    ]);
  });

  test('a counted failure below the limit writes no syncPaused line', async () => {
    const h = await harness({ read: { status: 404 }, failed: { failedRuns: 2, pausedNow: false } });
    await h.run(TASK);
    expect(h.lines('syncPaused')).toStrictEqual([]);
  });
});

describe('a thrown error', () => {
  test('after the lease records failed with error, writes one syncError line without the message and resolves', async () => {
    const h = await harness({
      read: async () => {
        throw new TypeError('Anna wrote secret text');
      },
    });
    await expect(h.run(TASK)).resolves.toBeUndefined();
    expect(h.store.fail).toHaveBeenCalledExactlyOnceWith('error', undefined);
    const errors = h.lines('syncError');
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ ...IDS, errorName: 'TypeError' });
    expect(JSON.stringify(h.writes)).not.toContain('secret text');
    expect(h.lines('syncRun')).toStrictEqual([]);
  });

  test('a thrown error that reaches the limit writes one syncPaused line', async () => {
    const h = await harness({
      read: async () => {
        throw new Error('read');
      },
      failed: { failedRuns: 3, pausedNow: true },
    });
    await h.run(TASK);
    expect(h.lines('syncPaused')).toMatchObject([{ uid: TASK.uid, sourceId: TASK.sourceId, failedRuns: 3 }]);
    expect(h.lines('syncError')).toHaveLength(1);
  });

  test('before the lease writes one syncError line and no failure record', async () => {
    const h = await harness();
    h.deps.learner = async () => {
      throw new Error('unavailable');
    };
    await expect(createSyncRun(h.deps)(TASK)).resolves.toBeUndefined();
    expect(h.lines('syncError')).toHaveLength(1);
    expect(h.store.fail).not.toHaveBeenCalled();
  });

  test('a failing failure record still writes the syncError line and resolves', async () => {
    const h = await harness({
      read: async () => {
        throw new Error('read');
      },
    });
    h.store.fail.mockRejectedValueOnce(new Error('write'));
    await expect(h.run(TASK)).resolves.toBeUndefined();
    expect(h.lines('syncError')).toHaveLength(1);
  });

  test('a throw of the save port records failed with error', async () => {
    const stale = recordOf({ submittedAt: new Date(START - SETTINGS.pendingBatchLifetimeMs - 1).toISOString() });
    const h = await harness({ lease: { kind: 'taken', docId: 'doc-1', state: { ...(await storedState()), batch: stale } } });
    h.store.save.mockRejectedValueOnce(new Error('the source holds no lease'));
    await h.run({ ...TASK, trigger: 'schedule' });
    expect(h.store.fail).toHaveBeenCalledExactlyOnceWith('error', undefined);
    expect(h.store.finish).not.toHaveBeenCalled();
  });
});

describe('a batch record on an exit before the batch step', () => {
  const BATCH_COST = ((10 * 3 + 500 * 15 + 2000 * 3.75 + 3000 * 0.3) / 1e6) * 0.5;
  const COLLECTED = [[{ id: 'run-0-L02', actual: BATCH_COST, result: expect.any(String) }]];
  const RELEASED = [[{ id: 'run-0-L02', actual: 0 }]];
  const SCHEDULE = { ...TASK, trigger: 'schedule' } as const;
  const submittedBefore = (ms: number): string => new Date(START - ms).toISOString();
  const open = (ageMs = 0): BatchRecord => recordOf({ batchId: 'msgbatch_0', submittedAt: submittedBefore(ageMs) });
  const pending = (ageMs = 0): BatchRecord => recordOf({ submittedAt: submittedBefore(ageMs) });
  const leaseOf = async (batch: BatchRecord): Promise<Lease> => ({ kind: 'taken', docId: 'doc-1', state: { ...(await storedState()), batch } });
  const failingRead = async (): Promise<ReadDoc> => {
    throw new Error('read');
  };

  describe('a failed Doc read', () => {
    test('settles each section of an ended open batch at its cost and keeps the record', async () => {
      const h = await harness({ lease: await leaseOf(open()), read: { status: 403 }, statuses: ['ended'] });
      await h.run(TASK);
      expect(h.settles).toStrictEqual(COLLECTED);
      expect(h.batches.retrieve).toHaveBeenCalledExactlyOnceWith('msgbatch_0');
      expect(h.store.storedLessons).toHaveBeenCalledExactlyOnceWith(['L02']);
      expect(h.wait).not.toHaveBeenCalled();
      expect(h.store.fail).toHaveBeenCalledExactlyOnceWith('readError', 403);
      expect(h.settle.mock.invocationCallOrder[0]).toBeLessThan(h.store.fail.mock.invocationCallOrder[0] ?? 0);
      expect(h.store.save).not.toHaveBeenCalled();
      expect(h.store.finish).not.toHaveBeenCalled();
      expect(h.lines('syncRun')).toMatchObject([{ result: 'failed', cause: 'readError', batch: 'open' }]);
      expect(h.lines('modelCall')).toStrictEqual([]);
      expect(h.lines('syncError')).toStrictEqual([]);
    });

    test('settles nothing for an open batch that has not ended', async () => {
      const h = await harness({ lease: await leaseOf(open()), read: { status: 403 } });
      await h.run(TASK);
      expect(h.batches.retrieve).toHaveBeenCalledOnce();
      expect(h.wait).not.toHaveBeenCalled();
      expect(h.settles).toStrictEqual([]);
      expect(h.store.save).not.toHaveBeenCalled();
      expect(h.store.fail).toHaveBeenCalledExactlyOnceWith('readError', 403);
      expect(h.lines('syncRun')).toMatchObject([{ batch: 'open' }]);
    });

    test.each([
      ['an open batch older than the result retention', () => open(SETTINGS.resultRetentionMs + 1)],
      ['a pending batch past its lifetime', () => pending(SETTINGS.pendingBatchLifetimeMs + 1)],
    ])('settles each section of %s at 0 and saves the state without the batch before the failure', async (_name, record) => {
      const h = await harness({ lease: await leaseOf(record()), read: { status: 403 }, statuses: ['ended'] });
      await h.run(TASK);
      expect(h.settles).toStrictEqual(RELEASED);
      expect(h.batches.retrieve).not.toHaveBeenCalled();
      expect(h.store.save).toHaveBeenCalledExactlyOnceWith(await storedState());
      expect(h.store.fail).toHaveBeenCalledExactlyOnceWith('readError', 403);
      expect(h.store.save.mock.invocationCallOrder[0]).toBeLessThan(h.store.fail.mock.invocationCallOrder[0] ?? 0);
      expect(h.lines('syncRun')).toMatchObject([{ result: 'failed', batch: 'none' }]);
    });

    test('settles and saves nothing for a pending batch within its lifetime', async () => {
      const h = await harness({ lease: await leaseOf(pending(SETTINGS.pendingBatchLifetimeMs)), read: { status: 403 } });
      await h.run(TASK);
      expect(h.settles).toStrictEqual([]);
      expect(h.batches.retrieve).not.toHaveBeenCalled();
      expect(h.guardOptions).toStrictEqual([]);
      expect(h.store.save).not.toHaveBeenCalled();
      expect(h.store.fail).toHaveBeenCalledExactlyOnceWith('readError', 403);
      expect(h.lines('syncRun')).toMatchObject([{ batch: 'open' }]);
    });

    test('reads no batch for a source without a batch record', async () => {
      const h = await harness({ read: { status: 403 } });
      await h.run(TASK);
      expect(h.batches.retrieve).not.toHaveBeenCalled();
      expect(h.guardOptions).toStrictEqual([]);
      expect(h.store.storedLessons).not.toHaveBeenCalled();
    });

    test('an admin learner settles with the admin guard', async () => {
      const h = await harness({ lease: await leaseOf(open()), read: { status: 403 }, statuses: ['ended'], admin: true });
      await h.run(TASK);
      expect(h.guardOptions).toStrictEqual([{ limits: LIMITS, admin: true, modelFeatures: 'on' }]);
      expect(h.settles).toStrictEqual(COLLECTED);
    });
  });

  describe('a thrown error', () => {
    test('before the batch step settles an ended open batch and records the failure error', async () => {
      const h = await harness({ lease: await leaseOf(open()), read: failingRead, statuses: ['ended'] });
      await h.run(TASK);
      expect(h.settles).toStrictEqual(COLLECTED);
      expect(h.store.fail).toHaveBeenCalledExactlyOnceWith('error', undefined);
      expect(h.settle.mock.invocationCallOrder[0]).toBeLessThan(h.store.fail.mock.invocationCallOrder[0] ?? 0);
      expect(h.store.save).not.toHaveBeenCalled();
      expect(h.lines('syncError')).toHaveLength(1);
    });

    test('after the run saved a new batch record saves nothing further and keeps that record', async () => {
      const h = await harness({ lease: await leaseOf(pending(SETTINGS.pendingBatchLifetimeMs + 1)), retrieveError: new Error('retrieve') });
      await h.run(SCHEDULE);
      expect(h.store.save).toHaveBeenCalledTimes(3);
      expect(h.store.save.mock.calls[2]?.[0].batch).toMatchObject({ runId: RUN_ID, batchId: 'msgbatch_1' });
      expect(h.batches.retrieve).toHaveBeenCalledExactlyOnceWith('msgbatch_1');
      expect(h.settles).toStrictEqual(RELEASED);
      expect(h.store.fail).toHaveBeenCalledExactlyOnceWith('error', undefined);
      expect(h.lines('syncError')).toHaveLength(1);
    });

    test('with a batch record older than the result retention settles and saves nothing', async () => {
      const h = await harness({ lease: await leaseOf(open(SETTINGS.resultRetentionMs + 1)), read: failingRead, statuses: ['ended'] });
      await h.run(TASK);
      expect(h.settles).toStrictEqual([]);
      expect(h.batches.retrieve).not.toHaveBeenCalled();
      expect(h.store.save).not.toHaveBeenCalled();
      expect(h.store.fail).toHaveBeenCalledExactlyOnceWith('error', undefined);
    });
  });

  describe('a paused lease', () => {
    test('settles an ended open batch, writes the syncSkipped line and reads no Doc', async () => {
      const h = await harness({ lease: { kind: 'paused', batch: open() }, statuses: ['ended'] });
      await h.run(SCHEDULE);
      expect(h.settles).toStrictEqual(COLLECTED);
      expect(h.wait).not.toHaveBeenCalled();
      expect(h.writes).toStrictEqual([{ severity: 'INFO', message: 'syncSkipped', ...SCHEDULE, reason: 'paused' }]);
      expect(h.deps.readDoc).not.toHaveBeenCalled();
      expect(h.store.save).not.toHaveBeenCalled();
      expect(h.store.fail).not.toHaveBeenCalled();
      expect(h.count).not.toHaveBeenCalled();
    });

    test.each([
      ['an open batch older than the result retention', () => open(SETTINGS.resultRetentionMs + 1)],
      ['a pending batch past its lifetime', () => pending(SETTINGS.pendingBatchLifetimeMs + 1)],
      ['a pending batch within its lifetime', () => pending()],
    ])('settles nothing for %s', async (_name, record) => {
      const h = await harness({ lease: { kind: 'paused', batch: record() }, statuses: ['ended'] });
      await h.run(SCHEDULE);
      expect(h.settles).toStrictEqual([]);
      expect(h.batches.retrieve).not.toHaveBeenCalled();
      expect(h.store.save).not.toHaveBeenCalled();
      expect(h.writes).toStrictEqual([{ severity: 'INFO', message: 'syncSkipped', ...SCHEDULE, reason: 'paused' }]);
    });

    test('a failing collect writes one syncError line and still writes the syncSkipped line', async () => {
      const h = await harness({ lease: { kind: 'paused', batch: open() }, retrieveError: new TypeError('retrieve') });
      await h.run(SCHEDULE);
      expect(h.lines('syncError')).toMatchObject([{ ...SCHEDULE, runId: RUN_ID, errorName: 'TypeError' }]);
      expect(h.lines('syncSkipped')).toHaveLength(1);
    });
  });

  describe('a failing settle', () => {
    test.each<[string, () => BatchRecord, Options]>([
      ['a release that throws', () => open(SETTINGS.resultRetentionMs + 1), { settleError: new TypeError('guard down') }],
      ['a batch read that throws', () => open(), { retrieveError: new TypeError('retrieve') }],
      ['a collect that returns an error', () => open(), { settleError: new TypeError('guard down'), statuses: ['ended'] }],
    ])('%s writes one syncError line and the failure is still recorded', async (_name, record, options) => {
      const h = await harness({ lease: await leaseOf(record()), read: { status: 403 }, ...options });
      await h.run(TASK);
      expect(h.lines('syncError')).toMatchObject([{ ...IDS, severity: 'ERROR', errorName: 'TypeError' }]);
      expect(h.store.save).not.toHaveBeenCalled();
      expect(h.store.fail).toHaveBeenCalledExactlyOnceWith('readError', 403);
      expect(h.lines('syncRun')).toMatchObject([{ result: 'failed', cause: 'readError', batch: 'open' }]);
    });
  });
});

describe('the deadline', () => {
  test.each([
    [1_440_000, ['L02', 'L03']],
    [1_440_001, ['L02']],
  ])('a single call starts only while the call timeout fits before start + 1,800 s - 60 s (first call ends at +%i ms)', async (end, sent) => {
    const h = await harness({ onStream: () => vi.setSystemTime(START + end) });
    await h.run(TASK);
    expect(h.lines('syncRun')).toMatchObject([{ result: 'ok', sent }]);
    expect(h.store.finish.mock.calls[0]?.[0].state.sections.L03).toStrictEqual(
      sent.includes('L03') ? { hash: expect.any(String) } : (await storedState()).sections.L03,
    );
  });

  test('batch polling stops at start + 1,800 s - 60 s', async () => {
    const h = await harness();
    await h.run({ ...TASK, trigger: 'schedule' });
    expect(h.wait).toHaveBeenCalledTimes((TIMEOUT_MS - MARGIN_MS) / 60_000);
    expect(h.lines('syncRun')).toMatchObject([{ result: 'waiting', batch: 'open', sent: ['L02', 'L03'] }]);
  });
});

describe('the sync result', () => {
  test('written lessons give ok', async () => {
    const h = await harness();
    await h.run(TASK);
    expect(h.store.finish.mock.calls[0]?.[0]).toMatchObject({ outcome: { result: 'ok' }, title: 'Notes 2026', docIds: ['L01', 'L02', 'L03'] });
    expect(h.store.finish.mock.calls[0]?.[0].lessons.map(({ sectionId }) => sectionId)).toStrictEqual(['L02', 'L03']);
    expect(h.lines('syncRun')).toStrictEqual([
      {
        severity: 'INFO',
        message: 'syncRun',
        ...IDS,
        result: 'ok',
        firstImport: false,
        counts: { sent: 2, written: 2, unchanged: 1, empty: 0, notImported: 0, held: 0, short: 0, inOtherSource: 0, failures: 0 },
        sent: ['L02', 'L03'],
        batch: 'none',
        durationMs: 0,
      },
    ]);
  });

  test('nothing changed gives noChanges', async () => {
    const h = await harness({ read: { document: documentOf(LINES) } });
    await h.run(TASK);
    expect(h.store.finish.mock.calls[0]?.[0].outcome).toStrictEqual({ result: 'noChanges' });
    expect(h.store.storedLessons).toHaveBeenCalledWith([]);
  });

  test('a held section gives ok with nothing sent', async () => {
    const state = await storedState();
    state.sections.L02 = { ...state.sections.L02, failures: { hash: await hashSection('# Lesson 2\nblueberry'), count: 3 } };
    const lines = ['# Lesson 1', 'apple', '# Lesson 2', 'blueberry', '# Lesson 3', 'cherry'];
    const h = await harness({ lease: { kind: 'taken', docId: 'doc-1', state }, read: { document: documentOf(lines) } });
    await h.run(TASK);
    expect(h.store.finish.mock.calls[0]?.[0].outcome).toStrictEqual({ result: 'ok' });
    expect(h.lines('syncRun')).toMatchObject([{ result: 'ok', sent: [], counts: { held: 1 } }]);
  });

  test('a section held by another source gives ok', async () => {
    const h = await harness({ read: { document: documentOf([...LINES, '# Lesson 4', 'date']) }, others: [{ L04: { hash: 'other' } }] });
    await h.run(TASK);
    expect(h.store.finish.mock.calls[0]?.[0].outcome).toStrictEqual({ result: 'ok' });
    expect(h.store.finish.mock.calls[0]?.[0].state.sections.L04).toStrictEqual({ inOtherSource: true });
  });

  test('a stop at the deadline before any call gives ok, not noChanges', async () => {
    const h = await harness();
    h.deps.timeoutMs = MARGIN_MS + CALL_TIMEOUT_MS - 1;
    await createSyncRun(h.deps)(TASK);
    expect(h.store.finish.mock.calls[0]?.[0].outcome).toStrictEqual({ result: 'ok' });
    expect(h.lines('syncRun')).toMatchObject([{ result: 'ok', sent: [] }]);
  });

  test('a refused reservation gives limited', async () => {
    const h = await harness({ refuse: true });
    await h.run(TASK);
    expect(h.store.finish.mock.calls[0]?.[0].outcome).toStrictEqual({ result: 'limited' });
  });

  test('a refused reservation with importPool gives deferred', async () => {
    const lease = { kind: 'taken', docId: 'doc-1', state: { sections: {} } } as const;
    const h = await harness({ lease, refuse: true, limit: 'importPool' });
    await h.run({ ...TASK, trigger: 'link' });
    expect(h.store.finish.mock.calls[0]?.[0].outcome).toStrictEqual({ result: 'deferred' });
    expect(h.lines('syncRun')).toMatchObject([{ result: 'deferred', firstImport: true }]);
    expect(h.level).not.toHaveBeenCalled();
  });

  test('a refused reservation with modelFeatures gives limited', async () => {
    const h = await harness({ refuse: true, limit: 'modelFeatures' });
    await h.run(TASK);
    expect(h.store.finish.mock.calls[0]?.[0].outcome).toStrictEqual({ result: 'limited' });
  });

  test('a refused first import reservation with another limit gives limited', async () => {
    const lease = { kind: 'taken', docId: 'doc-1', state: { sections: {} } } as const;
    const h = await harness({ lease, refuse: true, limit: 'learnerShare' });
    await h.run({ ...TASK, trigger: 'link' });
    expect(h.store.finish.mock.calls[0]?.[0].outcome).toStrictEqual({ result: 'limited' });
  });

  test('an open batch gives waiting', async () => {
    const h = await harness();
    await h.run({ ...TASK, trigger: 'schedule' });
    expect(h.store.finish.mock.calls[0]?.[0].outcome).toStrictEqual({ result: 'waiting' });
  });

  test('a pending batch gives waiting', async () => {
    const state = { ...(await storedState()), batch: recordOf() };
    const h = await harness({ lease: { kind: 'taken', docId: 'doc-1', state } });
    await h.run({ ...TASK, trigger: 'schedule' });
    expect(h.store.finish.mock.calls[0]?.[0].outcome).toStrictEqual({ result: 'waiting' });
    expect(h.lines('syncRun')).toMatchObject([{ result: 'waiting', batch: 'open' }]);
  });

  test('a returned pipeline error gives failed with pipeline and writes one syncError line', async () => {
    const h = await harness({ reserveError: new TypeError('guard down') });
    await h.run(TASK);
    expect(h.store.finish.mock.calls[0]?.[0].outcome).toStrictEqual({ result: 'failed', cause: 'pipeline' });
    expect(h.lines('syncRun')).toMatchObject([{ result: 'failed', cause: 'pipeline' }]);
    expect(h.lines('syncError')).toMatchObject([{ ...IDS, severity: 'ERROR', errorName: 'TypeError' }]);
    expect(h.store.fail).not.toHaveBeenCalled();
    expect(h.lines('syncPaused')).toStrictEqual([]);
  });

  test('a lost lease at the final write of a returned pipeline error writes one syncError line and no syncRun line', async () => {
    const h = await harness({ reserveError: new Error('guard down'), finish: false });
    await h.run(TASK);
    expect(h.lines('syncError')).toMatchObject([{ ...IDS, severity: 'ERROR', errorName: 'Error' }]);
    expect(h.lines('syncRun')).toStrictEqual([]);
  });

  test('the syncRun line follows the stored result and counts a section taken meanwhile as inOtherSource', async () => {
    const h = await harness({ finish: { result: 'ok', taken: ['L03'] } });
    await h.run(TASK);
    expect(h.lines('syncRun')[0]).toMatchObject({ result: 'ok', counts: { written: 1, inOtherSource: 1 } });
  });

  test('a lost lease at the final write writes no syncRun line', async () => {
    const h = await harness({ finish: false });
    await h.run(TASK);
    expect(h.lines('syncRun')).toStrictEqual([]);
    expect(h.store.fail).not.toHaveBeenCalled();
  });
});

describe('regenerated sections', () => {
  const markedState = async (): Promise<SourceState> => {
    const state = await storedState();
    state.sections.L02 = { ...state.sections.L02, regenerate: true };
    return state;
  };

  test('a refused reservation of only marked sections writes one regenerationDropped line and passes the count to finish', async () => {
    const lease = { kind: 'taken', docId: 'doc-1', state: await markedState() } as const;
    const h = await harness({ lease, read: { document: documentOf(LINES) }, refuse: true, limit: 'learnerShare' });
    await h.run({ ...TASK, trigger: 'schedule' });
    expect(h.lines('regenerationDropped')).toStrictEqual([
      { severity: 'WARNING', message: 'regenerationDropped', ...IDS, trigger: 'schedule', ids: ['L02'], limit: 'learnerShare' },
    ]);
    expect(h.store.finish.mock.calls[0]?.[0]).toMatchObject({ outcome: { result: 'limited' }, regenerationDropped: 1 });
    expect(h.store.finish.mock.calls[0]?.[0].state.sections.L02).toStrictEqual({ hash: (await storedState()).sections.L02?.hash });
  });

  test('a run that drops nothing writes no line and passes no count', async () => {
    const h = await harness();
    await h.run(TASK);
    expect(h.lines('regenerationDropped')).toStrictEqual([]);
    expect(h.store.finish.mock.calls[0]?.[0]).not.toHaveProperty('regenerationDropped');
  });

  test('a lost lease at the final write writes no regenerationDropped line', async () => {
    const lease = { kind: 'taken', docId: 'doc-1', state: await markedState() } as const;
    const h = await harness({ lease, read: { document: documentOf(LINES) }, refuse: true, finish: false });
    await h.run({ ...TASK, trigger: 'schedule' });
    expect(h.lines('regenerationDropped')).toStrictEqual([]);
  });

  test('a section marked with a matching hash loads its stored lesson', async () => {
    const lease = { kind: 'taken', docId: 'doc-1', state: await markedState() } as const;
    const h = await harness({ lease, read: { document: documentOf(LINES) } });
    await h.run({ ...TASK, trigger: 'schedule' });
    expect(h.store.storedLessons).toHaveBeenCalledWith(['L02']);
  });

  test('a Refresh run loads no stored lesson of a marked unchanged section', async () => {
    const lease = { kind: 'taken', docId: 'doc-1', state: await markedState() } as const;
    const h = await harness({ lease, read: { document: documentOf(LINES) } });
    await h.run(TASK);
    expect(h.store.storedLessons).toHaveBeenCalledWith([]);
  });
});

describe('the batch state and the modelCall lines', () => {
  test('each single call writes one modelCall line with the task class lesson', async () => {
    const h = await harness();
    await h.run(TASK);
    const calls = h.lines('modelCall');
    expect(calls).toHaveLength(2);
    expect(calls[0]).toStrictEqual({
      severity: 'INFO',
      message: 'modelCall',
      uid: TASK.uid,
      taskClass: 'lesson',
      model: MODEL,
      effort: 'medium',
      promptVersion: 5,
      inputTokens: 10,
      outputTokens: 500,
      thinkingTokens: 300,
      cacheWriteTokens: 2000,
      cacheReadTokens: 3000,
      durationMs: 0,
      costUsd: (10 * 3 + 500 * 15 + 2000 * 3.75 + 3000 * 0.3) / 1e6,
      result: 'ok',
    });
  });

  test('a batch the run submits and collects writes collected and one modelCall line per result', async () => {
    const h = await harness({ statuses: ['ended'] });
    await h.run({ ...TASK, trigger: 'schedule' });
    expect(h.lines('syncRun')).toMatchObject([{ result: 'ok', batch: 'collected', sent: ['L02', 'L03'] }]);
    const calls = h.lines('modelCall');
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({ taskClass: 'lesson', model: MODEL, promptVersion: 5, durationMs: 12 * 60_000, result: 'ok' });
  });

  test('a collected batch of an earlier run labels its lines with the model and prompt version of its record', async () => {
    const state = { ...(await storedState()), batch: recordOf({ batchId: 'msgbatch_0' }) };
    const h = await harness({ lease: { kind: 'taken', docId: 'doc-1', state }, statuses: ['ended'] });
    await h.run({ ...TASK, trigger: 'schedule' });
    expect(h.lines('modelCall')).toMatchObject([{ taskClass: 'lesson', model: 'claude-opus-5-5', promptVersion: 4 }]);
    expect(h.store.storedLessons).toHaveBeenCalledWith(['L02', 'L03']);
  });
});

describe('the level suggestion', () => {
  const FIRST_IMPORT = { kind: 'taken', docId: 'doc-1', state: { sections: {} } } as const;
  const SCHEDULE = { ...TASK, trigger: 'schedule' } as const;
  const ENDED = ['in_progress', 'ended'] as const;

  test('a first import that writes lessons runs it once after the final write and the syncRun line', async () => {
    const h = await harness({ lease: FIRST_IMPORT, statuses: [...ENDED] });
    let runLines = 0;
    let at = 0;
    h.level.mockImplementationOnce(async () => {
      runLines = h.lines('syncRun').length;
      at = Date.now();
    });
    await h.run(SCHEDULE);
    expect(h.lines('syncRun')).toMatchObject([{ result: 'ok', firstImport: true, counts: { written: 2 } }]);
    expect(runLines).toBe(1);
    expect(h.level).toHaveBeenCalledExactlyOnceWith({
      uid: TASK.uid,
      config: CONFIG,
      admin: false,
      timeoutMs: START + TIMEOUT_MS - MARGIN_MS - at,
      write: h.deps.write,
    });
    expect(at).toBeGreaterThan(START);
    expect(h.level.mock.invocationCallOrder[0]).toBeGreaterThan(h.store.finish.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY);
  });

  test('an admin learner passes admin true', async () => {
    const h = await harness({ lease: FIRST_IMPORT, statuses: [...ENDED], admin: true });
    await h.run(SCHEDULE);
    expect(h.level).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ admin: true }));
  });

  test('a run that is not a first import and writes lessons runs none', async () => {
    const h = await harness();
    await h.run(TASK);
    expect(h.lines('syncRun')).toMatchObject([{ firstImport: false, counts: { written: 2 } }]);
    expect(h.level).not.toHaveBeenCalled();
  });

  test('a legacy-seeded state runs none', async () => {
    const sections = { L01: {}, L02: {}, L03: {} };
    const h = await harness({ lease: { kind: 'taken', docId: 'doc-1', state: { sections } }, statuses: [...ENDED] });
    await h.run(SCHEDULE);
    expect(h.lines('syncRun')).toMatchObject([{ firstImport: false }]);
    expect(h.level).not.toHaveBeenCalled();
  });

  test('a first import whose batch stays open runs none', async () => {
    const h = await harness({ lease: FIRST_IMPORT });
    await h.run(SCHEDULE);
    expect(h.lines('syncRun')).toMatchObject([{ result: 'waiting', firstImport: true, counts: { written: 0 } }]);
    expect(h.level).not.toHaveBeenCalled();
  });

  test('a first import whose written sections were all taken runs none', async () => {
    const h = await harness({ lease: FIRST_IMPORT, statuses: [...ENDED], finish: { result: 'ok', taken: ['L01', 'L02', 'L03'] } });
    await h.run(SCHEDULE);
    expect(h.lines('syncRun')).toMatchObject([{ firstImport: true, counts: { written: 0 } }]);
    expect(h.level).not.toHaveBeenCalled();
  });

  test('a lost lease at the final write runs none', async () => {
    const h = await harness({ lease: FIRST_IMPORT, statuses: [...ENDED], finish: false });
    await h.run(SCHEDULE);
    expect(h.level).not.toHaveBeenCalled();
  });

  test('a failing level run writes one syncError line, keeps the ok run and records no failure', async () => {
    const h = await harness({ lease: FIRST_IMPORT, statuses: [...ENDED] });
    h.level.mockRejectedValueOnce(new TypeError('level down'));
    await expect(h.run(SCHEDULE)).resolves.toBeUndefined();
    expect(h.lines('syncRun')).toMatchObject([{ result: 'ok' }]);
    expect(h.lines('syncError')).toMatchObject([{ ...IDS, trigger: 'schedule', errorName: 'TypeError' }]);
    expect(h.store.fail).not.toHaveBeenCalled();
    expect(h.lines('syncPaused')).toStrictEqual([]);
  });
});

describe('the request', () => {
  test('the profile holds only the four profile fields', async () => {
    const h = await harness();
    await h.run(TASK);
    const system = h.streams[0]?.system as { text: string }[];
    expect(JSON.parse(system[1]?.text ?? '')).toStrictEqual({ firstName: 'Ada', nativeLanguage: 'pl', level: 'B1', interests: ['music'] });
  });

  test('the date is the day in the account timezone', async () => {
    const h = await harness();
    await h.run(TASK);
    expect(JSON.stringify(h.streams[0]?.messages)).toContain('Today: 2026-12-10');
  });

  test.each([true, false])('the guard gets admin %s from the claim and the limits of the config', async (admin) => {
    const h = await harness({ admin });
    await h.run(TASK);
    expect(h.guardOptions).toStrictEqual([{ limits: LIMITS, admin, modelFeatures: 'on' }]);
  });

  test('the guard gets the model features switch of the config', async () => {
    const h = await harness({ config: { ...CONFIG, switches: { modelFeatures: 'off' } } });
    await h.run(TASK);
    expect(h.guardOptions).toStrictEqual([{ limits: LIMITS, admin: false, modelFeatures: 'off' }]);
  });

  test('the requests use the lesson model of the config and the logs name it', async () => {
    const other = 'claude-opus-5-5';
    const lesson = { model: other, effort: 'low', maxTokens: 2048 };
    const config = { ...CONFIG, taskClasses: { ...CONFIG.taskClasses, lesson } };
    const h = await harness({ config });
    h.deps.settings = { ...SETTINGS, allowlist: [MODEL, other] };
    await createSyncRun(h.deps)(TASK);
    expect(h.streams.map(({ model }) => model)).toStrictEqual([other, other]);
    expect(h.lines('modelCall')).toMatchObject([{ model: other }, { model: other }]);
  });

  test('a lesson model outside the allowlist records failed with error and sends nothing', async () => {
    const lesson = { model: 'claude-opus-5-5', effort: 'low', maxTokens: 2048 };
    const config = { ...CONFIG, taskClasses: { ...CONFIG.taskClasses, lesson } };
    const h = await harness({ config });
    await h.run(TASK);
    expect(h.store.fail).toHaveBeenCalledExactlyOnceWith('error', undefined);
    expect(h.lines('syncError')).toHaveLength(1);
    expect(h.streams).toStrictEqual([]);
    expect(h.batches.create).not.toHaveBeenCalled();
    expect(h.store.finish).not.toHaveBeenCalled();
  });

  test('a changed seeded section sends the imported lesson as the previous JSON', async () => {
    const imported = { ...LESSON, title: 'Imported' };
    const h = await harness({ stored: { L02: imported, L03: imported } });
    await h.run(TASK);
    expect(h.store.storedLessons).toHaveBeenCalledWith(['L02', 'L03']);
    expect(JSON.stringify(h.streams[0]?.messages)).toContain(JSON.stringify(`Previous JSON:\n${JSON.stringify(imported)}`).slice(1, -1));
  });

  test('a new section with a stored lesson sends that lesson as the previous JSON', async () => {
    const imported = { ...LESSON, title: 'Imported' };
    const h = await harness({
      read: { document: documentOf([...CHANGED, '# Lesson 4', 'date']) },
      stored: { L02: LESSON, L03: LESSON, L04: imported },
    });
    await h.run(TASK);
    expect(h.store.storedLessons).toHaveBeenCalledWith(['L02', 'L03', 'L04']);
    const request = h.streams.find((params) => JSON.stringify(params.messages).includes('# Lesson 4'));
    expect(JSON.stringify(request?.messages)).toContain(JSON.stringify(`Previous JSON:\n${JSON.stringify(imported)}`).slice(1, -1));
  });

  test('a section copied from a missing state of another source sends its stored lesson as the previous JSON', async () => {
    const { L02: _moved, ...sections } = (await storedState()).sections;
    const imported = { ...LESSON, title: 'Imported' };
    const h = await harness({
      lease: { kind: 'taken', docId: 'doc-1', state: { sections } },
      others: [{ L02: { hash: await hashSection('# Lesson 2\nbanana'), missing: true } }],
      stored: { L02: imported, L03: LESSON },
    });
    await h.run(TASK);
    expect(h.store.storedLessons.mock.calls[0]?.[0]).toContain('L02');
    const request = h.streams.find((params) => JSON.stringify(params.messages).includes('blueberry'));
    expect(JSON.stringify(request?.messages)).toContain(JSON.stringify(`Previous JSON:\n${JSON.stringify(imported)}`).slice(1, -1));
    expect(h.lines('syncRun')).toMatchObject([{ firstImport: false }]);
    const finished = h.store.finish.mock.calls[0]?.[0];
    expect(finished?.state.sections.L02).toStrictEqual({ hash: await hashSection('# Lesson 2\nblueberry') });
    expect(finished?.leased).toStrictEqual(sections);
  });

  describe('a section copied from a missing state of another source', () => {
    const copiedHarness = async (storedHash: string, stored: Record<string, Lesson>, read = LINES) => {
      const { L02: _moved, ...sections } = (await storedState()).sections;
      return harness({
        lease: { kind: 'taken', docId: 'doc-1', state: { sections } },
        others: [{ L02: { hash: await hashSection('# Lesson 2\nbanana'), missing: true } }],
        stored,
        storedHashes: { L02: storedHash },
        read: { document: documentOf(read) },
      });
    };

    test('is sent with its stored lesson when the lesson hash belongs to other text', async () => {
      const imported = { ...LESSON, title: 'Imported' };
      const h = await copiedHarness(await hashSection('# Lesson 2\nblueberry'), { L02: imported, L03: LESSON });
      await h.run(TASK);
      expect(h.streams).toHaveLength(1);
      expect(JSON.stringify(h.streams[0]?.messages)).toContain(JSON.stringify(`Previous JSON:\n${JSON.stringify(imported)}`).slice(1, -1));
    });

    test('sends nothing when the lesson hash matches the Doc text', async () => {
      const h = await copiedHarness(await hashSection('# Lesson 2\nbanana'), { L02: LESSON, L03: LESSON });
      await h.run(TASK);
      expect(h.streams).toStrictEqual([]);
      expect(h.store.finish.mock.calls[0]?.[0].outcome).toStrictEqual({ result: 'noChanges' });
    });

    test('reads a lesson that is both free and changed once', async () => {
      const h = await copiedHarness(await hashSection('# Lesson 2\nbanana'), { L02: LESSON, L03: LESSON }, CHANGED);
      await h.run(TASK);
      const read = h.store.storedLessons.mock.calls.flatMap(([ids]) => ids);
      expect(read.filter((id) => id === 'L02')).toHaveLength(1);
      expect(h.streams).toHaveLength(2);
    });
  });

  test('the run reads the other sources and marks a section held elsewhere before it plans', async () => {
    const h = await harness({ read: { document: documentOf([...CHANGED, '# Lesson 4', 'date']) }, others: [{ L04: { hash: 'other' } }] });
    await h.run(TASK);
    expect(h.store.otherSources).toHaveBeenCalledOnce();
    expect(h.lines('syncRun')).toMatchObject([{ sent: ['L02', 'L03'], counts: { inOtherSource: 1 } }]);
  });
});

describe('health counters', () => {
  test('a finished run counts docs.ok and sync.ok in one write', async () => {
    const h = await harness();
    await h.run(TASK);
    expect(h.count).toHaveBeenCalledExactlyOnceWith({ docs: { ok: 1 }, sync: { ok: 1 } });
  });

  test('a run counts the stored result', async () => {
    const h = await harness({ read: { document: documentOf(LINES) } });
    await h.run(TASK);
    expect(h.count).toHaveBeenCalledExactlyOnceWith({ docs: { ok: 1 }, sync: { noChanges: 1 } });
  });

  test('a readError with a status counts docs.failed and sync.failed', async () => {
    const h = await harness({ read: { status: 403 } });
    await h.run(TASK);
    expect(h.count).toHaveBeenCalledExactlyOnceWith({ docs: { failed: 1 }, sync: { failed: 1 } });
  });

  test.each([
    ['emptyBody', [' ']],
    ['duplicateHeadings', ['# Lesson 1', 'a', '# Lesson 1', 'b']],
  ])('%s counts docs.ok and sync.failed', async (_case, lines) => {
    const h = await harness({ read: { document: documentOf(lines) } });
    await h.run(TASK);
    expect(h.count).toHaveBeenCalledExactlyOnceWith({ docs: { ok: 1 }, sync: { failed: 1 } });
  });

  test('a missing docId counts sync.failed and no docs', async () => {
    const h = await harness({ lease: { kind: 'taken', docId: undefined, state: await storedState() } });
    await h.run(TASK);
    expect(h.count).toHaveBeenCalledExactlyOnceWith({ sync: { failed: 1 } });
  });

  test.each([
    ['noLearner', { learner: undefined }],
    ['serviceState', { config: { ...CONFIG, serviceState: 'maintenance' } }],
    ['leased', { lease: { kind: 'leased' } }],
  ] as const)('a run skipped with %s counts nothing', async (_reason, options) => {
    const h = await harness(options);
    await h.run(TASK);
    expect(h.count).not.toHaveBeenCalled();
  });

  test('a lost lease at the failure write counts nothing', async () => {
    const h = await harness({ read: { status: 404 }, failed: false });
    await h.run(TASK);
    expect(h.count).not.toHaveBeenCalled();
  });

  test('a lost lease at the final write counts no docs and no sync', async () => {
    const h = await harness({ finish: false });
    await h.run(TASK);
    expect(h.count).not.toHaveBeenCalled();
  });

  test('a lost lease with a returned pipeline error counts only errors.syncSource', async () => {
    const h = await harness({ reserveError: new Error('guard down'), finish: false });
    await h.run(TASK);
    expect(h.count).toHaveBeenCalledExactlyOnceWith({ errors: { syncSource: 1 } });
  });

  test('a returned pipeline error counts errors.syncSource and sync.failed', async () => {
    const h = await harness({ reserveError: new TypeError('guard down') });
    await h.run(TASK);
    expect(h.count.mock.calls.map(([counters]) => counters)).toStrictEqual([{ errors: { syncSource: 1 } }, { docs: { ok: 1 }, sync: { failed: 1 } }]);
  });

  test('a thrown error counts sync.failed after the failure record and then errors.syncSource', async () => {
    const h = await harness({
      read: async () => {
        throw new Error('read');
      },
    });
    await h.run(TASK);
    expect(h.count.mock.calls.map(([counters]) => counters)).toStrictEqual([{ sync: { failed: 1 } }, { errors: { syncSource: 1 } }]);
  });

  test('a thrown error with a lost lease counts only errors.syncSource', async () => {
    const h = await harness({
      read: async () => {
        throw new Error('read');
      },
      failed: false,
    });
    await h.run(TASK);
    expect(h.count).toHaveBeenCalledExactlyOnceWith({ errors: { syncSource: 1 } });
  });

  test('an invalid payload counts errors.syncSource', async () => {
    const h = await harness();
    await h.run({ ...TASK, trigger: 'manual' });
    expect(h.count).toHaveBeenCalledExactlyOnceWith({ errors: { syncSource: 1 } });
  });
});
