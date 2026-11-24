import { existsSync, mkdirSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type Anthropic from '@anthropic-ai/sdk';
import { lessonSchema } from '@repentitor/core/lesson/schema';
import type { BatchesApi } from '@repentitor/pipeline/batch';
import type { MessagesApi } from '@repentitor/pipeline/client';
import { readLedger, writeLedger } from '@repentitor/pipeline/ledger';
import { readPrices } from '@repentitor/pipeline/prices';
import { describe, expect, test, vi } from 'vitest';
import lessonSeed from '../../seed/L01.json' with { type: 'json' };
import { collectPlanned, listBatches, submitPlanned } from './batch-run.ts';
import { MODELS, type PlannedCall } from './plan.ts';
import { rawPath, readRecords, recordPath } from './store.ts';

const prices = readPrices();

const PROMPT_TOKENS = 5000;
const CREATED = '2026-11-19T10:00:00+01:00';
const ENDED = '2026-11-19T10:42:00+01:00';
const USAGE = { input_tokens: 1000, output_tokens: 2000, cache_creation_input_tokens: 3000, cache_read_input_tokens: 4000 };
const SONNET_COST = (1000 * 2 + 2000 * 10 + 3000 * 2.5 + 4000 * 0.1) / 1e6;
const SONNET_BATCH_COST = SONNET_COST * prices.batchFactor;
const SONNET_BATCH_RESERVED = ((PROMPT_TOKENS * 2.5 + 64000 * 10) / 1e6) * prices.batchFactor;

const planned = (id: string, patch: Partial<PlannedCall> = {}): PlannedCall => ({
  id,
  run: 'batch',
  sectionId: id,
  kind: 'lesson',
  model: MODELS.sonnet,
  effort: 'high',
  call: { model: MODELS.sonnet, effort: 'high', system: 'prompt', messages: [{ role: 'user', content: `section ${id}` }] },
  fields: { id, kind: 'lesson', number: 1, title: 'Lesson 1', order: 1 },
  ...patch,
});

const calls = [planned('L01'), planned('L02')];

const message = (body: unknown = { ...lessonSeed, title: 'Lesson One' }): Anthropic.Message =>
  ({
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: MODELS.sonnet,
    content: [{ type: 'text', text: JSON.stringify(body) }],
    stop_reason: 'end_turn',
    stop_details: null,
    stop_sequence: null,
    usage: { ...USAGE, output_tokens_details: { thinking_tokens: 700 } },
  }) as unknown as Anthropic.Message;

const succeeded = (custom_id: string): Anthropic.Messages.MessageBatchIndividualResponse => ({
  custom_id,
  result: { type: 'succeeded', message: message() },
});

const expired = (custom_id: string): Anthropic.Messages.MessageBatchIndividualResponse => ({ custom_id, result: { type: 'expired' } });

const stubBatches = (items: Anthropic.Messages.MessageBatchIndividualResponse[] = []) => {
  const create = vi.fn(async () => ({ id: 'msgbatch_1' }));
  const retrieve = vi.fn(async () => ({ id: 'msgbatch_1', processing_status: 'ended', created_at: CREATED, ended_at: ENDED }));
  const results = vi.fn(async () =>
    (async function* () {
      yield* items;
    })(),
  );
  const list = vi.fn(async () => ({
    data: [
      { id: 'msgbatch_2', created_at: '2026-11-19T11:00:00Z', processing_status: 'in_progress' },
      { id: 'msgbatch_1', created_at: '2026-11-19T09:00:00Z', processing_status: 'ended' },
    ],
  }));
  return { batches: { create, retrieve, results, list } as unknown as BatchesApi, create, retrieve, results, list };
};

const stubMessages = (countTokens = vi.fn(async () => ({ input_tokens: PROMPT_TOKENS }))) => ({
  messages: { countTokens } as unknown as MessagesApi,
  countTokens,
});

const tempDir = (): string => mkdtempSync(join(tmpdir(), 'batch-run-'));

const submit = (dir: string, patch: { ceiling?: number; messages?: MessagesApi; batches?: BatchesApi } = {}) => {
  const log = vi.fn();
  const run = submitPlanned({
    dir,
    calls,
    messages: stubMessages().messages,
    batches: stubBatches().batches,
    prices,
    ceiling: 20,
    log,
    ...patch,
  });
  return { run, log };
};

const batchFile = (dir: string): string => join(dir, 'batch.json');

const collect = (dir: string, batches: BatchesApi) =>
  collectPlanned({ dir, calls, batches, prices, promptVersion: 1, wait: async () => {}, log: () => {} });

describe('submitPlanned', () => {
  test('submit writes the batch id after create', async () => {
    const dir = tempDir();
    const { batches, create } = stubBatches();
    await expect(submit(dir, { batches }).run).resolves.toEqual({ ok: true, batchId: 'msgbatch_1' });
    expect(create).toHaveBeenCalledTimes(1);
    const written = JSON.parse(readFileSync(batchFile(dir), 'utf8')) as { batchId: string; submittedAt: string };
    expect(written.batchId).toBe('msgbatch_1');
    expect(Number.isNaN(Date.parse(written.submittedAt))).toBe(false);
  });

  test('submit reserves every request at the batch prices in the shared ledger', async () => {
    const dir = tempDir();
    await submit(dir).run;
    const ledger = readLedger(join(dir, 'ledger.json'));
    expect(ledger.map(({ id, model, batch }) => ({ id, model, batch }))).toEqual([
      { id: 'batch-L01', model: MODELS.sonnet, batch: true },
      { id: 'batch-L02', model: MODELS.sonnet, batch: true },
    ]);
    expect(ledger[0]?.reserved).toBeCloseTo(SONNET_BATCH_RESERVED, 12);
  });

  test('a throwing create logs the recovery steps and writes no batch id', async () => {
    const dir = tempDir();
    const { batches, create } = stubBatches();
    create.mockRejectedValueOnce(new Error('connection reset'));
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-19T09:30:00Z'));
    const { run, log } = submit(dir, { batches });
    await expect(run).rejects.toThrow('connection reset');
    vi.useRealTimers();
    expect(existsSync(batchFile(dir))).toBe(false);
    const logged = log.mock.calls.map(([line]) => String(line)).join('\n');
    expect(logged).toContain('2026-11-19T09:30:00.000Z');
    expect(logged).toContain('batch-list');
    expect(logged).toContain('batch-collect --batch-id');
    expect(logged).toContain('batch-*');
    expect(readLedger(join(dir, 'ledger.json'))).toHaveLength(2);
  });

  test('a failed batch.json write logs the batch id and the recovery steps', async () => {
    const dir = tempDir();
    const { batches, create } = stubBatches();
    create.mockImplementationOnce(async () => {
      mkdirSync(batchFile(dir));
      return { id: 'msgbatch_1' };
    });
    const { run, log } = submit(dir, { batches });
    await expect(run).rejects.toThrow();
    const logged = log.mock.calls.map(([line]) => String(line));
    expect(logged[0]).toContain('msgbatch_1');
    expect(logged.join('\n')).toContain('batch-collect --batch-id msgbatch_1');
  });

  test('a failure before the reservation logs no recovery steps', async () => {
    const dir = tempDir();
    const countTokens = vi.fn(async () => {
      throw new Error('count failed');
    });
    const { run, log } = submit(dir, { messages: stubMessages(countTokens).messages });
    await expect(run).rejects.toThrow('count failed');
    expect(log).not.toHaveBeenCalled();
    expect(readLedger(join(dir, 'ledger.json'))).toEqual([]);
  });

  test('submit refuses when a batch id exists', async () => {
    const dir = tempDir();
    writeFileSync(batchFile(dir), '{"batchId":"msgbatch_0","submittedAt":"2026-11-19T10:00:00.000Z"}\n');
    const { batches, create } = stubBatches();
    await expect(submit(dir, { batches }).run).rejects.toThrow(/msgbatch_0.*Remove .*batch\.json/);
    expect(create).not.toHaveBeenCalled();
  });

  test('submit stops at the ceiling and sends nothing', async () => {
    const dir = tempDir();
    const { batches, create } = stubBatches();
    const result = await submit(dir, { batches, ceiling: SONNET_BATCH_RESERVED }).run;
    expect(result).toEqual({ ok: false, remaining: expect.closeTo(SONNET_BATCH_RESERVED, 12) });
    expect(create).not.toHaveBeenCalled();
    expect(existsSync(batchFile(dir))).toBe(false);
  });
});

describe('collectPlanned', () => {
  const submitted = async (items: Anthropic.Messages.MessageBatchIndividualResponse[]) => {
    const dir = tempDir();
    const { batches } = stubBatches(items);
    await submit(dir, { batches }).run;
    return { dir, batches };
  };

  test('collect writes one record per result and the batch report', async () => {
    const { dir, batches } = await submitted([succeeded('L02'), succeeded('L01')]);
    const report = await collect(dir, batches);
    expect(report.results.map(({ id }) => id)).toEqual(['L02', 'L01']);
    const records = readRecords(dir).sort((a, b) => a.id.localeCompare(b.id));
    expect(records).toEqual([
      {
        id: 'batch-L01',
        run: 'batch',
        sectionId: 'L01',
        kind: 'lesson',
        model: MODELS.sonnet,
        effort: 'high',
        promptVersion: 1,
        usage: { input: 1000, output: 2000, cacheWrite: 3000, cacheRead: 4000, thinking: 700 },
        cost: expect.closeTo(SONNET_BATCH_COST, 12),
        outcome: { kind: 'lesson', lesson: lessonSchema.parse(lessonSeed), cleaned: false },
        differed: ['title'],
      },
      expect.objectContaining({ id: 'batch-L02', sectionId: 'L02', run: 'batch' }),
    ]);
    expect(JSON.parse(readFileSync(join(dir, 'batch-report.json'), 'utf8'))).toMatchObject({
      expired: [],
      runTimeMs: 2_520_000,
      cost: expect.closeTo(SONNET_BATCH_COST * 2, 12),
      cacheWriteTokens: 6000,
      cacheReadTokens: 8000,
    });
  });

  test('collect stores each raw result and settles the ledger at the batch cost', async () => {
    const { dir, batches } = await submitted([succeeded('L01'), expired('L02')]);
    await collect(dir, batches);
    expect(JSON.parse(readFileSync(rawPath(dir, 'batch-L01'), 'utf8'))).toEqual({ type: 'succeeded', message: message() });
    expect(JSON.parse(readFileSync(rawPath(dir, 'batch-L02'), 'utf8'))).toEqual({ type: 'expired' });
    const ledger = readLedger(join(dir, 'ledger.json'));
    expect(ledger[0]?.actual).toBeCloseTo(SONNET_BATCH_COST, 12);
    expect(ledger[1]?.actual).toBe(0);
  });

  test('an expired request is recorded as api with type expired', async () => {
    const { dir, batches } = await submitted([succeeded('L01'), expired('L02')]);
    const report = await collect(dir, batches);
    expect(report.expired).toEqual(['L02']);
    expect(readRecords(dir).find(({ id }) => id === 'batch-L02')).toEqual({
      id: 'batch-L02',
      run: 'batch',
      sectionId: 'L02',
      kind: 'lesson',
      model: MODELS.sonnet,
      effort: 'high',
      promptVersion: 1,
      usage: null,
      cost: 0,
      outcome: { kind: 'api', type: 'expired' },
    });
  });

  test('a ledger entry written during the batch wait survives collect', async () => {
    const { dir, batches } = await submitted([succeeded('L01'), succeeded('L02')]);
    vi.mocked(batches.retrieve).mockResolvedValueOnce({
      id: 'msgbatch_1',
      processing_status: 'in_progress',
      created_at: CREATED,
      ended_at: null,
    } as unknown as Anthropic.Messages.MessageBatch);
    const other = { id: 'full-L01@1', model: MODELS.sonnet, batch: false, reserved: 0.2, actual: 0.1 };
    const wait = async (): Promise<void> => writeLedger(join(dir, 'ledger.json'), [...readLedger(join(dir, 'ledger.json')), other]);
    await collectPlanned({ dir, calls, batches, prices, promptVersion: 1, wait, log: () => {} });
    const ledger = readLedger(join(dir, 'ledger.json'));
    expect(ledger.map(({ id }) => id)).toEqual(['batch-L01', 'batch-L02', 'full-L01@1']);
    expect(ledger.find(({ id }) => id === 'full-L01@1')).toEqual(other);
    expect(ledger.every(({ actual }) => actual !== undefined)).toBe(true);
  });

  test('collect throws when no batch was submitted', async () => {
    await expect(collect(tempDir(), stubBatches().batches)).rejects.toThrow('batch.json');
  });

  test('collect throws for a result without a planned call before it saves the ledger', async () => {
    const { dir, batches } = await submitted([succeeded('L01'), succeeded('L02')]);
    const run = collectPlanned({ dir, calls: [planned('L01')], batches, prices, promptVersion: 1, wait: async () => {}, log: () => {} });
    await expect(run).rejects.toThrow('L02');
    expect(readLedger(join(dir, 'ledger.json')).filter(({ actual }) => actual !== undefined)).toEqual([]);
    expect(readRecords(dir)).toEqual([]);
    expect(existsSync(join(dir, 'batch-report.json'))).toBe(false);
    await expect(collect(dir, batches)).resolves.toMatchObject({ expired: [] });
    expect(readRecords(dir)).toHaveLength(2);
  });

  test('a collect rerun after a settled ledger rebuilds the records and the report from raw files', async () => {
    const { dir, batches } = await submitted([succeeded('L01'), expired('L02')]);
    const first = await collect(dir, batches);
    const ledger = readLedger(join(dir, 'ledger.json'));
    unlinkSync(recordPath(dir, 'batch-L02'));
    unlinkSync(join(dir, 'batch-report.json'));
    const rerun = await collect(dir, batches);
    expect(rerun).toEqual(first);
    expect(batches.results).toHaveBeenCalledTimes(1);
    expect(readRecords(dir)).toHaveLength(2);
    expect(JSON.parse(readFileSync(join(dir, 'batch-report.json'), 'utf8'))).toEqual(first);
    expect(readLedger(join(dir, 'ledger.json'))).toEqual(ledger);
  });

  test('collect with an explicit batch id works without batch.json', async () => {
    const { dir, batches } = await submitted([succeeded('L01'), succeeded('L02')]);
    unlinkSync(batchFile(dir));
    const report = await collectPlanned({
      dir,
      calls,
      batches,
      prices,
      batchId: 'msgbatch_1',
      promptVersion: 1,
      wait: async () => {},
      log: () => {},
    });
    expect(report.results).toHaveLength(2);
    expect(JSON.parse(readFileSync(batchFile(dir), 'utf8'))).toEqual({ batchId: 'msgbatch_1', submittedAt: CREATED });
  });

  test('collect with a batch id whose results are not in the plan writes no batch.json', async () => {
    const dir = tempDir();
    const { batches } = stubBatches([succeeded('X01')]);
    const run = collectPlanned({ dir, calls, batches, prices, batchId: 'msgbatch_9', promptVersion: 1, wait: async () => {}, log: () => {} });
    await expect(run).rejects.toThrow('X01');
    expect(existsSync(batchFile(dir))).toBe(false);
  });
});

describe('listBatches', () => {
  test('listBatches maps the first page of the batch list', async () => {
    const { batches, list } = stubBatches();
    await expect(listBatches(batches, 5)).resolves.toEqual([
      { id: 'msgbatch_2', createdAt: '2026-11-19T11:00:00Z', status: 'in_progress' },
      { id: 'msgbatch_1', createdAt: '2026-11-19T09:00:00Z', status: 'ended' },
    ]);
    expect(list).toHaveBeenCalledWith({ limit: 5 });
  });

  test('listBatches asks for 20 batches by default', async () => {
    const { batches, list } = stubBatches();
    await listBatches(batches);
    expect(list).toHaveBeenCalledWith({ limit: 20 });
  });
});
