import Anthropic, { APIConnectionError } from '@anthropic-ai/sdk';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import lessonSeed from '../../../seed/L01.json' with { type: 'json' };
import type { MessagesApi, TokenUsage } from './client.ts';
import type { ResponseContext } from './failure.ts';
import type { ActualCost, Budget, CostGuard, ReserveCall } from './guard.ts';
import type { RunRequest } from './run.ts';
import { SETTLE_MARGIN_MS, type SingleCallDeps, singleCalls } from './single.ts';

const MODEL = 'claude-sonnet-test';
const CALL_TIMEOUT_MS = 300_000;
const seedFields = { id: 'L01', kind: 'lesson', number: 1, title: 'Lesson 1', order: 1 } as const;
const context: ResponseContext = { fields: seedFields, previous: null };

const usage = (patch: Partial<Anthropic.Usage> = {}): Anthropic.Usage => ({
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

const request = (id: string): RunRequest => ({
  id,
  sectionId: id,
  hash: `hash-${id}`,
  call: {
    model: MODEL,
    effort: 'high',
    maxTokens: 32000,
    format: { type: 'json_schema', schema: { type: 'object' } },
    system: [{ type: 'text', text: 'prompt' }],
    messages: [{ role: 'user', content: [{ type: 'text', text: `section ${id}` }] }],
  },
  context,
});

type Event = string;

const cost = (model: string, { input, output, cacheWrite, cacheRead }: TokenUsage): number =>
  model === MODEL ? input + output + cacheWrite + cacheRead : -1;

const harness = (
  options: {
    refuseAt?: number;
    remaining?: number;
    onReserve?: () => void;
    cost?: SingleCallDeps['cost'];
    deadline?: number;
    onCall?: SingleCallDeps['onCall'];
  } = {},
) => {
  const events: Event[] = [];
  const reserves: ReserveCall[] = [];
  const settles: { learner: string; costs: readonly ActualCost[] }[] = [];
  const guard: CostGuard = {
    callTimeoutMs: CALL_TIMEOUT_MS,
    reserve: vi.fn(async (call: ReserveCall) => {
      events.push('reserve');
      reserves.push(call);
      options.onReserve?.();
      if (options.refuseAt === reserves.length) return { ok: false as const, remaining: options.remaining ?? 0 };
      return { ok: true as const };
    }),
    settle: vi.fn(async (call) => {
      events.push('settle');
      settles.push(call);
    }),
  };
  const countTokens = vi.fn(async (_params: unknown) => ({ input_tokens: 1234 }));
  const finalMessages: (() => Promise<Anthropic.Message>)[] = [];
  const currents: (Partial<Anthropic.Message> | undefined)[] = [];
  const signals: (AbortSignal | undefined)[] = [];
  const stream = vi.fn((_params: unknown, requestOptions?: { signal?: AbortSignal }) => {
    events.push('stream');
    const index = signals.length;
    signals.push(requestOptions?.signal);
    return {
      finalMessage: finalMessages[index] ?? (async () => message()),
      on: () => undefined,
      get currentMessage() {
        return currents[index];
      },
    };
  });
  const messages = { stream, countTokens } as unknown as MessagesApi;
  const maxCost = vi.fn((_model: string, promptTokens: number, maxTokens: number) => promptTokens + maxTokens);
  const send = singleCalls({
    messages,
    guard,
    maxCost,
    cost: options.cost ?? cost,
    ...(options.deadline === undefined ? {} : { deadline: options.deadline }),
    ...(options.onCall === undefined ? {} : { onCall: options.onCall }),
  });
  return { send, events, reserves, settles, countTokens, stream, finalMessages, currents, signals, maxCost, guard };
};

const run = (send: ReturnType<typeof harness>['send'], ids: string[], budget: Budget = 'sync') =>
  send({ learner: 'learner-1', budget, requests: ids.map(request) });

describe('singleCalls', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('each section is reserved, called and settled alone, in order', async () => {
    const h = harness();
    const result = await run(h.send, ['A', 'B', 'C']);
    expect(result.ok).toBe(true);
    expect(h.events).toStrictEqual(['reserve', 'stream', 'settle', 'reserve', 'stream', 'settle', 'reserve', 'stream', 'settle']);
    expect(h.reserves.map(({ entries }) => entries)).toStrictEqual([
      [{ id: 'A', model: MODEL, batch: false, maxCost: 1234 + 32000 }],
      [{ id: 'B', model: MODEL, batch: false, maxCost: 1234 + 32000 }],
      [{ id: 'C', model: MODEL, batch: false, maxCost: 1234 + 32000 }],
    ]);
    expect(h.reserves.map(({ counts, learner, budget }) => ({ counts, learner, budget }))).toStrictEqual(
      Array.from({ length: 3 }, () => ({ counts: { daily: 1, burst: 1 }, learner: 'learner-1', budget: 'sync' })),
    );
    expect(h.settles.map(({ costs }) => costs.map(({ id }) => id))).toStrictEqual([['A'], ['B'], ['C']]);
  });

  test('a first import reserves with no counts', async () => {
    const h = harness();
    await run(h.send, ['A'], 'firstImport');
    expect(h.reserves[0]?.counts).toStrictEqual({ daily: 0, burst: 0 });
    expect(h.reserves[0]?.budget).toBe('firstImport');
  });

  test('a stream that never ends is aborted at the deadline', async () => {
    const h = harness({ onReserve: () => void vi.setSystemTime(Date.now() + 5000) });
    h.finalMessages.push(
      () =>
        new Promise<Anthropic.Message>((_resolve, reject) => {
          h.signals[0]?.addEventListener('abort', () => reject(new Anthropic.APIUserAbortError()));
        }),
    );
    h.currents.push({ usage: usage({ output_tokens: 40, output_tokens_details: { thinking_tokens: 5 } }) });
    const pending = run(h.send, ['A']);
    await vi.advanceTimersByTimeAsync(CALL_TIMEOUT_MS - SETTLE_MARGIN_MS - 5000 - 1);
    expect(h.signals[0]?.aborted).toBe(false);
    expect(h.events).toStrictEqual(['reserve', 'stream']);
    await vi.advanceTimersByTimeAsync(1);
    const result = await pending;
    expect(h.signals[0]?.aborted).toBe(true);
    expect(result).toStrictEqual({ ok: true, outcomes: [{ id: 'A', outcome: { kind: 'api', type: 'timeout' } }] });
    expect(h.events).toStrictEqual(['reserve', 'stream', 'settle']);
    expect(h.settles[0]?.costs).toStrictEqual([{ id: 'A', actual: 1234 + 32000, result: 'api' }]);
  });

  test('a passing response gives a lesson outcome and settles its cost', async () => {
    const h = harness();
    const result = await run(h.send, ['A']);
    expect(result.outcomes).toHaveLength(1);
    expect(result.outcomes[0]?.id).toBe('A');
    expect(result.outcomes[0]?.outcome.kind).toBe('lesson');
    expect(h.settles).toStrictEqual([{ learner: 'learner-1', costs: [{ id: 'A', actual: 10 + 500 + 2000 + 3000, result: 'ok' }] }]);
  });

  test('a failed stream after the response started settles the full reservation and goes on', async () => {
    const h = harness();
    h.finalMessages.push(async () => {
      throw new APIConnectionError({ message: 'x' });
    });
    h.currents.push({ usage: usage({ output_tokens: 40 }) });
    const result = await run(h.send, ['A', 'B']);
    expect(result.outcomes.map(({ id, outcome }) => [id, outcome.kind])).toStrictEqual([
      ['A', 'api'],
      ['B', 'lesson'],
    ]);
    expect(h.settles[0]?.costs).toStrictEqual([{ id: 'A', actual: 1234 + 32000, result: 'api' }]);
    expect(h.stream).toHaveBeenCalledTimes(2);
  });

  test('a failed stream before any response settles 0', async () => {
    const h = harness();
    h.finalMessages.push(async () => {
      throw new Error('boom');
    });
    const result = await run(h.send, ['A']);
    expect(result.outcomes[0]?.outcome).toStrictEqual({ kind: 'api', type: 'Error' });
    expect(h.settles[0]?.costs).toStrictEqual([{ id: 'A', actual: 0, result: 'api' }]);
  });

  test('a response that fails the schema settles its cost with the schema result', async () => {
    const h = harness();
    h.finalMessages.push(async () => message({ content: [{ type: 'text', text: '{}' }] as Anthropic.Message['content'] }));
    const result = await run(h.send, ['A']);
    expect(result.outcomes[0]?.outcome.kind).toBe('schema');
    expect(h.settles[0]?.costs).toStrictEqual([{ id: 'A', actual: 10 + 500 + 2000 + 3000, result: 'schema' }]);
  });

  test('a thrown value that is not an Error gives the api outcome', async () => {
    const h = harness();
    h.finalMessages.push(async () => {
      throw 'boom';
    });
    const result = await run(h.send, ['A']);
    expect(result.outcomes[0]?.outcome).toStrictEqual({ kind: 'api', type: 'Error' });
  });

  test('a response that differs in a code field reports it', async () => {
    const h = harness();
    const result = await h.send({
      learner: 'learner-1',
      budget: 'sync',
      requests: [{ ...request('A'), context: { fields: { ...seedFields, order: 99 }, previous: null } }],
    });
    expect(result.outcomes[0]?.differed).toStrictEqual(['order']);
  });

  test('an API error gives the type of its body', async () => {
    const h = harness();
    h.finalMessages.push(async () => {
      throw new Anthropic.APIError(529, { type: 'error', error: { type: 'overloaded_error', message: 'busy' } }, 'busy', undefined);
    });
    const result = await run(h.send, ['A']);
    expect(result.outcomes[0]?.outcome).toStrictEqual({ kind: 'api', type: 'overloaded_error' });
  });

  test('a failed token count gives the api outcome and reserves nothing', async () => {
    const h = harness();
    h.countTokens.mockRejectedValueOnce(new APIConnectionError({ message: 'x' }));
    const result = await run(h.send, ['A', 'B']);
    expect(result.outcomes.map(({ id, outcome }) => [id, outcome.kind])).toStrictEqual([
      ['A', 'api'],
      ['B', 'lesson'],
    ]);
    expect(h.reserves.map(({ entries }) => entries.map(({ id }) => id))).toStrictEqual([['B']]);
    expect(h.settles).toHaveLength(1);
  });

  test('a prompt above the priced limit gives the api outcome and reserves nothing', async () => {
    const h = harness();
    h.maxCost.mockImplementationOnce(() => {
      throw new Error('prompt above the priced limit');
    });
    const result = await run(h.send, ['A', 'B']);
    expect(result.outcomes[0]).toStrictEqual({ id: 'A', outcome: { kind: 'api', type: 'Error' } });
    expect(h.reserves.map(({ entries }) => entries.map(({ id }) => id))).toStrictEqual([['B']]);
  });

  test('a refusal stops the run and returns the finished outcomes', async () => {
    const h = harness({ refuseAt: 2, remaining: 0.05 });
    const result = await run(h.send, ['A', 'B', 'C']);
    expect(result).toMatchObject({ ok: false, remaining: 0.05 });
    expect(result.outcomes.map(({ id, outcome }) => [id, outcome.kind])).toStrictEqual([['A', 'lesson']]);
    expect(h.stream).toHaveBeenCalledTimes(1);
    expect(h.reserves).toHaveLength(2);
  });

  test('an error from reserve stops the run and returns the finished outcomes', async () => {
    const error = new Error('store down');
    let reserves = 0;
    const h = harness({
      onReserve: () => {
        reserves += 1;
        if (reserves === 2) throw error;
      },
    });
    const result = await run(h.send, ['A', 'B', 'C']);
    expect(result).toMatchObject({ ok: false, error });
    expect(result.outcomes.map(({ id, outcome }) => [id, outcome.kind])).toStrictEqual([['A', 'lesson']]);
    expect(h.stream).toHaveBeenCalledTimes(1);
  });

  test('an error from settle returns the outcome of its call and stops the run', async () => {
    const error = new Error('store down');
    const h = harness();
    vi.mocked(h.guard.settle)
      .mockImplementationOnce(async () => undefined)
      .mockRejectedValueOnce(error);
    const result = await run(h.send, ['A', 'B', 'C']);
    expect(result).toMatchObject({ ok: false, error });
    expect(result.outcomes.map(({ id }) => id)).toStrictEqual(['A', 'B']);
    expect(h.stream).toHaveBeenCalledTimes(2);
  });

  test('an error from the actual cost stops the run and returns the earlier outcomes', async () => {
    const error = new Error('above the priced limit');
    let calls = 0;
    const h = harness({
      cost: (model, usage) => {
        calls += 1;
        if (calls === 2) throw error;
        return cost(model, usage);
      },
    });
    const result = await run(h.send, ['A', 'B', 'C']);
    expect(result).toMatchObject({ ok: false, error });
    expect(result.outcomes.map(({ id }) => id)).toStrictEqual(['A']);
    expect(h.settles).toHaveLength(1);
  });

  test('no call starts when less than the call timeout is left before the deadline', async () => {
    const h = harness({ deadline: Date.now() + CALL_TIMEOUT_MS + 1000, onReserve: () => void vi.setSystemTime(Date.now() + 2000) });
    const result = await run(h.send, ['A', 'B', 'C']);
    expect(result).toMatchObject({ ok: true, stopped: true });
    expect(result.outcomes.map(({ id, outcome }) => [id, outcome.kind])).toStrictEqual([['A', 'lesson']]);
    expect(h.countTokens).toHaveBeenCalledTimes(1);
    expect(h.stream).toHaveBeenCalledTimes(1);
    expect(h.settles).toHaveLength(1);
  });

  test('a call starts when exactly the call timeout is left before the deadline', async () => {
    const h = harness({ deadline: Date.now() + CALL_TIMEOUT_MS });
    const result = await run(h.send, ['A', 'B']);
    expect(result).not.toHaveProperty('stopped');
    expect(result.outcomes.map(({ id }) => id)).toStrictEqual(['A', 'B']);
  });

  test('a deadline already passed sends nothing', async () => {
    const h = harness({ deadline: Date.now() - 1 });
    const result = await run(h.send, ['A']);
    expect(result).toStrictEqual({ ok: true, outcomes: [], stopped: true });
    expect(h.countTokens).not.toHaveBeenCalled();
    expect(h.reserves).toStrictEqual([]);
  });

  test('without a deadline every request is sent', async () => {
    const h = harness({ onReserve: () => void vi.setSystemTime(Date.now() + 86_400_000) });
    const result = await run(h.send, ['A', 'B', 'C']);
    expect(result).toStrictEqual({ ok: true, outcomes: result.outcomes });
    expect(result.outcomes.map(({ id }) => id)).toStrictEqual(['A', 'B', 'C']);
  });

  test('the call hook gets the usage, cost, duration and result of each settled call', async () => {
    const calls: Parameters<NonNullable<SingleCallDeps['onCall']>>[0][] = [];
    const h = harness({
      onCall: (call) => {
        h.events.push('call');
        calls.push(call);
      },
    });
    h.finalMessages.push(async () => {
      vi.setSystemTime(Date.now() + 1500);
      return message();
    });
    h.finalMessages.push(async () => {
      vi.setSystemTime(Date.now() + 700);
      throw new Error('boom');
    });
    h.countTokens.mockResolvedValueOnce({ input_tokens: 1234 }).mockResolvedValueOnce({ input_tokens: 1234 });
    h.countTokens.mockRejectedValueOnce(new APIConnectionError({ message: 'x' }));
    await run(h.send, ['A', 'B', 'C']);
    expect(h.events).toStrictEqual(['reserve', 'stream', 'settle', 'call', 'reserve', 'stream', 'settle', 'call']);
    expect(calls).toStrictEqual([
      {
        id: 'A',
        model: MODEL,
        usage: { input: 10, output: 500, cacheWrite: 2000, cacheRead: 3000, thinking: 300 },
        actual: 10 + 500 + 2000 + 3000,
        durationMs: 1500,
        result: 'ok',
      },
      { id: 'B', model: MODEL, usage: null, actual: 0, durationMs: 700, result: 'api' },
    ]);
  });

  test('the model call is the one of the request', async () => {
    const h = harness();
    await run(h.send, ['A']);
    const sent = h.stream.mock.calls[0]?.[0] as { model: string; max_tokens: number };
    expect(sent.model).toBe(request('A').call.model);
    expect(sent.max_tokens).toBe(32000);
  });
});
