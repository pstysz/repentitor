import type Anthropic from '@anthropic-ai/sdk';
import { APIConnectionError, APIConnectionTimeoutError, APIError } from '@anthropic-ai/sdk';
import type { GoogleDoc } from '@repentitor/core/lesson/flatten';
import { hashSection } from '@repentitor/core/lesson/hash';
import { type Lesson, lessonSchema } from '@repentitor/core/lesson/schema';
import { describe, expect, test, vi } from 'vitest';
import lessonSeed from '../../../seed/L01.json' with { type: 'json' };
import { type BatchDeps, type BatchesApi, type BatchRunInput, POLL_MS, readResult, releaseBatch, runBatch } from './batch.ts';
import type { MessagesApi } from './client.ts';
import { cost, maxCost } from './cost.ts';
import type { ActualCost, CostGuard, ReserveCall } from './guard.ts';
import { type Ledger, reserve, settle } from './ledger.ts';
import type { PipelineSettings } from './models.ts';
import type { ModelPrices } from './prices.ts';
import { type BatchRecord, planRun, type RunResult, type SourceState, type StoredLesson } from './run.ts';

type Item = Anthropic.Messages.MessageBatchIndividualResponse;

const MODEL = 'claude-sonnet-5-5';
const OPUS = 'claude-opus-5-5';
const START = Date.parse('2026-11-28T10:00:00+01:00');
const CREATED = '2026-11-28T10:00:00+01:00';
const ENDED = '2026-11-28T10:42:00+01:00';

const SETTINGS: PipelineSettings = {
  allowlist: [MODEL, OPUS],
  model: MODEL,
  effort: 'medium',
  maxTokens: 32000,
  firstImportSize: 2,
  callTimeoutMs: 300000,
  pendingBatchLifetimeMs: 90_000_000,
  shortSectionThreshold: 0,
  resultRetentionMs: 2_505_600_000,
};

const PRICES: ModelPrices = { input: 3, output: 15, cacheWrite5m: 3.75, cacheRead: 0.3 };

const docOf = (lines: string[]): GoogleDoc => ({
  body: {
    content: lines.map((line) => ({
      paragraph: { elements: [{ textRun: { content: `${line}\n`, textStyle: {} } }], paragraphStyle: {} },
    })),
  },
});

const LINES = ['# Lesson 1', 'apple', '# Lesson 2', 'banana', '# HOMEWORK 1', 'cherry', '# Lesson 3', 'date'];
const CHANGED_L02 = [...LINES.slice(0, 3), 'blueberry', ...LINES.slice(4)];
const WITH_L04 = [...CHANGED_L02, '# Lesson 4', 'elderberry'];

const storedState = async (): Promise<SourceState> => {
  const texts = { L01: '# Lesson 1\napple', L02: '# Lesson 2\nbanana', H01: '# HOMEWORK 1\ncherry', L03: '# Lesson 3\ndate' };
  const sections: SourceState['sections'] = {};
  for (const [id, text] of Object.entries(texts)) sections[id] = { hash: await hashSection(text) };
  return { sections };
};

const lesson = lessonSchema.parse(lessonSeed);

const renamed: Lesson = lessonSchema.parse({
  ...lessonSeed,
  items: lessonSeed.items.map((item, index) => (index === 0 ? { ...item, id: 'L01-v09' } : item)),
  exercises: lessonSeed.exercises.map((exercise) =>
    'itemId' in exercise && exercise.itemId === 'L01-v01' ? { ...exercise, itemId: 'L01-v09' } : exercise,
  ),
});

const usage = (patch: Partial<Anthropic.Usage> = {}): Anthropic.Usage => ({
  cache_creation: null,
  cache_creation_input_tokens: 2000,
  cache_read_input_tokens: 3000,
  inference_geo: null,
  input_tokens: 10,
  output_tokens: 500,
  output_tokens_details: { thinking_tokens: 300 },
  server_tool_use: null,
  service_tier: 'batch',
  speed: null,
  ...patch,
});

const BATCH_COST = cost(PRICES, { inputTokens: 10, outputTokens: 500, cacheWriteTokens: 2000, cacheReadTokens: 3000 }, 0.5);

const message = (patch: Partial<Anthropic.Message> = {}): Anthropic.Message =>
  ({
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    content: [{ type: 'text', text: JSON.stringify(lessonSeed) }],
    stop_reason: 'end_turn',
    stop_details: null,
    usage: usage(),
    ...patch,
  }) as unknown as Anthropic.Message;

const succeeded = (custom_id: string, patch: Partial<Anthropic.Message> = {}): Item => ({
  custom_id,
  result: { type: 'succeeded', message: message(patch) },
});

const failed = (custom_id: string, type: 'expired' | 'canceled'): Item => ({ custom_id, result: { type } });

const errored = (custom_id: string): Item => ({
  custom_id,
  result: {
    type: 'errored',
    error: { type: 'error', request_id: null, error: { type: 'overloaded_error', message: 'overloaded' } },
  },
});

type Status = 'in_progress' | 'ended';

