import type Anthropic from '@anthropic-ai/sdk';
import { lessonSchema } from '@repentitor/core/lesson/schema';
import { describe, expect, test, vi } from 'vitest';
import lessonSeed from '../../../seed/L01.json' with { type: 'json' };
import { type BatchesApi, collectBatch, submitBatch } from './batch.ts';
import { buildParams, type MessagesApi, type ModelCall, type TokenUsage } from './client.ts';
import type { ResponseContext } from './failure.ts';
import type { Ledger } from './ledger.ts';

const SONNET = 'claude-sonnet-test';
const OPUS = 'claude-opus-test';
const CREATED = '2026-11-19T10:00:00+01:00';
const ENDED = '2026-11-19T10:42:00+01:00';

const call = (model: string, text: string): ModelCall => ({
  model,
  effort: 'high',
  system: [{ type: 'text', text: 'prompt', cache_control: { type: 'ephemeral' } }],
  messages: [{ role: 'user', content: [{ type: 'text', text }] }],
});

const callL01 = call(SONNET, 'section L01');
const callH01 = call(OPUS, 'section H01');

const requests = [
  { id: 'L01', call: callL01 },
  { id: 'H01', call: callH01 },
];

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

const succeeded = (custom_id: string, patch: Partial<Anthropic.Message> = {}): Anthropic.Messages.MessageBatchIndividualResponse => ({
  custom_id,
  result: { type: 'succeeded', message: message(patch) },
});

const failed = (custom_id: string, type: 'expired' | 'canceled'): Anthropic.Messages.MessageBatchIndividualResponse => ({
  custom_id,
  result: { type },
});

const errored = (custom_id: string): Anthropic.Messages.MessageBatchIndividualResponse => ({
  custom_id,
  result: {
    type: 'errored',
    error: { type: 'error', request_id: null, error: { type: 'overloaded_error', message: 'overloaded' } },
  },
});

const batchState = (status: 'in_progress' | 'ended', endedAt: string | null = status === 'ended' ? ENDED : null) => ({
  id: 'msgbatch_1',
  processing_status: status,
  created_at: CREATED,
  ended_at: endedAt,
});

const stubBatches = (states = [batchState('ended')], items: Anthropic.Messages.MessageBatchIndividualResponse[] = []) => {
  const create = vi.fn(async () => ({ id: 'msgbatch_1' }));
  const retrieve = vi.fn();
  for (const state of states) retrieve.mockResolvedValueOnce(state);
  const results = vi.fn(async () =>
    (async function* () {
      yield* items;
    })(),
  );
  return { batches: { create, retrieve, results } as unknown as BatchesApi, create, retrieve, results };
};

const stubMessages = () => {
  const countTokens = vi.fn(async () => ({ input_tokens: 1234 }));
  return { messages: { countTokens } as unknown as MessagesApi, countTokens };
};

const submit = (patch: { ledger?: Ledger; ceiling?: number; requests?: typeof requests } = {}) => {
  const { messages, countTokens } = stubMessages();
  const { batches, create } = stubBatches();
  const maxCost = vi.fn(() => 0.5);
  const save = vi.fn();
  const run = submitBatch({ messages, batches, requests, ledger: [], ceiling: 10, maxCost, save, ...patch });
  return { run, countTokens, create, maxCost, save };
};

const openLedger: Ledger = [
  { id: 'L01', model: 'claude-full-test', batch: false, reserved: 1, actual: 0.9 },
  { id: 'batch-L01', model: SONNET, batch: true, reserved: 0.5 },
  { id: 'batch-H01', model: OPUS, batch: true, reserved: 0.5 },
];

const seedFields = { id: 'L01', kind: 'lesson', number: 1, title: 'Lesson 1', order: 1 } as const;

const prices: Record<string, number> = { [SONNET]: 0.1, [OPUS]: 0.3 };

const collect = (
  items: Anthropic.Messages.MessageBatchIndividualResponse[],
  states = [batchState('ended')],
  context: (customId: string) => ResponseContext = () => ({ fields: seedFields, previous: null }),
) => {
  const { batches, retrieve } = stubBatches(states, items);
  const cost = vi.fn((model: string, _usage: TokenUsage) => prices[model] ?? Number.NaN);
  const wait = vi.fn(async () => {});
  const save = vi.fn();
  const saveRaw = vi.fn();
  const run = collectBatch({ batches, batchId: 'msgbatch_1', load: () => openLedger, cost, context, wait, save, saveRaw });
  return { run, retrieve, cost, wait, save, saveRaw };
};

