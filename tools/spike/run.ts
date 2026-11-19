import { join } from 'node:path';
import type Anthropic from '@anthropic-ai/sdk';
import { APIError } from '@anthropic-ai/sdk';
import { buildParams, countPromptTokens, type MessagesApi, readUsage, send, type TokenUsage } from './client.ts';
import { cost, maxCost } from './cost.ts';
import { classifyResponse } from './failure.ts';
import { scoreResponse } from './judge.ts';
import { type Entry, type Ledger, readLedger, reserve, settle, writeLedger } from './ledger.ts';
import { MODELS, type PlannedCall } from './plan.ts';
import type { ModelPrices, Prices } from './prices.ts';
import { applyCodeFields } from './request.ts';
import { type CallRecord, readRaw, readRecords, writeRaw, writeRecord } from './store.ts';

const PRICE_ROWS: Record<string, string> = {
  [MODELS.haiku]: 'Claude Haiku 5.5',
  [MODELS.sonnet]: 'Claude Sonnet 5.5',
  [MODELS.opus]: 'Claude Opus 5.5',
};

export const priceOf = (model: string, prices: Prices): ModelPrices => {
  const row = PRICE_ROWS[model];
  const found = row === undefined ? undefined : prices.models.get(row);
  if (found === undefined) throw new Error(`no price row for the model "${model}"`);
  return found;
};

export const costOf = (model: string, usage: TokenUsage, prices: Prices, batch = false): number =>
  cost(
    priceOf(model, prices),
    { inputTokens: usage.input, outputTokens: usage.output, cacheWriteTokens: usage.cacheWrite, cacheReadTokens: usage.cacheRead },
    batch ? prices.batchFactor : 1,
  );

const attempts = (ledger: Ledger, id: string): Entry[] =>
  ledger.filter((entry) => entry.id.includes('@') && entry.id.slice(0, entry.id.lastIndexOf('@')) === id);

const openEntry = (ledger: Ledger, id: string): Entry | undefined => {
  const latest = attempts(ledger, id).at(-1);
  return latest?.actual === undefined ? latest : undefined;
};

const reserved = (id: string, cause?: unknown): Error =>
  new Error(`the call "${id}" stays reserved. Check the console usage before you release it by hand`, { cause });

const MAY_BE_BILLED = [408, 499];

const notBilled = (error: unknown): error is APIError =>
  error instanceof APIError &&
  typeof error.status === 'number' &&
  !MAY_BE_BILLED.includes(error.status) &&
  (error.status < 500 || error.status === 529);

const toRecord = (planned: PlannedCall, message: Anthropic.Message, prices: Prices): CallRecord => {
  const usage = readUsage(message.usage);
  const result = { message, usage };
  const base = {
    id: planned.id,
    run: planned.run,
    sectionId: planned.sectionId,
    kind: planned.kind,
    model: planned.model,
    effort: planned.effort,
    usage,
    cost: costOf(planned.model, usage, prices),
    ...(planned.judged === undefined ? {} : { judged: planned.judged }),
  };
  if (planned.run === 'judge') return { ...base, outcome: scoreResponse(result, planned.kind) };
  const outcome = classifyResponse(result);
  if (outcome.kind !== 'lesson' || planned.fields === undefined) return { ...base, outcome };
  return { ...base, outcome, differed: applyCodeFields(outcome.lesson, planned.fields).differed };
};

const nextEntry = async (api: MessagesApi, planned: PlannedCall, ledger: Ledger, prices: Prices): Promise<Omit<Entry, 'actual'>> => {
  try {
    const prompt = await countPromptTokens(api, planned.call);
    const limit = maxCost(priceOf(planned.model, prices), prompt, buildParams(planned.call).max_tokens);
    return { id: `${planned.id}@${attempts(ledger, planned.id).length + 1}`, model: planned.model, batch: false, reserved: limit };
  } catch (error) {
    throw new Error(`the call "${planned.id}" failed before its reservation: ${(error as Error).message}`, { cause: error });
  }
};

export const runCalls = async (input: {
  dir: string;
  calls: PlannedCall[];
  api: MessagesApi;
  prices: Prices;
  ceiling: number;
  log: (line: string) => void;
}): Promise<{ done: number; skipped: number; stopped: string[] }> => {
  const { dir, calls, api, prices, ceiling, log } = input;
  const path = join(dir, 'ledger.json');
  let ledger = readLedger(path);
  const recorded = new Set(readRecords(dir).map((record) => record.id));
  let done = 0;
  let skipped = 0;
  const finish = (planned: PlannedCall, message: Anthropic.Message, entryId: string | undefined): void => {
    const record = toRecord(planned, message, prices);
    if (entryId !== undefined) {
      ledger = settle(ledger, entryId, record.cost);
      writeLedger(path, ledger);
    }
    writeRecord(dir, record);
    done += 1;
    log(`${planned.id}: ${record.outcome.kind}, ${record.cost.toFixed(4)} USD`);
  };
  for (const [index, planned] of calls.entries()) {
    const { id } = planned;
    if (recorded.has(id)) {
      skipped += 1;
      log(`${id}: skipped`);
      continue;
    }
    const open = openEntry(ledger, id);
    const raw = readRaw(dir, id);
    if (raw !== null) {
      finish(planned, raw, open?.id);
      continue;
    }
    if (open !== undefined) throw reserved(id);
    const entry = await nextEntry(api, planned, ledger, prices);
    const reservation = reserve(ledger, [entry], ceiling);
    if (!reservation.ok) {
      const stopped = calls.slice(index).map((call) => call.id);
      log(`the ceiling stops the run at "${id}" with ${reservation.remaining.toFixed(4)} USD left`);
      return { done, skipped, stopped };
    }
    ledger = reservation.ledger;
    writeLedger(path, ledger);
    let message: Anthropic.Message;
    try {
      ({ message } = await send(api, planned.call));
    } catch (error) {
      if (!notBilled(error)) throw reserved(id, error);
      ledger = settle(ledger, entry.id, 0);
      writeLedger(path, ledger);
      throw new Error(`the call "${id}" failed with ${error.type ?? error.name}`, { cause: error });
    }
    writeRaw(dir, id, message);
    finish(planned, message, entry.id);
  }
  return { done, skipped, stopped: [] };
};
