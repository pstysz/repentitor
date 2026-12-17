import type Anthropic from '@anthropic-ai/sdk';
import type { GoogleDoc } from '@repentitor/core/lesson/flatten';
import { hashSection } from '@repentitor/core/lesson/hash';
import { lessonSchema } from '@repentitor/core/lesson/schema';
import { describe, expect, test, vi } from 'vitest';
import lessonSeed from '../../../seed/L01.json' with { type: 'json' };
import { type BatchDeps, type BatchesApi, POLL_MS } from './batch.ts';
import type { MessagesApi } from './client.ts';
import type { ActualCost, CostGuard, ReserveCall, Trigger } from './guard.ts';
import type { PipelineSettings } from './models.ts';
import { type PathInput, runPath } from './path.ts';
import type { BatchRecord, SourceState, StoredLesson } from './run.ts';

type Item = Anthropic.Messages.MessageBatchIndividualResponse;

const MODEL = 'claude-sonnet-5-5';
const START = Date.parse('2026-11-28T10:00:00+01:00');
const CREATED = '2026-11-28T10:00:00+01:00';
const ENDED = '2026-11-28T10:42:00+01:00';

const SETTINGS: PipelineSettings = {
  allowlist: [MODEL],
  model: MODEL,
  effort: 'medium',
  maxTokens: 32000,
  firstImportSize: 2,
  callTimeoutMs: 300000,
  pendingBatchLifetimeMs: 90_000_000,
  shortSectionThreshold: 0,
  resultRetentionMs: 2_505_600_000,
};

const docOf = (lines: string[]): GoogleDoc => ({
  body: {
    content: lines.map((line) => ({
      paragraph: { elements: [{ textRun: { content: `${line}\n`, textStyle: {} } }], paragraphStyle: {} },
    })),
  },
});

const LINES = ['# Lesson 1', 'apple', '# Lesson 2', 'banana', '# HOMEWORK 1', 'cherry', '# Lesson 3', 'date'];
const CHANGED_L02 = [...LINES.slice(0, 3), 'blueberry', ...LINES.slice(4)];
const BESIDE_BATCH = [...CHANGED_L02.slice(0, 7), 'dates', '# Lesson 4', 'elderberry'];

const storedState = async (): Promise<SourceState> => {
  const texts = { L01: '# Lesson 1\napple', L02: '# Lesson 2\nbanana', H01: '# HOMEWORK 1\ncherry', L03: '# Lesson 3\ndate' };
  const sections: SourceState['sections'] = {};
  for (const [id, text] of Object.entries(texts)) sections[id] = { hash: await hashSection(text) };
  return { sections };
};

const lesson = lessonSchema.parse(lessonSeed);

const at = lessonSeed.items.findIndex((item) => item.kind === 'correction');
const CLEANED: Anthropic.Message['content'] = [
  {
    type: 'text',
    text: JSON.stringify({
      ...lessonSeed,
      items: lessonSeed.items.map((item, index) => (index === at ? { ...item, en: '', context: '', wrong: '' } : item)),
    }),
  },
] as Anthropic.Message['content'];

const usage = (): Anthropic.Usage => ({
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

const harness = (
  options: {
    statuses?: ('in_progress' | 'ended')[];
    items?: (submitted: string[]) => Item[];
    streamed?: Partial<Anthropic.Message>;
    refuseSingle?: number;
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
      const single = call.entries[0]?.batch === false;
      if (single && options.refuseSingle !== undefined) return { ok: false as const, remaining: options.refuseSingle };
      return { ok: true as const };
    }),
    settle: vi.fn(async ({ costs }: { costs: readonly ActualCost[] }) => {
      settles.push([...costs]);
    }),
  };
  const countTokens = vi.fn(async (_params: unknown) => ({ input_tokens: 1234 }));
  const stream = vi.fn((_params: unknown, _requestOptions?: { signal?: AbortSignal }) => ({
    finalMessage: async () => message(options.streamed),
    on: () => undefined,
    currentMessage: undefined,
  }));
  let submitted: string[] = [];
  const create = vi.fn(async (body: { requests: { custom_id: string }[] }) => {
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
    saves.push(structuredClone(state));
  });
  const wait = vi.fn(async (ms: number) => {
    time += ms;
  });
  const messages = { countTokens, stream } as unknown as MessagesApi;
  const deps: BatchDeps = {
    messages,
    batches: { create, retrieve, results } as unknown as BatchesApi,
    guard,
    pricesOf: () => ({ input: 3, output: 15, cacheWrite5m: 3.75, cacheRead: 0.3 }),
    batchFactor: 0.5,
    now: () => time,
    wait,
    deadline: START + 10 * POLL_MS,
    save,
  };
  const single = { messages, guard, maxCost: () => 1, cost: () => 0.01 };
  return { deps, single, guard, reserves, settles, stream, create, retrieve, results, saves, wait };
};