const harness = (
  options: {
    statuses?: Status[];
    deadline?: number;
    refuse?: number;
    limit?: string;
    items?: (submitted: string[]) => Item[];
    failSaves?: number[];
    pricesOf?: BatchDeps['pricesOf'];
  } = {},
) => {
  let time = START;
  const statuses = [...(options.statuses ?? [])];
  const reserves: ReserveCall[] = [];
  const settles: ActualCost[][] = [];
  const guard: CostGuard = {
    callTimeoutMs: 300000,
    reserve: vi.fn(async (call: ReserveCall) => {
      reserves.push(call);
      if (options.refuse === undefined) return { ok: true as const };
      return { ok: false as const, remaining: options.refuse, ...(options.limit === undefined ? {} : { limit: options.limit }) };
    }),
    settle: vi.fn(async ({ costs }: { costs: readonly ActualCost[] }) => {
      settles.push([...costs]);
    }),
  };
  const countTokens = vi.fn(async (_params: unknown) => ({ input_tokens: 1234 }));
  let submitted: string[] = [];
  const create = vi.fn(async (body: { requests: { custom_id: string; params: Anthropic.MessageCreateParamsNonStreaming }[] }) => {
    submitted = body.requests.map(({ custom_id }) => custom_id);
    return { id: 'msgbatch_1' };
  });
  const retrieve = vi.fn(async (_id: string) => {
    const status = statuses.shift() ?? 'ended';
    return { id: 'msgbatch_1', processing_status: status, created_at: CREATED, ended_at: status === 'ended' ? ENDED : null };
  });
  const results = vi.fn(async (_id: string) =>
    (async function* () {
      yield* (options.items ?? ((ids: string[]) => ids.map((id) => succeeded(id))))(submitted);
    })(),
  );
  const saves: SourceState[] = [];
  const save = vi.fn(async (state: SourceState) => {
    if (options.failSaves?.includes(save.mock.calls.length - 1)) throw new Error('disk full');
    saves.push(structuredClone(state));
  });
  const wait = vi.fn(async (ms: number) => {
    time += ms;
  });
  const deps: BatchDeps = {
    messages: { countTokens } as unknown as MessagesApi,
    batches: { create, retrieve, results } as unknown as BatchesApi,
    guard,
    pricesOf: options.pricesOf ?? (() => PRICES),
    batchFactor: 0.5,
    now: () => time,
    wait,
    deadline: options.deadline ?? START + 10 * POLL_MS,
    save,
  };
  return { deps, guard, reserves, settles, countTokens, create, retrieve, results, saves, save, wait };
};

const storedLesson = (stored: Lesson = lesson): StoredLesson => ({ lesson: stored, hash: 'stored', promptVersion: 2 });

const inputOf = (deps: BatchDeps, patch: Partial<BatchRunInput> & Pick<BatchRunInput, 'state'>): BatchRunInput => ({
  doc: docOf(CHANGED_L02),
  settings: SETTINGS,
  prompt: { version: 3, body: 'Build the lesson.' },
  profile: { firstName: 'Ada', nativeLanguage: 'Polish', level: 'B1', interests: ['music'] },
  date: '2026-11-28',
  runId: 'run1',
  learner: 'learner1',
  previous: () => storedLesson(),
  batch: deps,
  ...patch,
});

const okOf = (result: RunResult): Extract<RunResult, { ok: true }> => {
  if (!result.ok) throw new Error('the run did not finish');
  return result;
};

const errorOf = (result: RunResult): Extract<RunResult, { error: unknown }> => {
  if (result.ok || !('error' in result)) throw new Error('the run did not fail');
  return result;
};

const openRun = async (patch: Partial<BatchRunInput> = {}, options: Parameters<typeof harness>[0] = {}) => {
  const h = harness({ statuses: ['in_progress'], deadline: START, ...options });
  const first = okOf(await runBatch(inputOf(h.deps, { state: await storedState(), ...patch })));
  return { h, first };
};

const ledgerGuard = (initial: Ledger = []) => {
  let ledger = initial;
  const guard: CostGuard = {
    callTimeoutMs: 300000,
    reserve: async ({ entries }) => {
      const result = reserve(
        ledger,
        entries.map(({ maxCost, ...entry }) => ({ ...entry, reserved: maxCost })),
        Number.POSITIVE_INFINITY,
      );
      if (!result.ok) return result;
      ledger = result.ledger;
      return { ok: true };
    },
    settle: async ({ costs }) => {
      ledger = costs.reduce((current, { id, actual }) => settle(current, id, actual), ledger);
    },
  };
  return { guard, ledger: () => ledger };
};

const zeros = (runId: string, ids: string[]): ActualCost[] => ids.map((id) => ({ id: `${runId}-${id}`, actual: 0 }));
const failedZeros = (runId: string, ids: string[]): ActualCost[] => ids.map((id) => ({ id: `${runId}-${id}`, actual: 0, result: 'api' }));

const recordOf = (patch: Partial<BatchRecord> = {}): BatchRecord => ({
  runId: 'run0',
  model: MODEL,
  promptVersion: 2,
  submittedAt: new Date(START).toISOString(),
  sections: {
    L02: { hash: 'h2', fields: { id: 'L02', kind: 'lesson', number: 2, title: 'Lesson 2', order: 2 }, change: 'changed' },
    L04: { hash: 'h4', fields: { id: 'L04', kind: 'lesson', number: 4, title: 'Lesson 4', order: 4 }, change: 'new' },
  },
  ...patch,
});