describe('submitBatch', () => {
  test('submitBatch sends each request as its custom id and the built params', async () => {
    const { run, create } = submit();
    await expect(run).resolves.toMatchObject({ ok: true, batchId: 'msgbatch_1' });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]).toStrictEqual([
      {
        requests: [
          { custom_id: 'L01', params: buildParams(callL01) },
          { custom_id: 'H01', params: buildParams(callH01) },
        ],
      },
    ]);
  });

  test('submitBatch reserves every request at the passed-in maximum cost before create', async () => {
    const { run, maxCost, save, create } = submit();
    const result = await run;
    expect(maxCost.mock.calls).toStrictEqual([
      [SONNET, 1234, 64000],
      [OPUS, 1234, 64000],
    ]);
    const expected = [
      { id: 'batch-L01', model: SONNET, batch: true, reserved: 0.5 },
      { id: 'batch-H01', model: OPUS, batch: true, reserved: 0.5 },
    ];
    expect(save.mock.calls).toStrictEqual([[expected]]);
    expect(result).toStrictEqual({ ok: true, batchId: 'msgbatch_1', ledger: expected });
    expect(save.mock.invocationCallOrder[0]).toBeLessThan(create.mock.invocationCallOrder[0] ?? 0);
  });

  test('submitBatch does not submit when the reservation passes the ceiling', async () => {
    const { run, create, save } = submit({ ceiling: 0.5 });
    await expect(run).resolves.toStrictEqual({ ok: false, remaining: 0.5 });
    expect(create).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  test('submitBatch throws on an invalid custom id', async () => {
    const { run, countTokens, create } = submit({ requests: [{ id: 'L 01', call: callL01 }] });
    await expect(run).rejects.toThrow(/L 01/);
    expect(countTokens).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  test('submitBatch prefixes ledger ids, so a Full run id for the same section does not clash', async () => {
    const full = { id: 'L01', model: SONNET, batch: false, reserved: 1, actual: 0.8 };
    const { run } = submit({ ledger: [full] });
    await expect(run).resolves.toMatchObject({ ok: true, ledger: [full, { id: 'batch-L01' }, { id: 'batch-H01' }] });
  });
});

describe('collectBatch', () => {
  test('collectBatch waits until the batch has ended', async () => {
    const { run, retrieve, wait } = collect(
      [succeeded('L01'), succeeded('H01')],
      [batchState('in_progress'), batchState('in_progress'), batchState('ended')],
    );
    await run;
    expect(retrieve).toHaveBeenCalledTimes(3);
    expect(retrieve).toHaveBeenCalledWith('msgbatch_1');
    expect(wait).toHaveBeenCalledTimes(2);
  });

  test('collectBatch throws when an ended batch has no end time', async () => {
    const { run } = collect([], [batchState('ended', null)]);
    await expect(run).rejects.toThrow(/msgbatch_1/);
  });

  test('collectBatch throws when a result has no ledger entry', async () => {
    const { run } = collect([succeeded('L99')]);
    await expect(run).rejects.toThrow('"batch-L99"');
  });

  test('collectBatch records the code fields a succeeded result differs in', async () => {
    const { run } = collect([succeeded('L01'), errored('H01')], [batchState('ended')], (customId) => ({
      fields: customId === 'L01' ? { ...seedFields, order: 99 } : seedFields,
      previous: null,
    }));
    const { report } = await run;
    expect(report.results[0]).toMatchObject({ id: 'L01', differed: ['order'] });
    expect(report.results[1]).not.toHaveProperty('differed');
  });

  test('collectBatch gives an unchanged entry of a changed section its previous id', async () => {
    const renamed = {
      ...lessonSeed,
      items: lessonSeed.items.map((item, index) => (index === 0 ? { ...item, id: 'L01-v09' } : item)),
      exercises: lessonSeed.exercises.map((exercise) =>
        'itemId' in exercise && exercise.itemId === 'L01-v01' ? { ...exercise, itemId: 'L01-v09' } : exercise,
      ),
    };
    const content = [{ type: 'text', text: JSON.stringify(renamed) }] as Anthropic.Message['content'];
    const previous = lessonSchema.parse(lessonSeed);
    const { run } = collect([succeeded('L01', { content })], [batchState('ended')], () => ({ fields: seedFields, previous }));
    const { report } = await run;
    const outcome = report.results[0]?.outcome;
    expect(outcome?.kind === 'lesson' && outcome.lesson.items[0]?.id).toBe('L01-v01');
  });

  test('collectBatch reports the counts of differed code fields and cleaned lessons', async () => {
    const { run } = collect([succeeded('L01'), succeeded('H01')], [batchState('ended')], (customId) => ({
      fields: customId === 'L01' ? { ...seedFields, order: 99 } : seedFields,
      previous: null,
    }));
    const { report } = await run;
    expect(report.checks.codeFields.order).toBe(1);
    expect(report.checks.cleaned).toBe(0);
  });

  test('collectBatch matches results by custom id', async () => {
    const { run, cost } = collect([succeeded('H01'), succeeded('L01')]);
    const { report } = await run;
    expect(cost.mock.calls.map(([model]) => model)).toStrictEqual([OPUS, SONNET]);
    expect(report.results.map(({ id, cost }) => ({ id, cost }))).toStrictEqual([
      { id: 'H01', cost: 0.3 },
      { id: 'L01', cost: 0.1 },
    ]);
  });

  test('collectBatch reports an expired request as an api failure and settles it at 0', async () => {
    const { run } = collect([succeeded('L01'), failed('H01', 'expired')]);
    const { ledger, report } = await run;
    expect(report.results[1]).toStrictEqual({ id: 'H01', outcome: { kind: 'api', type: 'expired' }, usage: null, cost: 0 });
    expect(report.expired).toStrictEqual(['H01']);
    expect(ledger.find(({ id }) => id === 'batch-H01')?.actual).toBe(0);
  });

  test('collectBatch reports errored and canceled requests with their type', async () => {
    const { run } = collect([errored('L01'), failed('H01', 'canceled')]);
    const { report } = await run;
    expect(report.results.map(({ outcome }) => outcome)).toStrictEqual([
      { kind: 'api', type: 'overloaded_error' },
      { kind: 'api', type: 'canceled' },
    ]);
    expect(report.expired).toStrictEqual([]);
  });

  test('collectBatch saves each raw result before it saves the ledger', async () => {
    const items = [succeeded('L01'), failed('H01', 'expired')];
    const { run, save, saveRaw } = collect(items);
    await run;
    expect(saveRaw.mock.calls).toStrictEqual(items.map(({ custom_id, result }) => [custom_id, result]));
    expect(saveRaw.mock.invocationCallOrder.at(-1)).toBeLessThan(save.mock.invocationCallOrder[0] ?? 0);
  });

  test('collectBatch settles every entry and saves the ledger once', async () => {
    const { run, save } = collect([failed('H01', 'expired'), errored('L01')]);
    const { ledger } = await run;
    expect(ledger.filter(({ batch, actual }) => batch && actual === undefined)).toStrictEqual([]);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(ledger);
    expect(ledger[0]).toStrictEqual(openLedger[0]);
  });

  test('collectBatch reports run time, cost and cache tokens', async () => {
    const { run } = collect([
      succeeded('L01'),
      succeeded('H01', { usage: usage({ cache_creation_input_tokens: 0, cache_read_input_tokens: 5000 }) }),
    ]);
    const { report } = await run;
    expect(report.runTimeMs).toBe(2_520_000);
    expect(report.cost).toBeCloseTo(0.4, 10);
    expect(report.cacheWriteTokens).toBe(2000);
    expect(report.cacheReadTokens).toBe(8000);
    expect(report.results[0]?.usage).toStrictEqual({ input: 10, output: 500, cacheWrite: 2000, cacheRead: 3000, thinking: 300 });
    expect(report.results[0]?.outcome.kind).toBe('lesson');
  });

  test('collectBatch classifies a succeeded refusal', async () => {
    const { run } = collect([
      succeeded('L01', {
        stop_reason: 'refusal',
        stop_details: { type: 'refusal', category: 'cyber', explanation: null },
      }),
      failed('H01', 'expired'),
    ]);
    const { ledger, report } = await run;
    expect(report.results[0]?.outcome).toStrictEqual({ kind: 'refusal', category: 'cyber' });
    expect(ledger.find(({ id }) => id === 'batch-L01')?.actual).toBe(0.1);
  });
});
