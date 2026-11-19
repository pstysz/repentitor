import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type BatchesApi, type BatchReport, collectBatch, submitBatch } from './batch.ts';
import type { MessagesApi } from './client.ts';
import { maxCost } from './cost.ts';
import { readLedger, writeLedger } from './ledger.ts';
import type { PlannedCall } from './plan.ts';
import type { Prices } from './prices.ts';
import { applyCodeFields } from './request.ts';
import { costOf, priceOf } from './run.ts';
import { type CallRecord, writeRaw, writeRecord } from './store.ts';

type Submitted = { batchId: string; submittedAt: string };

const batchPath = (dir: string): string => join(dir, 'batch.json');

const ledgerPath = (dir: string): string => join(dir, 'ledger.json');

const storeId = (id: string): string => `batch-${id}`;

const writeJson = (path: string, value: unknown): void => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);

const readSubmitted = (dir: string): Submitted | null => {
  if (!existsSync(batchPath(dir))) return null;
  return JSON.parse(readFileSync(batchPath(dir), 'utf8')) as Submitted;
};

const RECOVERY = [
  'the batch create call failed. The requests stay reserved in the ledger. Recover in 3 steps:',
  '1. Run batch-list and look for a batch created at that moment.',
  '2. If it exists, collect it with its id.',
  '3. If it does not exist, remove the open batch-* entries from the ledger by hand, then submit again.',
];

export const submitPlanned = async (input: {
  dir: string;
  calls: PlannedCall[];
  messages: MessagesApi;
  batches: BatchesApi;
  prices: Prices;
  ceiling: number;
  log: (line: string) => void;
}): Promise<{ ok: true; batchId: string } | { ok: false; remaining: number }> => {
  const { dir, calls, prices, log } = input;
  const existing = readSubmitted(dir);
  if (existing !== null) throw new Error(`the batch "${existing.batchId}" is already submitted. Collect it or remove ${batchPath(dir)}`);
  let reserved = false;
  let result: Awaited<ReturnType<typeof submitBatch>>;
  try {
    result = await submitBatch({
      messages: input.messages,
      batches: input.batches,
      requests: calls.map(({ id, call }) => ({ id, call })),
      ledger: readLedger(ledgerPath(dir)),
      ceiling: input.ceiling,
      maxCost: (model, promptTokens, maxTokens) => maxCost(priceOf(model, prices), promptTokens, maxTokens, prices.batchFactor),
      save: (ledger) => {
        writeLedger(ledgerPath(dir), ledger);
        reserved = true;
      },
    });
  } catch (error) {
    if (reserved) for (const line of RECOVERY) log(line);
    throw error;
  }
  if (!result.ok) {
    log(`the ceiling stops the batch with ${result.remaining.toFixed(4)} USD left`);
    return result;
  }
  writeJson(batchPath(dir), { batchId: result.batchId, submittedAt: new Date().toISOString() } satisfies Submitted);
  log(`the batch ${result.batchId} is submitted with ${calls.length} requests`);
  return { ok: true, batchId: result.batchId };
};

export const collectPlanned = async (input: {
  dir: string;
  calls: PlannedCall[];
  batches: BatchesApi;
  prices: Prices;
  wait: () => Promise<void>;
  log: (line: string) => void;
}): Promise<BatchReport> => {
  const { dir, calls, prices, log } = input;
  const submitted = readSubmitted(dir);
  if (submitted === null) throw new Error(`no batch is submitted, ${batchPath(dir)} is missing`);
  const { report } = await collectBatch({
    batches: input.batches,
    batchId: submitted.batchId,
    ledger: readLedger(ledgerPath(dir)),
    cost: (model, usage) => costOf(model, usage, prices, true),
    wait: input.wait,
    save: (ledger) => writeLedger(ledgerPath(dir), ledger),
    saveRaw: (customId, result) => writeRaw(dir, storeId(customId), result),
  });
  for (const { id, outcome, usage, cost } of report.results) {
    const planned = calls.find((call) => call.id === id);
    if (planned === undefined) throw new Error(`the plan holds no call "${id}"`);
    const record: CallRecord = {
      id: storeId(id),
      run: 'batch',
      sectionId: planned.sectionId,
      kind: planned.kind,
      model: planned.model,
      effort: planned.effort,
      usage,
      cost,
      outcome,
      ...(outcome.kind === 'lesson' && planned.fields !== undefined ? { differed: applyCodeFields(outcome.lesson, planned.fields).differed } : {}),
    };
    writeRecord(dir, record);
    log(`${record.id}: ${outcome.kind}, ${cost.toFixed(4)} USD`);
  }
  writeJson(join(dir, 'batch-report.json'), report);
  return report;
};

export const listBatches = async (batches: BatchesApi, limit = 20): Promise<{ id: string; createdAt: string; status: string }[]> => {
  const page = await batches.list({ limit });
  return page.data.map((batch) => ({ id: batch.id, createdAt: batch.created_at, status: batch.processing_status }));
};
