import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type default as Anthropic, APIConnectionError, APIError } from '@anthropic-ai/sdk';
import { lessonSchema } from '@repentitor/core/lesson/schema';
import type { MessagesApi } from '@repentitor/pipeline/client';
import { type Ledger, readLedger, writeLedger } from '@repentitor/pipeline/ledger';
import { readPrices } from '@repentitor/pipeline/prices';
import { describe, expect, test, vi } from 'vitest';
import lessonSeed from '../../seed/L01.json' with { type: 'json' };
import { MODELS, type PlannedCall } from './plan.ts';
import { costOf, priceOf, runCalls } from './run.ts';
import { rawPath, readErrors, readRaw, readRecords, recordPath, writeRaw } from './store.ts';

const prices = readPrices();

const PROMPT_TOKENS = 5000;
const USAGE = { input_tokens: 1000, output_tokens: 2000, cache_creation_input_tokens: 3000, cache_read_input_tokens: 4000 };
const SONNET_COST = (1000 * 2 + 2000 * 10 + 3000 * 2.5 + 4000 * 0.1) / 1e6;
const SONNET_RESERVED = (PROMPT_TOKENS * 2.5 + 64000 * 10) / 1e6;

const FIELDS = { id: 'L01', kind: 'lesson', number: 1, title: 'Lesson 1', order: 1 } as const;

const planned = (id: string, patch: Partial<PlannedCall> = {}): PlannedCall => ({
  id,
  run: 'full',
  sectionId: 'L01',
  kind: 'lesson',
  model: MODELS.sonnet,
  effort: 'high',
  call: { model: MODELS.sonnet, effort: 'high', system: 'prompt', messages: [{ role: 'user', content: 'section' }] },
  fields: FIELDS,
  ...patch,
});

const message = (patch: Partial<Anthropic.Message> = {}, body: unknown = { ...lessonSeed, title: 'Lesson One' }): Anthropic.Message =>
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
    ...patch,
  }) as unknown as Anthropic.Message;

const stub = (create: () => Promise<Anthropic.Message> = async () => message()) => {
  const createMock = vi.fn(create);
  const countTokens = vi.fn(async () => ({ input_tokens: PROMPT_TOKENS }));
  return {
    api: {
      stream: (...args: unknown[]) => ({ finalMessage: () => (createMock as (...a: unknown[]) => Promise<Anthropic.Message>)(...args) }),
      countTokens,
    } as unknown as MessagesApi,
    create: createMock,
    countTokens,
  };
};

const tempDir = (): string => mkdtempSync(join(tmpdir(), 'run-'));

const ledgerOf = (dir: string): Ledger => readLedger(join(dir, 'ledger.json'));

const run = (dir: string, api: MessagesApi, calls: PlannedCall[], ceiling = 20) =>
  runCalls({ dir, calls, api, prices, ceiling, promptVersion: 1, log: () => {} });

const apiError = (status: number, type: string): APIError =>
  APIError.generate(status, { type: 'error', error: { type, message: 'stub error' } }, undefined, new Headers());

describe('prices', () => {
  test('priceOf maps the model ids to their price rows', () => {
    expect(priceOf(MODELS.haiku, prices)).toBe(prices.models.get('Claude Haiku 5.5'));
    expect(priceOf(MODELS.sonnet, prices)).toBe(prices.models.get('Claude Sonnet 5.5'));
    expect(priceOf(MODELS.opus, prices)).toBe(prices.models.get('Claude Opus 5.5'));
    expect(() => priceOf('claude-unknown', prices)).toThrow('"claude-unknown"');
  });

  test('costOf applies the batch factor only for a batch', () => {
    const usage = { input: 1000, output: 2000, cacheWrite: 3000, cacheRead: 4000, thinking: null };
    expect(costOf(MODELS.sonnet, usage, prices)).toBeCloseTo(SONNET_COST, 12);
    expect(costOf(MODELS.sonnet, usage, prices, true)).toBeCloseTo(SONNET_COST * prices.batchFactor, 12);
  });
});