const storedLesson = (): StoredLesson => ({ lesson, hash: 'stored', promptVersion: 2 });

const inputOf = (h: ReturnType<typeof harness>, patch: Partial<PathInput> & Pick<PathInput, 'state' | 'trigger'>): PathInput => ({
  doc: docOf(CHANGED_L02),
  settings: SETTINGS,
  prompt: { version: 3, body: 'Build the lesson.' },
  profile: { firstName: 'Ada', nativeLanguage: 'Polish', level: 'B1', interests: ['music'] },
  date: '2026-11-28',
  runId: 'run1',
  learner: 'learner1',
  previous: () => storedLesson(),
  batch: h.deps,
  single: h.single,
  ...patch,
});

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

const collected = () => [succeeded('L02'), succeeded('L04')];

const withRecord = async (patch: Partial<BatchRecord>): Promise<SourceState> => ({ ...(await storedState()), batch: recordOf(patch) });

const singleIds = (reserves: readonly ReserveCall[]) => reserves.flatMap(({ entries }) => entries.filter(({ batch }) => !batch).map(({ id }) => id));

describe('runPath', () => {
  test('a schedule run takes the Batch path', async () => {
    const h = harness();
    await runPath(inputOf(h, { trigger: 'schedule', state: await storedState() }));
    expect(h.create).toHaveBeenCalledTimes(1);
    expect(h.stream).not.toHaveBeenCalled();
  });

  test('a Doc link to a legacy source takes the Batch path and Refresh takes single calls', async () => {
    const legacy: SourceState = { sections: { L01: {}, L02: {} } };
    const doc = docOf(LINES.slice(0, 4));
    const link = harness();
    await runPath(inputOf(link, { trigger: 'link', state: legacy, doc }));
    expect(link.create).toHaveBeenCalledTimes(1);
    expect(link.stream).not.toHaveBeenCalled();
    const refresh = harness();
    await runPath(inputOf(refresh, { trigger: 'refresh', state: legacy, doc }));
    expect(refresh.stream).toHaveBeenCalledTimes(2);
    expect(refresh.create).not.toHaveBeenCalled();
  });

  test('a Doc link to a source that copied a section state takes the Batch path on the sync budget', async () => {
    const h = harness();
    await runPath(inputOf(h, { trigger: 'link', state: await storedState() }));
    expect(h.create).toHaveBeenCalledTimes(1);
    expect(h.stream).not.toHaveBeenCalled();
    expect(h.reserves.map(({ budget, trigger }) => ({ budget, trigger }))).toStrictEqual([{ budget: 'sync', trigger: 'link' }]);
  });

  test('a Refresh run takes single calls', async () => {
    const h = harness();
    await runPath(inputOf(h, { trigger: 'refresh', state: await storedState() }));
    expect(h.reserves).toHaveLength(1);
    expect(h.reserves[0]?.entries.map(({ batch }) => batch)).toStrictEqual([false]);
    expect(h.stream).toHaveBeenCalledTimes(1);
    expect(h.create).not.toHaveBeenCalled();
  });

  test('a Refresh run does not send a marked section with a matching hash', async () => {
    const h = harness();
    const state = await storedState();
    state.sections.L02 = { ...state.sections.L02, regenerate: true };
    const result = await runPath(inputOf(h, { trigger: 'refresh', state, doc: docOf(LINES) }));
    expect(h.stream).not.toHaveBeenCalled();
    expect(h.create).not.toHaveBeenCalled();
    expect(result.state.sections.L02?.regenerate).toBe(true);
  });

  test('a schedule run sends a marked section with a matching hash on the Batch path', async () => {
    const h = harness();
    const state = await storedState();
    state.sections.L02 = { ...state.sections.L02, regenerate: true };
    const result = await runPath(inputOf(h, { trigger: 'schedule', state, doc: docOf(LINES) }));
    expect(h.create).toHaveBeenCalledTimes(1);
    expect(h.stream).not.toHaveBeenCalled();
    expect(result.report.written).toStrictEqual(['L02']);
    expect(result.state.sections.L02).toStrictEqual({ hash: await hashSection('# Lesson 2\nbanana') });
  });

  test.each<Trigger>(['schedule', 'refresh'])('a first import takes the Batch path on either trigger: %s', async (trigger) => {
    const h = harness();
    await runPath(inputOf(h, { trigger, state: { sections: {} }, doc: docOf(LINES) }));
    expect(h.create).toHaveBeenCalledTimes(1);
    expect(h.stream).not.toHaveBeenCalled();
  });

  test('a deferred first import takes the Batch path and reserves with the trigger', async () => {
    const h = harness();
    await runPath(inputOf(h, { trigger: 'deferred', state: { sections: {} }, doc: docOf(LINES) }));
    expect(h.create).toHaveBeenCalledTimes(1);
    expect(h.stream).not.toHaveBeenCalled();
    expect(h.reserves.map(({ budget, trigger }) => [budget, trigger])).toStrictEqual([['firstImport', 'deferred']]);
  });

  test('Refresh with an ended open batch collects it and sends single calls only for sections outside it', async () => {
    const h = harness({ items: collected });
    const state = await withRecord({ batchId: 'msgbatch_0' });
    const result = await runPath(inputOf(h, { trigger: 'refresh', state, doc: docOf(BESIDE_BATCH) }));
    expect(h.results).toHaveBeenCalledTimes(1);
    expect(h.stream).toHaveBeenCalledTimes(1);
    expect(singleIds(h.reserves)).toStrictEqual(['run1-L03']);
    expect(result.lessons.map(({ sectionId }) => sectionId)).toStrictEqual(['L02', 'L04', 'L03']);
    expect(result.state.batch).toBeUndefined();
  });

  test('Refresh with an open batch that has not ended keeps it and sends single calls outside it', async () => {
    const h = harness({ statuses: ['in_progress'] });
    const state = await withRecord({ batchId: 'msgbatch_1' });
    const result = await runPath(inputOf(h, { trigger: 'refresh', state, doc: docOf(BESIDE_BATCH) }));
    expect(h.retrieve).toHaveBeenCalledTimes(1);
    expect(h.wait).not.toHaveBeenCalled();
    expect(result.report.batchOpen).toBe('msgbatch_1');
    expect(result.state.batch).toStrictEqual(state.batch);
    expect(singleIds(h.reserves)).toStrictEqual(['run1-L03']);
    expect(h.stream).toHaveBeenCalledTimes(1);
  });

  test('Refresh with a pending batch sends nothing and returns the pending batch', async () => {
    const h = harness();
    const state = await withRecord({});
    const result = await runPath(inputOf(h, { trigger: 'refresh', state }));
    expect(result).toMatchObject({ ok: false, pending: state.batch });
    expect(h.stream).not.toHaveBeenCalled();
    expect(h.create).not.toHaveBeenCalled();
  });

  test('Refresh with a stale batch releases it and sends single calls', async () => {
    const h = harness();
    const submittedAt = new Date(START - SETTINGS.resultRetentionMs - 1).toISOString();
    const state = await withRecord({ batchId: 'msgbatch_0', submittedAt });
    const result = await runPath(inputOf(h, { trigger: 'refresh', state }));
    expect(h.settles[0]).toStrictEqual([
      { id: 'run0-L02', actual: 0 },
      { id: 'run0-L04', actual: 0 },
    ]);
    expect(h.saves[0]).toStrictEqual(await storedState());
    expect(h.retrieve).not.toHaveBeenCalled();
    expect(h.stream).toHaveBeenCalledTimes(1);
    expect(h.create).not.toHaveBeenCalled();
    expect(result.state.batch).toBeUndefined();
  });

  test('the merged report adds the counts of both parts', async () => {
    const h = harness({ items: () => [succeeded('L02', { content: CLEANED }), succeeded('L04')], streamed: { content: CLEANED } });
    const state = await withRecord({ batchId: 'msgbatch_0' });
    const result = await runPath(inputOf(h, { trigger: 'refresh', state, doc: docOf(BESIDE_BATCH) }));
    expect(result.report.checks).toStrictEqual({ codeFields: { id: 3, kind: 0, number: 3, title: 3, order: 3 }, cleaned: 2 });
    expect(result.report.sent).toStrictEqual(['L02', 'L04', 'L03']);
    expect(result.report.written).toStrictEqual(['L02', 'L04', 'L03']);
    expect(result.report.batch?.results.map(({ id }) => id)).toStrictEqual(['L02', 'L04']);
  });

  test('a collected section whose text has not changed since submit is listed once', async () => {
    const h = harness({ items: collected });
    const sections = recordOf().sections;
    const state = await withRecord({
      batchId: 'msgbatch_0',
      sections: {
        L02: { ...sections.L02, hash: await hashSection('# Lesson 2\nblueberry') },
        L04: { ...sections.L04, hash: await hashSection('# Lesson 4\nelderberry') },
      } as BatchRecord['sections'],
    });
    const result = await runPath(inputOf(h, { trigger: 'refresh', state, doc: docOf(BESIDE_BATCH) }));
    expect(result.report.written).toStrictEqual(['L02', 'L04', 'L03']);
    expect(result.report.unchanged).toStrictEqual(['L01', 'H01']);
  });

  test('a collected section that reaches the hold count is held once', async () => {
    const hash = await hashSection('# Lesson 2\nblueberry');
    const refusal = { stop_reason: 'refusal', stop_details: { type: 'refusal', category: 'cyber', explanation: null } } as const;
    const h = harness({ items: () => [succeeded('L02', refusal)] });
    const stored = await storedState();
    const state: SourceState = {
      sections: { ...stored.sections, L02: { ...stored.sections.L02, failures: { hash, count: 2 } } },
      batch: recordOf({ batchId: 'msgbatch_0', sections: { L02: { ...recordOf().sections.L02, hash } } as BatchRecord['sections'] }),
    };
    const result = await runPath(inputOf(h, { trigger: 'refresh', state, doc: docOf(BESIDE_BATCH) }));
    expect(result.report.held).toStrictEqual(['L02']);
    expect(result.report.failures).toStrictEqual([{ sectionId: 'L02', kind: 'refusal' }]);
    expect(result.report.unchanged).toStrictEqual(['L01', 'H01']);
  });

  test('a failed collect returns its result and sends no single calls', async () => {
    const h = harness({ items: collected });
    vi.mocked(h.guard.settle).mockRejectedValueOnce(new Error('store down'));
    const state = await withRecord({ batchId: 'msgbatch_0' });
    const result = await runPath(inputOf(h, { trigger: 'refresh', state, doc: docOf(BESIDE_BATCH) }));
    expect(result).toMatchObject({ ok: false, error: new Error('store down') });
    expect(result.state).toStrictEqual(state);
    expect(result.lessons).toStrictEqual([]);
    expect(h.stream).not.toHaveBeenCalled();
  });

  test('a refused single call after a collect keeps the collected lessons', async () => {
    const h = harness({ items: collected, refuseSingle: 0.25 });
    const state = await withRecord({ batchId: 'msgbatch_0' });
    const result = await runPath(inputOf(h, { trigger: 'refresh', state, doc: docOf(BESIDE_BATCH) }));
    expect(result).toMatchObject({ ok: false, remaining: 0.25 });
    expect(result.lessons.map(({ sectionId }) => sectionId)).toStrictEqual(['L02', 'L04']);
    expect(h.stream).not.toHaveBeenCalled();
  });
});
