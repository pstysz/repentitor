import type { SyncTask } from '@repentitor/core/platform/sync-task';
import type { FailureClass } from '@repentitor/core/store/usage';
import { maxCost } from './cost.ts';
import type { Outcome } from './failure.ts';
import type { ModelPrices } from './prices.ts';

export type Budget = 'firstImport' | 'sync' | 'interactive';
export type Trigger = SyncTask['trigger'];
export type GuardEntry = { id: string; model: string; batch: boolean; maxCost: number };
export type RequestCounts = { daily: number; burst: number };
export type ReserveCall = {
  learner: string;
  budget: Budget;
  entries: readonly GuardEntry[];
  counts: RequestCounts;
  trigger?: Trigger;
};
export type Refusal = { ok: false; remaining: number; limit?: string; retryAt?: number };
export type Reservation = { ok: true } | Refusal;
export type ActualCost = { id: string; actual: number; result?: 'ok' | FailureClass };
export type CostGuard = {
  readonly callTimeoutMs: number;
  reserve(call: ReserveCall): Promise<Reservation>;
  settle(call: { learner: string; costs: readonly ActualCost[] }): Promise<void>;
};

export function guardEntry(
  request: { id: string; model: string; batch: boolean; promptTokens: number; maxTokens: number },
  prices: ModelPrices,
  batchFactor: number,
): GuardEntry {
  return {
    id: request.id,
    model: request.model,
    batch: request.batch,
    maxCost: maxCost(prices, request.promptTokens, request.maxTokens, request.batch ? batchFactor : 1),
  };
}

export function requestCounts(budget: Budget, entries: readonly GuardEntry[]): RequestCounts {
  if (entries.length === 0) throw new Error('a reservation needs at least one entry');
  const singles = entries.filter((entry) => !entry.batch).length;
  if (singles > 0 && singles < entries.length) throw new Error('a reservation cannot mix Batch entries and single calls');
  if (singles > 1) throw new Error('a reservation holds at most one single call');
  if (budget === 'interactive' && (entries.length !== 1 || singles !== 1)) {
    throw new Error('an interactive reservation holds exactly one single call');
  }
  if (budget === 'firstImport') return { daily: 0, burst: 0 };
  return singles === 0 ? { daily: entries.length, burst: 0 } : { daily: 1, burst: 1 };
}

export const settleResult = (outcome: Outcome): 'ok' | FailureClass => (outcome.kind === 'lesson' ? 'ok' : outcome.kind);

export async function reserveThen<T>(
  guard: CostGuard,
  call: { learner: string; budget: Budget; entries: readonly GuardEntry[]; trigger?: Trigger },
  start: () => Promise<T>,
): Promise<{ ok: true; value: T } | Refusal> {
  const counts = requestCounts(call.budget, call.entries);
  const reservation = await guard.reserve({ ...call, counts });
  if (!reservation.ok) return reservation;
  return { ok: true, value: await start() };
}