describe('runCalls', () => {
  test('a call reserves, sends, stores the raw response and settles the actual cost', async () => {
    const dir = tempDir();
    const { api, create } = stub(async () => {
      expect(ledgerOf(dir)).toEqual([{ id: 'full-L01@1', model: MODELS.sonnet, batch: false, reserved: expect.closeTo(SONNET_RESERVED, 12) }]);
      return message();
    });
    await expect(run(dir, api, [planned('full-L01')])).resolves.toEqual({ done: 1, skipped: 0, stopped: [] });
    expect(create).toHaveBeenCalledTimes(1);
    const [entry] = ledgerOf(dir);
    expect(entry?.actual).toBeCloseTo(SONNET_COST, 12);
    expect(readRaw(dir, 'full-L01')).toEqual(message());
    expect(existsSync(recordPath(dir, 'full-L01'))).toBe(true);
    expect(readRecords(dir)).toEqual([
      {
        id: 'full-L01',
        run: 'full',
        sectionId: 'L01',
        kind: 'lesson',
        model: MODELS.sonnet,
        effort: 'high',
        promptVersion: 1,
        usage: { input: 1000, output: 2000, cacheWrite: 3000, cacheRead: 4000, thinking: 700 },
        cost: expect.closeTo(SONNET_COST, 12),
        outcome: { kind: 'lesson', lesson: lessonSchema.parse(lessonSeed), cleaned: false },
        differed: ['title'],
      },
    ]);
  });

  test('a rerun skips a stored record and makes no API call', async () => {
    const dir = tempDir();
    await run(dir, stub().api, [planned('full-L01')]);
    const { api, create, countTokens } = stub();
    await expect(run(dir, api, [planned('full-L01')])).resolves.toEqual({ done: 0, skipped: 1, stopped: [] });
    expect(create).not.toHaveBeenCalled();
    expect(countTokens).not.toHaveBeenCalled();
    expect(ledgerOf(dir)).toHaveLength(1);
  });

  test('a raw response without a record is settled without a second call', async () => {
    const dir = tempDir();
    writeLedger(join(dir, 'ledger.json'), [{ id: 'full-L01@1', model: MODELS.sonnet, batch: false, reserved: 1 }]);
    writeRaw(dir, 'full-L01', message());
    const { api, create, countTokens } = stub();
    await expect(run(dir, api, [planned('full-L01')])).resolves.toEqual({ done: 1, skipped: 0, stopped: [] });
    expect(create).not.toHaveBeenCalled();
    expect(countTokens).not.toHaveBeenCalled();
    expect(ledgerOf(dir)).toEqual([{ id: 'full-L01@1', model: MODELS.sonnet, batch: false, reserved: 1, actual: expect.closeTo(SONNET_COST, 12) }]);
    expect(readRecords(dir).map((record) => record.id)).toEqual(['full-L01']);
  });

  test('a raw response with a settled entry writes the record and leaves the ledger alone', async () => {
    const dir = tempDir();
    const ledger = [{ id: 'full-L01@1', model: MODELS.sonnet, batch: false, reserved: 1, actual: 0.5 }];
    writeLedger(join(dir, 'ledger.json'), ledger);
    writeRaw(dir, 'full-L01', message());
    await expect(run(dir, stub().api, [planned('full-L01')])).resolves.toEqual({ done: 1, skipped: 0, stopped: [] });
    expect(ledgerOf(dir)).toEqual(ledger);
    expect(readRecords(dir).map((record) => record.id)).toEqual(['full-L01']);
  });

  test('a reservation over the ceiling stops and names the remaining ids', async () => {
    const dir = tempDir();
    const { api, create } = stub();
    const calls = [planned('a'), planned('b'), planned('c')];
    await expect(run(dir, api, calls, SONNET_RESERVED + SONNET_COST / 2)).resolves.toEqual({ done: 1, skipped: 0, stopped: ['b', 'c'] });
    expect(create).toHaveBeenCalledTimes(1);
    expect(ledgerOf(dir).map((entry) => entry.id)).toEqual(['a@1']);
    expect(existsSync(rawPath(dir, 'b'))).toBe(false);
  });

  test('a 400 error settles at 0, stops and a rerun retries under attempt 2', async () => {
    const dir = tempDir();
    const failing = stub(async () => Promise.reject(apiError(400, 'invalid_request_error')));
    await expect(run(dir, failing.api, [planned('full-L01'), planned('next')])).rejects.toThrow(/"full-L01".*invalid_request_error/);
    expect(failing.create).toHaveBeenCalledTimes(1);
    expect(ledgerOf(dir)).toEqual([{ id: 'full-L01@1', model: MODELS.sonnet, batch: false, reserved: expect.any(Number), actual: 0 }]);
    expect(readRecords(dir)).toEqual([]);
    await expect(run(dir, stub().api, [planned('full-L01')])).resolves.toEqual({ done: 1, skipped: 0, stopped: [] });
    expect(ledgerOf(dir).map((entry) => entry.id)).toEqual(['full-L01@1', 'full-L01@2']);
    expect(ledgerOf(dir)[1]?.actual).toBeCloseTo(SONNET_COST, 12);
  });

  test('a 529 overload settles at 0 and a 500 keeps the reservation', async () => {
    const overloaded = tempDir();
    await expect(run(overloaded, stub(async () => Promise.reject(apiError(529, 'overloaded_error'))).api, [planned('x')])).rejects.toThrow(
      /"x".*overloaded_error/,
    );
    expect(ledgerOf(overloaded)[0]?.actual).toBe(0);
    const server = tempDir();
    await expect(run(server, stub(async () => Promise.reject(apiError(500, 'api_error'))).api, [planned('x')])).rejects.toThrow(
      'the call "x" stays reserved (HTTP 500 api_error: stub error). To release it, check the console usage, then set "actual" on the entry "x@1"',
    );
    expect(ledgerOf(server)[0]?.actual).toBeUndefined();
  });

  test('a 408 error keeps the reservation and throws with the id', async () => {
    for (const status of [408, 499]) {
      const dir = tempDir();
      const { api } = stub(async () => Promise.reject(apiError(status, 'timeout_error')));
      await expect(run(dir, api, [planned('full-L01')])).rejects.toThrow(
        `the call "full-L01" stays reserved (HTTP ${status} timeout_error: stub error)`,
      );
      expect(ledgerOf(dir)).toEqual([{ id: 'full-L01@1', model: MODELS.sonnet, batch: false, reserved: expect.any(Number) }]);
    }
  });

  test('a batch ledger entry is not counted as an attempt', async () => {
    const dir = tempDir();
    const batch = (id: string) => ({ id, model: MODELS.sonnet, batch: true, reserved: 1 });
    writeLedger(join(dir, 'ledger.json'), [batch('batch-L01'), batch('full-L01x')]);
    await expect(run(dir, stub().api, [planned('full-L01')])).resolves.toEqual({ done: 1, skipped: 0, stopped: [] });
    expect(ledgerOf(dir).map((entry) => entry.id)).toEqual(['batch-L01', 'full-L01x', 'full-L01@1']);
  });

  test('a 400 error is appended to errors.jsonl with its status and message', async () => {
    const dir = tempDir();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-19T10:00:00+01:00'));
    const { api } = stub(async () => Promise.reject(apiError(400, 'invalid_request_error')));
    await expect(run(dir, api, [planned('full-L01')])).rejects.toThrow('the call "full-L01" failed (HTTP 400 invalid_request_error: stub error)');
    vi.useRealTimers();
    expect(readErrors(dir)).toEqual([
      {
        id: 'full-L01',
        attempt: 1,
        status: 400,
        type: 'invalid_request_error',
        message: 'stub error',
        reserved: false,
        at: '2026-11-19T09:00:00.000Z',
      },
    ]);
  });

  test('a connection error is appended with reserved true', async () => {
    const dir = tempDir();
    const { api } = stub(async () => Promise.reject(new APIConnectionError({ message: 'Connection error.' })));
    await expect(run(dir, api, [planned('full-L01')])).rejects.toThrow(
      `the call "full-L01" stays reserved (HTTP none APIConnectionError: Connection error.). To release it, check the console usage, then set "actual" on the entry "full-L01@1" in ${join(dir, 'ledger.json')} to the cost the console shows, or to 0`,
    );
    expect(readErrors(dir)).toEqual([
      expect.objectContaining({ id: 'full-L01', attempt: 1, status: null, type: 'APIConnectionError', message: 'Connection error.', reserved: true }),
    ]);
    expect(Object.keys(readErrors(dir)[0] ?? {}).sort()).toEqual(['at', 'attempt', 'id', 'message', 'reserved', 'status', 'type']);
  });

  test('a connection error keeps the reservation and throws with the id', async () => {
    const dir = tempDir();
    const { api } = stub(async () => Promise.reject(new APIConnectionError({ message: 'Connection error.' })));
    await expect(run(dir, api, [planned('full-L01')])).rejects.toThrow('the call "full-L01" stays reserved (HTTP none APIConnectionError');
    expect(ledgerOf(dir)).toEqual([{ id: 'full-L01@1', model: MODELS.sonnet, batch: false, reserved: expect.any(Number) }]);
    expect(readRaw(dir, 'full-L01')).toBeNull();
    expect(readRecords(dir)).toEqual([]);
  });

  test('an open entry without a raw response refuses the call on a rerun', async () => {
    const dir = tempDir();
    writeLedger(join(dir, 'ledger.json'), [
      { id: 'full-L01@1', model: MODELS.sonnet, batch: false, reserved: 1, actual: 0 },
      { id: 'full-L01@2', model: MODELS.sonnet, batch: false, reserved: 1 },
      { id: 'full-L01x@1', model: MODELS.sonnet, batch: false, reserved: 1 },
    ]);
    const { api, create, countTokens } = stub();
    await expect(run(dir, api, [planned('full-L01')])).rejects.toThrow(
      `the call "full-L01" stays reserved. To release it, check the console usage, then set "actual" on the entry "full-L01@2" in ${join(dir, 'ledger.json')}`,
    );
    expect(readErrors(dir)).toEqual([]);
    expect(create).not.toHaveBeenCalled();
    expect(countTokens).not.toHaveBeenCalled();
  });

  test('a failed token count leaves no ledger entry and names the id', async () => {
    const dir = tempDir();
    const { api, create } = stub();
    vi.mocked(api.countTokens).mockRejectedValueOnce(new Error('count failure'));
    await expect(run(dir, api, [planned('full-L01')])).rejects.toThrow(/"full-L01".*count failure/);
    expect(create).not.toHaveBeenCalled();
    expect(ledgerOf(dir)).toEqual([]);
  });

  test('a refusal is recorded as refusal and never as a lesson', async () => {
    const dir = tempDir();
    const { api } = stub(async () => message({ stop_reason: 'refusal', stop_details: { type: 'refusal', category: 'cyber', explanation: null } }));
    await run(dir, api, [planned('full-L01')]);
    const [record] = readRecords(dir);
    expect(record?.outcome).toStrictEqual({ kind: 'refusal', category: 'cyber' });
    expect(record).not.toHaveProperty('differed');
  });

  test('a run record applies the planned code fields and keeps differed on a schema failure', async () => {
    const dir = tempDir();
    const broken = { ...lessonSeed, order: 0, title: 'Lesson One', topic: 7 };
    const { api } = stub(async () => message({}, broken));
    await run(dir, api, [planned('full-L01')]);
    const [record] = readRecords(dir);
    expect(record?.outcome).toMatchObject({ kind: 'schema', paths: ['topic'] });
    expect(record?.differed).toStrictEqual(['title', 'order']);
  });

  test('a judge call records scores', async () => {
    const dir = tempDir();
    const scores = {
      capitals: { reason: 'ok', score: 5 },
      noInventedLearnerText: { reason: 'ok', score: 4 },
      nativeExplanations: { reason: 'ok', score: 3 },
      newExerciseSentences: { reason: 'ok', score: 5 },
      noPersonalContent: { reason: 'ok', score: 5 },
    };
    const { api } = stub(async () => message({ model: MODELS.opus }, { scores }));
    const { fields: _, ...judge } = planned('judge-sweep-L01-haiku-low', {
      run: 'judge',
      model: MODELS.opus,
      effort: 'medium',
      call: { model: MODELS.opus, effort: 'medium', system: 'rubric', messages: [{ role: 'user', content: 'lessons' }] },
      judged: 'sweep-L01-haiku-low',
    });
    await run(dir, api, [judge]);
    const [record] = readRecords(dir);
    expect(record?.outcome).toStrictEqual({ kind: 'scores', scores });
    expect(record?.judged).toBe('sweep-L01-haiku-low');
    expect(record?.cost).toBeCloseTo((1000 * 4 + 2000 * 20 + 3000 * 5 + 4000 * 0.2) / 1e6, 12);
  });
});
