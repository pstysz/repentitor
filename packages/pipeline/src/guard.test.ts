import { expect, test, vi } from 'vitest';
import { maxCost } from './cost.ts';
import type { Outcome } from './failure.ts';
import type { CostGuard, GuardEntry, Reservation, ReserveCall } from './guard.ts';
import { guardEntry, requestCounts, reserveThen, settleResult } from './guard.ts';
import type { ModelPrices } from './prices.ts';

const prices: ModelPrices = { input: 2, output: 10, cacheWrite5m: 2.5, cacheRead: 0.1 };

const entry = (id: string, batch: boolean): GuardEntry => ({ id, model: 'Claude Sonnet 9', batch, maxCost: 1 });
const batchEntry = (id: string): GuardEntry => entry(id, true);
const singleEntry = (id: string): GuardEntry => entry(id, false);

const fakeGuard = (reservation: Reservation, log: string[] = []): { guard: CostGuard; reserves: ReserveCall[] } => {
  const reserves: ReserveCall[] = [];
  const guard: CostGuard = {
    callTimeoutMs: 300000,
    reserve: async (call) => {
      reserves.push(call);
      log.push('reserve');
      return reservation;
    },
    settle: async () => {},
  };
  return { guard, reserves };
};

test('a sync batch of N sections counts N daily requests and no burst requests', () => {
  expect(requestCounts('sync', [batchEntry('a'), batchEntry('b'), batchEntry('c')])).toEqual({ daily: 3, burst: 0 });
});

test('a single call counts one daily and one burst request', () => {
  expect(requestCounts('sync', [singleEntry('a')])).toEqual({ daily: 1, burst: 1 });
});

test('a first import counts no daily and no burst requests', () => {
  expect(requestCounts('firstImport', [batchEntry('a'), batchEntry('b')])).toEqual({ daily: 0, burst: 0 });
});

test('requestCounts throws on an empty reservation', () => {
  expect(() => requestCounts('sync', [])).toThrow();
  expect(() => requestCounts('firstImport', [])).toThrow();
});

test('requestCounts throws on two single calls in one reservation', () => {
  expect(() => requestCounts('sync', [singleEntry('a'), singleEntry('b')])).toThrow();
  expect(() => requestCounts('firstImport', [singleEntry('a'), singleEntry('b')])).toThrow();
});

test('requestCounts throws on batch and single entries mixed', () => {
  expect(() => requestCounts('sync', [batchEntry('a'), singleEntry('b')])).toThrow();
  expect(() => requestCounts('firstImport', [batchEntry('a'), singleEntry('b')])).toThrow();
});

test('guardEntry prices a single call at the full prices', () => {
  expect(guardEntry({ id: 'a', model: 'm', batch: false, promptTokens: 5000, maxTokens: 16000 }, prices, 0.5)).toEqual({
    id: 'a',
    model: 'm',
    batch: false,
    maxCost: maxCost(prices, 5000, 16000),
  });
});

test('guardEntry prices a Batch entry at the Batch prices', () => {
  expect(guardEntry({ id: 'a', model: 'm', batch: true, promptTokens: 5000, maxTokens: 16000 }, prices, 0.5)).toEqual({
    id: 'a',
    model: 'm',
    batch: true,
    maxCost: maxCost(prices, 5000, 16000, 0.5),
  });
});

test('reserveThen passes the learner, the budget, the entries and the counts to reserve', async () => {
  const { guard, reserves } = fakeGuard({ ok: true });
  const call = { learner: 'u1', budget: 'sync' as const, entries: [batchEntry('a'), batchEntry('b')] };
  await reserveThen(guard, call, async () => 'done');
  expect(reserves).toEqual([{ ...call, counts: { daily: 2, burst: 0 } }]);
});

test('reserveThen passes the trigger to reserve', async () => {
  const { guard, reserves } = fakeGuard({ ok: true });
  const call = { learner: 'u1', budget: 'firstImport' as const, entries: [batchEntry('a')], trigger: 'deferred' as const };
  await reserveThen(guard, call, async () => 'done');
  expect(reserves).toEqual([{ ...call, counts: { daily: 0, burst: 0 } }]);
});

test('a refused reservation starts nothing', async () => {
  const { guard } = fakeGuard({ ok: false, remaining: 0.25 });
  const start = vi.fn();
  const result = await reserveThen(guard, { learner: 'u1', budget: 'sync', entries: [singleEntry('a')] }, start);
  expect(result).toEqual({ ok: false, remaining: 0.25 });
  expect(start).not.toHaveBeenCalled();
});

test('reserveThen starts after the reservation resolves and returns its value', async () => {
  const log: string[] = [];
  const { guard } = fakeGuard({ ok: true }, log);
  const deferred = Promise.withResolvers<Reservation>();
  guard.reserve = async () => {
    const reservation = await deferred.promise;
    log.push('reserve');
    return reservation;
  };
  const pending = reserveThen(guard, { learner: 'u1', budget: 'sync', entries: [singleEntry('a')] }, async () => {
    log.push('start');
    return 'done';
  });
  await Promise.resolve();
  expect(log).toEqual([]);
  deferred.resolve({ ok: true });
  expect(await pending).toEqual({ ok: true, value: 'done' });
  expect(log).toEqual(['reserve', 'start']);
});

test('counts an interactive call as one daily and one burst request', () => {
  expect(requestCounts('interactive', [singleEntry('a')])).toEqual({ daily: 1, burst: 1 });
});

test('rejects an interactive reservation with a Batch entry', () => {
  expect(() => requestCounts('interactive', [batchEntry('a')])).toThrow();
});

test('rejects an interactive reservation with two entries', () => {
  expect(() => requestCounts('interactive', [singleEntry('a'), singleEntry('b')])).toThrow();
  expect(() => requestCounts('interactive', [batchEntry('a'), batchEntry('b')])).toThrow();
});

test('reserveThen returns the limit and the retry time of a refusal', async () => {
  const refusal: Reservation = { ok: false, remaining: 0, limit: 'burst', retryAt: 1_700_000_000_000 };
  const { guard } = fakeGuard(refusal);
  const start = vi.fn();
  const result = await reserveThen(guard, { learner: 'u1', budget: 'interactive', entries: [singleEntry('a')] }, start);
  expect(result).toEqual(refusal);
  expect(start).not.toHaveBeenCalled();
});

test('reserveThen calls no port on an empty reservation', async () => {
  const { guard, reserves } = fakeGuard({ ok: true });
  await expect(reserveThen(guard, { learner: 'u1', budget: 'sync', entries: [] }, async () => 'done')).rejects.toThrow();
  expect(reserves).toEqual([]);
});

test.each<[Outcome, string]>([
  [{ kind: 'lesson', lesson: {} as never, cleaned: false }, 'ok'],
  [{ kind: 'refusal', category: null }, 'refusal'],
  [{ kind: 'truncated', outputTokens: 10, thinkingTokens: null }, 'truncated'],
  [{ kind: 'stopped', stopReason: 'pause_turn' }, 'stopped'],
  [{ kind: 'schema', paths: ['items'] }, 'schema'],
  [{ kind: 'api', type: 'overloaded_error' }, 'api'],
])('settleResult maps the %j outcome to %s', (outcome, result) => {
  expect(settleResult(outcome)).toBe(result);
});
