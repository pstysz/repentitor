import type Anthropic from '@anthropic-ai/sdk';
import { buildParams, countPromptTokens, type MessagesApi, type ModelCall, readUsage, type TokenUsage } from './client.ts';
import { apiFailure, type CheckCounts, checkResponse, countChecks, type Outcome, type ResponseContext } from './failure.ts';
import { type Ledger, reserve, settle } from './ledger.ts';

export type BatchesApi = Pick<Anthropic['messages']['batches'], 'create' | 'retrieve' | 'results' | 'list'>;
export type BatchRequest = { id: string; call: ModelCall };
export type BatchResult = { id: string; outcome: Outcome; usage: TokenUsage | null; cost: number; differed?: string[] };
export type BatchReport = {
  results: BatchResult[];
  expired: string[];
  runTimeMs: number;
  cost: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
  checks: CheckCounts;
};

const customId = /^[a-zA-Z0-9_-]{1,64}$/;

export const batchEntryId = (id: string): string => `batch-${id}`;

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

export const submitBatch = async (input: {
  messages: MessagesApi;
  batches: BatchesApi;
  requests: readonly BatchRequest[];
  ledger: Ledger;
  ceiling: number;
  maxCost: (model: string, promptTokens: number, maxTokens: number) => number;
  save: (ledger: Ledger) => void;
}): Promise<{ ok: true; batchId: string; ledger: Ledger } | { ok: false; remaining: number }> => {
  const { messages, batches, requests, maxCost } = input;
  const invalid = requests.find(({ id }) => !customId.test(id));
  if (invalid !== undefined) throw new Error(`the custom id "${invalid.id}" does not match ${customId}`);
  const entries = await Promise.all(
    requests.map(async ({ id, call }) => ({
      id: batchEntryId(id),
      model: call.model,
      batch: true,
      reserved: maxCost(call.model, await countPromptTokens(messages, call), buildParams(call).max_tokens),
    })),
  );
  const reservation = reserve(input.ledger, entries, input.ceiling);
  if (!reservation.ok) return reservation;
  input.save(reservation.ledger);
  const batch = await batches.create({ requests: requests.map(({ id, call }) => ({ custom_id: id, params: buildParams(call) })) });
  return { ok: true, batchId: batch.id, ledger: reservation.ledger };
};

export const readResult = (
  result: Anthropic.Messages.MessageBatchResult,
  model: string,
  cost: (model: string, usage: TokenUsage) => number,
  context: ResponseContext,
): Omit<BatchResult, 'id'> => {
  if (result.type === 'succeeded') {
    const usage = readUsage(result.message.usage);
    const { outcome, differed } = checkResponse({ message: result.message, usage }, context);
    return { outcome, usage, cost: cost(model, usage), ...(differed === undefined ? {} : { differed }) };
  }
  const type = result.type === 'errored' ? result.error.error.type : null;
  return { outcome: apiFailure({ name: result.type, type }), usage: null, cost: 0 };
};

export const buildReport = (results: BatchResult[], expired: string[], batch: { created_at: string; ended_at: string }): BatchReport => {
  const usages = results.flatMap(({ usage }) => (usage === null ? [] : [usage]));
  return {
    results,
    expired,
    runTimeMs: Date.parse(batch.ended_at) - Date.parse(batch.created_at),
    cost: sum(results.map((item) => item.cost)),
    cacheWriteTokens: sum(usages.map((usage) => usage.cacheWrite)),
    cacheReadTokens: sum(usages.map((usage) => usage.cacheRead)),
    checks: countChecks(results),
  };
};

export const collectBatch = async (input: {
  batches: BatchesApi;
  batchId: string;
  load: () => Ledger;
  cost: (model: string, usage: TokenUsage) => number;
  context: (customId: string) => ResponseContext;
  wait: () => Promise<void>;
  save: (ledger: Ledger) => void;
  saveRaw: (customId: string, result: Anthropic.Messages.MessageBatchResult) => void;
}): Promise<{ ledger: Ledger; report: BatchReport }> => {
  const { batches, batchId } = input;
  let batch = await batches.retrieve(batchId);
  while (batch.processing_status !== 'ended') {
    await input.wait();
    batch = await batches.retrieve(batchId);
  }
  if (batch.ended_at === null) throw new Error(`the batch "${batchId}" has ended without an end time`);
  let ledger = input.load();
  const results: BatchResult[] = [];
  const expired: string[] = [];
  for await (const { custom_id, result } of await batches.results(batchId)) {
    input.saveRaw(custom_id, result);
    const id = batchEntryId(custom_id);
    const entry = ledger.find((candidate) => candidate.id === id);
    if (entry === undefined) throw new Error(`the ledger holds no id "${id}"`);
    const read = readResult(result, entry.model, input.cost, input.context(custom_id));
    ledger = settle(ledger, id, read.cost);
    results.push({ id: custom_id, ...read });
    if (result.type === 'expired') expired.push(custom_id);
  }
  input.save(ledger);
  return { ledger, report: buildReport(results, expired, { created_at: batch.created_at, ended_at: batch.ended_at }) };
};