describe('readResult', () => {
  const seedFields = { id: 'L01', kind: 'lesson', number: 1, title: 'Lesson 1', order: 1 } as const;
  const priced = () => 0.1;

  test('readResult classifies a succeeded refusal', () => {
    const read = readResult(
      succeeded('L01', { stop_reason: 'refusal', stop_details: { type: 'refusal', category: 'cyber', explanation: null } }).result,
      MODEL,
      priced,
      () => ({ fields: seedFields, previous: null }),
    );
    expect(read.outcome).toStrictEqual({ kind: 'refusal', category: 'cyber' });
    expect(read.cost).toBe(0.1);
  });

  test('readResult records the code fields a succeeded result differs in', () => {
    const read = readResult(succeeded('L01').result, MODEL, priced, () => ({ fields: { ...seedFields, order: 99 }, previous: null }));
    expect(read.differed).toStrictEqual(['order']);
  });

  test('readResult gives an unchanged entry of a changed section its previous id', () => {
    const content = [{ type: 'text', text: JSON.stringify(renamed) }] as Anthropic.Message['content'];
    const read = readResult(succeeded('L01', { content }).result, MODEL, priced, () => ({ fields: seedFields, previous: lesson }));
    expect(read.outcome.kind === 'lesson' && read.outcome.lesson.items[0]?.id).toBe('L01-v01');
  });

  test('readResult gives an errored, expired or canceled result its type and no cost', () => {
    const context = { fields: seedFields, previous: null };
    const reads = [errored('L01'), failed('L01', 'expired'), failed('L01', 'canceled')].map(({ result }) =>
      readResult(result, MODEL, priced, () => context),
    );
    expect(reads).toStrictEqual([
      { outcome: { kind: 'api', type: 'overloaded_error' }, usage: null, cost: 0 },
      { outcome: { kind: 'api', type: 'expired' }, usage: null, cost: 0 },
      { outcome: { kind: 'api', type: 'canceled' }, usage: null, cost: 0 },
    ]);
  });
});

describe('runBatch', () => {
  test('a changed short section creates no batch', async () => {
    const h = harness();
    const result = okOf(await runBatch(inputOf(h.deps, { settings: { ...SETTINGS, shortSectionThreshold: 10 }, state: await storedState() })));
    expect(h.create).not.toHaveBeenCalled();
    expect(result.report.short).toStrictEqual(['L02']);
    expect(result.state.sections.L02?.short).toBe(true);
  });

  test('a batch reserves all its entries in one reserve call, at the Batch prices', async () => {
    const h = harness();
    await runBatch(inputOf(h.deps, { doc: docOf(WITH_L04), state: await storedState() }));
    const batchMax = maxCost(PRICES, 1234, 32000, 0.5);
    expect(batchMax).not.toBe(maxCost(PRICES, 1234, 32000));
    expect(h.reserves).toStrictEqual([
      {
        learner: 'learner1',
        budget: 'sync',
        counts: { daily: 2, burst: 0 },
        entries: [
          { id: 'run1-L02', model: MODEL, batch: true, maxCost: batchMax },
          { id: 'run1-L04', model: MODEL, batch: true, maxCost: batchMax },
        ],
      },
    ]);
  });

  test('a collected lesson records the prompt version of the submitting run', async () => {
    const { h, first } = await openRun();
    const second = okOf(await runBatch(inputOf(h.deps, { state: first.state, prompt: { version: 4, body: 'Build it.' }, runId: 'run2' })));
    expect(second.lessons.map(({ sectionId, stored }) => [sectionId, stored.promptVersion])).toStrictEqual([['L02', 3]]);
    expect(h.settles).toStrictEqual([[{ id: 'run1-L02', actual: BATCH_COST, result: 'ok' }]]);
  });

  test('a first import batch collected by a later run leaves the older sections not imported', async () => {
    const { h, first } = await openRun({ doc: docOf(LINES), state: { sections: {} } });
    expect(Object.keys(first.state.batch?.sections ?? {})).toStrictEqual(['L03', 'H01']);
    const second = okOf(await runBatch(inputOf(h.deps, { doc: docOf(LINES), state: first.state, runId: 'run2' })));
    expect(second.state.firstImport).toBe(true);
    expect(second.state.sections.L02).toStrictEqual({ notImported: true });
    expect(second.state.sections.L01).toStrictEqual({ notImported: true });
    expect(second.report.written).toStrictEqual(['L03', 'H01']);
  });

  test('a first import batch leaves out a section another source holds', async () => {
    const h = harness();
    const result = okOf(await runBatch(inputOf(h.deps, { doc: docOf(LINES), state: { sections: { L03: { inOtherSource: true } } } })));
    expect(h.create.mock.calls[0]?.[0].requests.map(({ custom_id }) => custom_id)).toStrictEqual(['H01', 'L02']);
    expect(result.report.inOtherSource).toStrictEqual(['L03']);
    expect(result.report.notImported).toStrictEqual(['L01']);
    expect(result.state.sections.L03).toStrictEqual({ inOtherSource: true });
    expect(result.state.firstImport).toBe(true);
  });

  test('a collected batch reports no section of another source', async () => {
    const { h, first } = await openRun();
    const second = okOf(await runBatch(inputOf(h.deps, { state: first.state, runId: 'run2' })));
    expect(second.report.inOtherSource).toStrictEqual([]);
  });

  test('a prompt above the priced limit leaves the batch with the api outcome', async () => {
    const h = harness({ pricesOf: () => ({ ...PRICES, promptTokenLimit: 6000 }) });
    h.countTokens.mockResolvedValueOnce({ input_tokens: 7000 });
    const result = okOf(await runBatch(inputOf(h.deps, { doc: docOf(WITH_L04), state: await storedState() })));
    expect(h.reserves[0]?.entries.map(({ id }) => id)).toStrictEqual(['run1-L04']);
    expect(h.create.mock.calls[0]?.[0].requests.map(({ custom_id }) => custom_id)).toStrictEqual(['L04']);
    expect(result.report.failures).toStrictEqual([{ sectionId: 'L02', kind: 'api' }]);
    expect(result.report.written).toStrictEqual(['L04']);
  });

  test('the batch report holds no lesson text', async () => {
    const h = harness();
    const result = okOf(await runBatch(inputOf(h.deps, { state: await storedState() })));
    expect(result.report.batch?.results).toStrictEqual([
      { id: 'L02', kind: 'lesson', usage: { input: 10, output: 500, cacheWrite: 2000, cacheRead: 3000, thinking: 300 }, cost: BATCH_COST },
    ]);
    expect(JSON.stringify(result.report.batch)).not.toContain(lesson.items[0]?.id ?? 'missing');
    expect(result.report.batch?.runTimeMs).toBe(2_520_000);
    expect(result.report.batch?.cacheReadTokens).toBe(3000);
  });

  test('collect settles all results at the Batch prices in one settle call', async () => {
    const h = harness();
    await runBatch(inputOf(h.deps, { doc: docOf(WITH_L04), state: await storedState() }));
    expect(h.settles).toStrictEqual([
      [
        { id: 'run1-L02', actual: BATCH_COST, result: 'ok' },
        { id: 'run1-L04', actual: BATCH_COST, result: 'ok' },
      ],
    ]);
  });

  test('a failed save of the batch id keeps the reservation and names the batch', async () => {
    const h = harness({ failSaves: [1] });
    const result = errorOf(await runBatch(inputOf(h.deps, { state: await storedState() })));
    expect(String(result.error)).toContain('msgbatch_1');
    expect(result.state.batch?.batchId).toBe('msgbatch_1');
    expect(h.settles).toStrictEqual([]);
    expect(h.retrieve).not.toHaveBeenCalled();
  });

  test('a throw from the cost at collect keeps the open batch', async () => {
    const { h, first } = await openRun();
    const pricesOf = () => {
      throw new Error('no prices');
    };
    const second = errorOf(await runBatch(inputOf({ ...h.deps, pricesOf }, { state: first.state, runId: 'run2' })));
    expect(second.state).toStrictEqual(first.state);
    expect(second.lessons).toStrictEqual([]);
    expect(h.settles).toStrictEqual([]);
  });

  test('a refused reservation creates no batch', async () => {
    const h = harness({ refuse: 0.25 });
    const result = await runBatch(inputOf(h.deps, { state: await storedState() }));
    expect(result).toMatchObject({ ok: false, remaining: 0.25 });
    expect(result.state.batch).toBeUndefined();
    expect(h.create).not.toHaveBeenCalled();
    expect(h.saves).toStrictEqual([]);
  });

  test('a refusal with a limit returns the limit and creates no batch', async () => {
    const h = harness({ refuse: 0, limit: 'importPool' });
    const result = await runBatch(inputOf(h.deps, { doc: docOf(LINES), state: { sections: {} }, trigger: 'link' }));
    expect(result).toMatchObject({ ok: false, remaining: 0, limit: 'importPool' });
    expect(result.state.batch).toBeUndefined();
    expect(h.create).not.toHaveBeenCalled();
  });

  describe('marked entries', () => {
    const WITH_NEW_L04 = [...LINES, '# Lesson 4', 'elderberry'];
    const REFUSAL = { remaining: 0.25, limit: 'monthCost' };

    const markedState = async (...ids: string[]): Promise<SourceState> => {
      const state = await storedState();
      for (const id of ids) state.sections[id] = { ...state.sections[id], regenerate: true };
      return state;
    };

    const refuseOnce = (h: ReturnType<typeof harness>, refusal: { remaining: number; limit?: string } = REFUSAL): void => {
      vi.mocked(h.guard.reserve).mockImplementationOnce(async (call) => {
        h.reserves.push(call);
        return { ok: false, ...refusal };
      });
    };

    const idsOf = ({ entries }: ReserveCall): string[] => entries.map(({ id }) => id);

    test('a marked section with a matching hash is sent in the batch', async () => {
      const h = harness();
      const result = okOf(await runBatch(inputOf(h.deps, { doc: docOf(LINES), state: await markedState('L02') })));
      expect(result.report.sent).toStrictEqual(['L02']);
      expect(result.lessons.map(({ sectionId }) => sectionId)).toStrictEqual(['L02']);
      expect(result.state.sections.L02).toStrictEqual({ hash: await hashSection('# Lesson 2\nbanana') });
    });

    test('a refusal drops the marks and reserves once more with the unmarked entries', async () => {
      const h = harness();
      refuseOnce(h);
      const result = okOf(await runBatch(inputOf(h.deps, { doc: docOf(WITH_NEW_L04), state: await markedState('L02') })));
      expect(h.reserves.map(idsOf)).toStrictEqual([['run1-L02', 'run1-L04'], ['run1-L04']]);
      expect(h.create.mock.calls[0]?.[0].requests.map(({ custom_id }) => custom_id)).toStrictEqual(['L04']);
      expect(result.report.regenerationDropped).toStrictEqual({ ids: ['L02'], limit: 'monthCost' });
      expect(result.state.sections.L02).toStrictEqual({ hash: await hashSection('# Lesson 2\nbanana') });
      expect(h.saves[0]?.sections.L02).not.toHaveProperty('regenerate');
    });

    test('a refusal without a limit reports the dropped ids with no limit', async () => {
      const h = harness();
      refuseOnce(h, { remaining: 0.25 });
      const result = okOf(await runBatch(inputOf(h.deps, { doc: docOf(WITH_NEW_L04), state: await markedState('L02') })));
      expect(result.report.regenerationDropped).toStrictEqual({ ids: ['L02'] });
    });

    test('a refusal of only marked entries returns the refusal with the marks removed', async () => {
      const h = harness();
      refuseOnce(h);
      const result = await runBatch(inputOf(h.deps, { doc: docOf(LINES), state: await markedState('L02') }));
      expect(result).toMatchObject({ ok: false, remaining: 0.25, limit: 'monthCost' });
      expect(h.reserves).toHaveLength(1);
      expect(h.create).not.toHaveBeenCalled();
      expect(result.state.sections.L02).toStrictEqual({ hash: await hashSection('# Lesson 2\nbanana') });
      expect(result.report.regenerationDropped).toStrictEqual({ ids: ['L02'], limit: 'monthCost' });
    });

    test('a second refusal is returned with the marks removed', async () => {
      const h = harness();
      refuseOnce(h);
      refuseOnce(h, { remaining: 0.1, limit: 'dailyCount' });
      const result = await runBatch(inputOf(h.deps, { doc: docOf(WITH_NEW_L04), state: await markedState('L02') }));
      expect(result).toMatchObject({ ok: false, remaining: 0.1, limit: 'dailyCount' });
      expect(h.reserves.map(idsOf)).toStrictEqual([['run1-L02', 'run1-L04'], ['run1-L04']]);
      expect(h.create).not.toHaveBeenCalled();
      expect(result.state.sections.L02).not.toHaveProperty('regenerate');
      expect(result.report.regenerationDropped).toStrictEqual({ ids: ['L02'], limit: 'monthCost' });
    });

    test('a refusal with no marked entry behaves as before', async () => {
      const h = harness({ refuse: 0.25 });
      const result = await runBatch(inputOf(h.deps, { doc: docOf(WITH_L04), state: await storedState() }));
      expect(result).toMatchObject({ ok: false, remaining: 0.25 });
      expect(h.reserves).toHaveLength(1);
      expect(result.report).not.toHaveProperty('regenerationDropped');
    });
  });

  test('a refusal without a limit returns no limit', async () => {
    const h = harness({ refuse: 0.25 });
    const result = await runBatch(inputOf(h.deps, { state: await storedState() }));
    expect(result).not.toHaveProperty('limit');
  });

  test('the custom id of a request is the section id', async () => {
    const h = harness();
    await runBatch(inputOf(h.deps, { doc: docOf(WITH_L04), state: await storedState() }));
    const requests = h.create.mock.calls[0]?.[0].requests ?? [];
    expect(requests.map(({ custom_id, params }) => [custom_id, params.model, params.max_tokens])).toStrictEqual([
      ['L02', MODEL, 32000],
      ['L04', MODEL, 32000],
    ]);
  });

  test('a pending batch is saved before the create call and gets its id after it', async () => {
    const h = harness({ statuses: ['in_progress'], deadline: START });
    const state = await storedState();
    await runBatch(inputOf(h.deps, { state }));
    const pending: BatchRecord = {
      runId: 'run1',
      model: MODEL,
      promptVersion: 3,
      submittedAt: new Date(START).toISOString(),
      sections: {
        L02: {
          hash: await hashSection('# Lesson 2\nblueberry'),
          fields: { id: 'L02', kind: 'lesson', number: 2, title: 'Lesson 2', order: 2 },
          change: 'changed',
        },
      },
    };
    expect(h.saves).toStrictEqual([
      { ...state, batch: pending },
      { ...state, batch: { ...pending, batchId: 'msgbatch_1' } },
    ]);
    const [savePending, saveOpen] = h.save.mock.invocationCallOrder;
    const created = h.create.mock.invocationCallOrder[0] ?? 0;
    expect(savePending).toBeLessThan(created);
    expect(saveOpen).toBeGreaterThan(created);
  });

  test('a run with an open batch submits nothing and collects it', async () => {
    const { h, first } = await openRun();
    const second = okOf(await runBatch(inputOf(h.deps, { doc: docOf(WITH_L04), state: first.state, runId: 'run2' })));
    expect(h.create).toHaveBeenCalledTimes(1);
    expect(h.countTokens).toHaveBeenCalledTimes(1);
    expect(h.reserves).toHaveLength(1);
    expect(second.report.written).toStrictEqual(['L02']);
    expect(second.state.batch).toBeUndefined();
  });

  test('a batch that has not ended keeps the open batch', async () => {
    const { h, first } = await openRun();
    expect(first.report.batchOpen).toBe('msgbatch_1');
    expect(first.state.batch?.batchId).toBe('msgbatch_1');
    expect(first.lessons).toStrictEqual([]);
    const later = harness({ statuses: ['in_progress'], deadline: START });
    const second = okOf(await runBatch(inputOf(later.deps, { state: first.state, runId: 'run2' })));
    expect(second.report.batchOpen).toBe('msgbatch_1');
    expect(second.state).toStrictEqual(first.state);
    expect([...h.settles, ...later.settles]).toStrictEqual([]);
  });

  test('an errored, expired or canceled result settles at 0 and keeps the section changed', async () => {
    const state = await storedState();
    const h = harness({ items: () => [errored('L02'), failed('L04', 'expired'), failed('L05', 'canceled')] });
    const doc = docOf([...WITH_L04, '# Lesson 5', 'fig']);
    const result = okOf(await runBatch(inputOf(h.deps, { doc, state })));
    expect(h.settles).toStrictEqual([failedZeros('run1', ['L02', 'L04', 'L05'])]);
    expect(result.state.sections.L02).toStrictEqual(state.sections.L02);
    expect(result.state.sections.L04).toBeUndefined();
    expect(result.state.sections.L05).toBeUndefined();
    expect(result.report.batch?.expired).toStrictEqual(['L04']);
    expect(result.report.batch?.results.map(({ id, kind, type }) => [id, kind, type])).toStrictEqual([
      ['L02', 'api', 'overloaded_error'],
      ['L04', 'api', 'expired'],
      ['L05', 'api', 'canceled'],
    ]);
    const next = await planRun(doc, result.state, SETTINGS);
    expect(next.send.map(({ section, change }) => [section.id, change])).toStrictEqual([
      ['L02', 'changed'],
      ['L04', 'new'],
      ['L05', 'new'],
    ]);
  });

  test('a succeeded result that fails the schema settles its cost with the schema result', async () => {
    const content = [{ type: 'text', text: '{}' }] as Anthropic.Message['content'];
    const h = harness({ items: () => [succeeded('L02', { content })] });
    okOf(await runBatch(inputOf(h.deps, { state: await storedState() })));
    expect(h.settles).toStrictEqual([[{ id: 'run1-L02', actual: BATCH_COST, result: 'schema' }]]);
  });

  test('a release settle carries no result', async () => {
    const { guard, settles } = harness();
    await releaseBatch({ sections: {}, batch: recordOf() }, guard, 'learner1');
    expect(settles.flat().some((cost) => 'result' in cost)).toBe(false);
  });

  test('a 4xx create error releases the reservation and removes the pending batch', async () => {
    const h = harness();
    const rejected = new APIError(400, { type: 'error', error: { type: 'invalid_request_error', message: 'bad' } }, 'bad', undefined);
    h.create.mockRejectedValueOnce(rejected);
    const result = errorOf(await runBatch(inputOf(h.deps, { doc: docOf(WITH_L04), state: await storedState() })));
    expect(result.error).toBe(rejected);
    expect(h.settles).toStrictEqual([zeros('run1', ['L02', 'L04'])]);
    expect(result.state.batch).toBeUndefined();
    expect(h.saves.at(-1)?.batch).toBeUndefined();
    expect(h.saves).toHaveLength(2);
    expect(result.report.sent).toStrictEqual([]);
  });

  test.each([
    ['a 500 API error', new APIError(500, { type: 'error', error: { type: 'api_error', message: 'down' } }, 'down', undefined)],
    ['a connection timeout', new APIConnectionTimeoutError()],
    ['a plain error', new Error('boom')],
  ])('any other create error keeps the reservation and the pending batch: %s', async (_name, thrown) => {
    const h = harness();
    h.create.mockRejectedValueOnce(thrown);
    const result = errorOf(await runBatch(inputOf(h.deps, { state: await storedState() })));
    expect(result.error).toBe(thrown);
    expect(h.settles).toStrictEqual([]);
    expect(result.state.batch?.sections).toHaveProperty('L02');
    expect(result.state.batch?.batchId).toBeUndefined();
    expect(h.saves).toHaveLength(1);
  });

  test('a run that dies after the create call leaves a pending batch, and the next run submits nothing', async () => {
    const h = harness();
    await runBatch(inputOf(h.deps, { state: await storedState() }));
    const pending = h.saves[0];
    if (pending === undefined) throw new Error('no pending save');
    const next = harness();
    const result = await runBatch(inputOf(next.deps, { state: pending, runId: 'run2' }));
    expect(result).toMatchObject({ ok: false, pending: pending.batch });
    expect(next.reserves).toStrictEqual([]);
    expect(next.create).not.toHaveBeenCalled();
    expect(next.retrieve).not.toHaveBeenCalled();
  });

  test('the submitting run collects a batch that ends before the deadline', async () => {
    const h = harness({ statuses: ['in_progress'] });
    const result = okOf(await runBatch(inputOf(h.deps, { state: await storedState() })));
    expect(h.wait.mock.calls).toStrictEqual([[60_000]]);
    expect(h.retrieve).toHaveBeenCalledTimes(2);
    expect(result.report.written).toStrictEqual(['L02']);
    expect(result.report.batchOpen).toBeUndefined();
  });

  test('a deadline before the first poll checks the status once', async () => {
    const h = harness({ statuses: ['in_progress'], deadline: START + POLL_MS - 1 });
    const result = okOf(await runBatch(inputOf(h.deps, { state: await storedState() })));
    expect(h.retrieve).toHaveBeenCalledTimes(1);
    expect(h.wait).not.toHaveBeenCalled();
    expect(result.report.batchOpen).toBe('msgbatch_1');
  });

  test.each([
    ['a pending record', recordOf()],
    ['an open record', recordOf({ batchId: 'msgbatch_0' })],
  ])('deleting a source releases the reservation of its batch and records no cost: %s', async (_name, record) => {
    const { guard, settles } = harness();
    const state: SourceState = { sections: { L01: { hash: 'h1' } }, batch: record };
    const released = await releaseBatch(state, guard, 'learner1');
    expect(settles).toStrictEqual([zeros('run0', ['L02', 'L04'])]);
    expect(released).toStrictEqual({ sections: { L01: { hash: 'h1' } } });
  });

  test('a batch older than the result retention is dropped with its reservation', async () => {
    const h = harness();
    const submittedAt = new Date(START - SETTINGS.resultRetentionMs - 1).toISOString();
    const state = { ...(await storedState()), batch: recordOf({ batchId: 'msgbatch_0', submittedAt }) };
    const result = okOf(await runBatch(inputOf(h.deps, { doc: docOf(LINES), state })));
    expect(h.settles).toStrictEqual([zeros('run0', ['L02', 'L04'])]);
    expect(h.retrieve).not.toHaveBeenCalled();
    expect(result.state.batch).toBeUndefined();
    expect(h.saves).toStrictEqual([await storedState()]);
  });

  test('a pending batch older than the lifetime is dropped with its reservation', async () => {
    const h = harness();
    const submittedAt = new Date(START - SETTINGS.pendingBatchLifetimeMs - 1).toISOString();
    const state = { ...(await storedState()), batch: recordOf({ submittedAt }) };
    const result = okOf(await runBatch(inputOf(h.deps, { state })));
    expect(h.settles[0]).toStrictEqual(zeros('run0', ['L02', 'L04']));
    expect(h.saves[0]).toStrictEqual(await storedState());
    expect(h.create).toHaveBeenCalledTimes(1);
    expect(result.report.written).toStrictEqual(['L02']);
  });

  test('a pending batch younger than the lifetime stays pending', async () => {
    const h = harness();
    const submittedAt = new Date(START - SETTINGS.pendingBatchLifetimeMs).toISOString();
    const state = { ...(await storedState()), batch: recordOf({ submittedAt }) };
    const result = await runBatch(inputOf(h.deps, { state }));
    expect('pending' in result).toBe(true);
    expect(h.settles).toStrictEqual([]);
  });

  test('a section edited during its batch is written with the hash it was built from', async () => {
    const { h, first } = await openRun();
    const edited = docOf([...LINES.slice(0, 3), 'cranberry', ...LINES.slice(4)]);
    const second = okOf(await runBatch(inputOf(h.deps, { doc: edited, state: first.state, runId: 'run2' })));
    expect(second.state.sections.L02).toStrictEqual({ hash: await hashSection('# Lesson 2\nblueberry') });
    const third = await planRun(edited, second.state, SETTINGS);
    expect(third.send.map(({ section, change }) => [section.id, change])).toStrictEqual([['L02', 'changed']]);
  });

  test('a failed settle at collect keeps the open batch', async () => {
    const { h, first } = await openRun();
    vi.mocked(h.guard.settle).mockRejectedValueOnce(new Error('store down'));
    const second = errorOf(await runBatch(inputOf(h.deps, { state: first.state, runId: 'run2' })));
    expect(second.state).toStrictEqual(first.state);
    expect(second.lessons).toStrictEqual([]);
    const third = okOf(await runBatch(inputOf(h.deps, { state: second.state, runId: 'run3' })));
    expect(third.report.written).toStrictEqual(['L02']);
    expect(h.settles).toStrictEqual([[{ id: 'run1-L02', actual: BATCH_COST, result: 'ok' }]]);
  });

  test('a lost state save after a settle lets the next run collect', async () => {
    const real = ledgerGuard();
    const h = harness({ statuses: ['in_progress'], deadline: START });
    const deps = { ...h.deps, guard: real.guard };
    const first = okOf(await runBatch(inputOf(deps, { state: await storedState() })));
    okOf(await runBatch(inputOf(deps, { state: first.state, runId: 'run2' })));
    const pricier = { ...deps, pricesOf: () => ({ ...PRICES, output: 30 }) };
    const third = okOf(await runBatch(inputOf(pricier, { state: first.state, runId: 'run3' })));
    expect(third.report.written).toStrictEqual(['L02']);
    expect(third.state.batch).toBeUndefined();
    expect(real.ledger().map(({ id, actual }) => [id, actual])).toStrictEqual([['run1-L02', BATCH_COST]]);
  });

  test('a lost state save after a release lets the next run drop the batch', async () => {
    const seeded = reserve(
      [],
      ['run0-L02', 'run0-L04'].map((id) => ({ id, model: MODEL, batch: true, reserved: 1 })),
      Number.POSITIVE_INFINITY,
    );
    if (!seeded.ok) throw new Error('the seed reservation was refused');
    const real = ledgerGuard(seeded.ledger);
    const h = harness({ failSaves: [0] });
    const deps = { ...h.deps, guard: real.guard };
    const submittedAt = new Date(START - SETTINGS.resultRetentionMs - 1).toISOString();
    const state = { ...(await storedState()), batch: recordOf({ batchId: 'msgbatch_0', submittedAt }) };
    await expect(runBatch(inputOf(deps, { doc: docOf(LINES), state }))).rejects.toThrow('disk full');
    const next = okOf(await runBatch(inputOf(deps, { doc: docOf(LINES), state, runId: 'run2' })));
    expect(next.state.batch).toBeUndefined();
    expect(real.ledger().map(({ id, actual }) => [id, actual])).toStrictEqual([
      ['run0-L02', 0],
      ['run0-L04', 0],
    ]);
  });

  test('a result with a custom id outside the record throws before any settle', async () => {
    const h = harness({ items: () => [succeeded('L02'), succeeded('L99')] });
    await expect(runBatch(inputOf(h.deps, { state: await storedState() }))).rejects.toThrow('"L99"');
    expect(h.settles).toStrictEqual([]);
  });

  test('a section removed from the doc during its batch gets its lesson from the record fields', async () => {
    const { h, first } = await openRun({ doc: docOf(WITH_L04) });
    const second = okOf(await runBatch(inputOf(h.deps, { doc: docOf(CHANGED_L02), state: first.state, runId: 'run2' })));
    const l04 = second.lessons.find(({ sectionId }) => sectionId === 'L04')?.stored.lesson;
    expect(l04 && [l04.id, l04.title, l04.order]).toStrictEqual(['L04', 'Lesson 4', 4]);
    expect(second.state.sections.L04).toStrictEqual({ hash: await hashSection('# Lesson 4\nelderberry') });
  });

  test('a first import batch reserves on the first import budget', async () => {
    const h = harness();
    await runBatch(inputOf(h.deps, { doc: docOf(LINES), state: { sections: {} } }));
    expect(h.reserves.map(({ budget, counts }) => [budget, counts])).toStrictEqual([['firstImport', { daily: 0, burst: 0 }]]);
  });

  test('a first import reserve gets the trigger of the run', async () => {
    const h = harness();
    await runBatch(inputOf(h.deps, { doc: docOf(LINES), state: { sections: {} }, trigger: 'deferred' }));
    expect(h.reserves.map(({ budget, trigger }) => [budget, trigger])).toStrictEqual([['firstImport', 'deferred']]);
  });

  test('a run without a trigger reserves with no trigger', async () => {
    const h = harness();
    await runBatch(inputOf(h.deps, { doc: docOf(LINES), state: { sections: {} } }));
    expect(h.reserves[0]).not.toHaveProperty('trigger');
  });

  test('a new section with a stored lesson keeps the entry ids of that lesson', async () => {
    const h = harness();
    const result = okOf(await runBatch(inputOf(h.deps, { doc: docOf(WITH_L04), state: await storedState(), previous: () => storedLesson(renamed) })));
    const firstItem = (id: string) => result.lessons.find(({ sectionId }) => sectionId === id)?.stored.lesson.items[0]?.id;
    expect(firstItem('L04')).toBe('L01-v09');
    expect(firstItem('L02')).toBe('L01-v09');
  });

  test('a new section with no stored lesson is checked without a previous lesson', async () => {
    const h = harness();
    const previous = (id: string) => (id === 'L02' ? storedLesson(renamed) : undefined);
    const result = okOf(await runBatch(inputOf(h.deps, { doc: docOf(WITH_L04), state: await storedState(), previous })));
    const firstItem = (id: string) => result.lessons.find(({ sectionId }) => sectionId === id)?.stored.lesson.items[0]?.id;
    expect(firstItem('L04')).toBe('L01-v01');
    expect(firstItem('L02')).toBe('L01-v09');
  });

  test('collect prices each result with the model of the record', async () => {
    const { h, first } = await openRun();
    const pricesOf = vi.fn((_model: string) => PRICES);
    await runBatch(inputOf({ ...h.deps, pricesOf }, { state: first.state, runId: 'run2', settings: { ...SETTINGS, model: OPUS } }));
    expect(pricesOf.mock.calls).toStrictEqual([[MODEL]]);
  });

  test('a failed save of the pending batch releases the reservation', async () => {
    const h = harness({ failSaves: [0] });
    const state = await storedState();
    const result = errorOf(await runBatch(inputOf(h.deps, { doc: docOf(WITH_L04), state })));
    expect(h.settles).toStrictEqual([zeros('run1', ['L02', 'L04'])]);
    expect(h.create).not.toHaveBeenCalled();
    expect(result.state).toStrictEqual(state);
    expect(result.report.sent).toStrictEqual([]);
  });

  test('a throw from the reserve keeps the count failures and creates no batch', async () => {
    const h = harness();
    const thrown = new Error('store down');
    vi.mocked(h.guard.reserve).mockRejectedValueOnce(thrown);
    h.countTokens.mockRejectedValueOnce(new APIConnectionError({ message: 'offline' }));
    const result = errorOf(await runBatch(inputOf(h.deps, { doc: docOf(WITH_L04), state: await storedState() })));
    expect(result.error).toBe(thrown);
    expect(result.report.failures).toStrictEqual([{ sectionId: 'L02', kind: 'api' }]);
    expect(result.report.sent).toStrictEqual([]);
    expect(result.state.batch).toBeUndefined();
    expect(h.create).not.toHaveBeenCalled();
    expect(h.saves).toStrictEqual([]);
  });

  test('an errored result of a changed section needs no stored lesson', async () => {
    const state = await storedState();
    const { h, first } = await openRun({ state }, { items: () => [errored('L02')] });
    const second = okOf(await runBatch(inputOf(h.deps, { state: first.state, runId: 'run2', previous: () => undefined })));
    expect(h.settles).toStrictEqual([failedZeros('run1', ['L02'])]);
    expect(second.state.sections.L02).toStrictEqual(state.sections.L02);
    expect(second.state.batch).toBeUndefined();
  });

  test('a succeeded result of a changed section without a stored lesson keeps the open batch', async () => {
    const { h, first } = await openRun();
    const second = errorOf(await runBatch(inputOf(h.deps, { state: first.state, runId: 'run2', previous: () => undefined })));
    expect(String(second.error)).toContain('"L02"');
    expect(second.state).toStrictEqual(first.state);
    expect(h.settles).toStrictEqual([]);
  });

  test('a batch whose token counts all failed reserves nothing', async () => {
    const h = harness();
    h.countTokens.mockRejectedValue(new APIConnectionError({ message: 'offline' }));
    const result = okOf(await runBatch(inputOf(h.deps, { doc: docOf(WITH_L04), state: await storedState() })));
    expect(h.reserves).toStrictEqual([]);
    expect(h.create).not.toHaveBeenCalled();
    expect(result.report.failures).toStrictEqual([
      { sectionId: 'L02', kind: 'api' },
      { sectionId: 'L04', kind: 'api' },
    ]);
    expect(result.state.batch).toBeUndefined();
  });

  test('a record section with no result settles at 0 and stays changed', async () => {
    const state = await storedState();
    const h = harness({ items: () => [succeeded('L04')] });
    const result = okOf(await runBatch(inputOf(h.deps, { doc: docOf(WITH_L04), state })));
    expect(h.settles).toStrictEqual([
      [
        { id: 'run1-L02', actual: 0, result: 'api' },
        { id: 'run1-L04', actual: BATCH_COST, result: 'ok' },
      ],
    ]);
    expect(result.state.sections.L02).toStrictEqual(state.sections.L02);
    expect(result.report.batch?.results[0]).toMatchObject({ id: 'L02', kind: 'api', type: 'missing' });
  });
});
