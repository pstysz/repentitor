import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type BatchesApi, type BatchReport, batchEntryId, buildReport, collectBatch, readResult, submitBatch } from '@repentitor/pipeline/batch';
import type { MessagesApi, TokenUsage } from '@repentitor/pipeline/client';
import { maxCost } from '@repentitor/pipeline/cost';
import { type Ledger, readLedger, writeLedger } from '@repentitor/pipeline/ledger';
import type { Prices } from '@repentitor/pipeline/prices';
import type { PlannedCall } from './plan.ts';
import { costOf, priceOf } from './run.ts';
import { type CallRecord, ledgerPath, readBatchRaw, writeRaw, writeRecord } from './store.ts';

type Submitted = { batchId: string; submittedAt: string };

const batchPath = (dir: string): string => join(dir, 'batch.json');

const writeJson = (path: string, value: unknown): void => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);

const readSubmitted = (dir: string): Submitted | null => {
  if (!existsSync(batchPath(dir))) return null;
  return JSON.parse(readFileSync(batchPath(dir), 'utf8')) as Submitted;
};

const COLLECT = 'batch-collect --batch-id';

const createFailed = (at: string): string[] => [
  `the batch create call failed at ${at}. The requests stay reserved in the ledger. Recover in 3 steps:`,
  '1. Run batch-list and look for a batch created at that time.',
  `2. If it exists, run ${COLLECT} <id> with its id.`,
  '3. If it does not exist, remove the open batch-* entries from the ledger by hand, then submit again.',
];

const writeFailed = (batchId: string, path: string): string[] => [
  `the batch ${batchId} is created, but ${path} was not written. The batch is billed.`,
  `Run ${COLLECT} ${batchId} to collect it.`,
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
  if (existing !== null) throw new Error(`the batch "${existing.batchId}" is already submitted. Remove ${batchPath(dir)} to submit again`);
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
    if (reserved) for (const line of createFailed(new Date().toISOString())) log(line);
    throw error;
  }
  if (!result.ok) {
    log(`the ceiling stops the batch with ${result.remaining.toFixed(4)} USD left`);
    return result;
  }
  log(`the batch ${result.batchId} is created with ${calls.length} requests`);
  try {
    writeJson(batchPath(dir), { batchId: result.batchId, submittedAt: new Date().toISOString() } satisfies Submitted);
  } catch (error) {
    for (const line of writeFailed(result.batchId, batchPath(dir))) log(line);
    throw error;
  }
  return { ok: true, batchId: result.batchId };
};

const rebuildReport = async (input: {
  dir: string;
  calls: PlannedCall[];
  batches: BatchesApi;
  batchId: string;
  cost: (model: string, usage: TokenUsage) => number;
}): Promise<BatchReport> => {
  const batch = await input.batches.retrieve(input.batchId);
  if (batch.ended_at === null) throw new Error(`the batch "${input.batchId}" has ended without an end time`);
  const results: BatchReport['results'] = [];
  const expired: string[] = [];
  for (const planned of input.calls) {
    const result = readBatchRaw(input.dir, batchEntryId(planned.id));
    if (result === null) throw new Error(`the raw result of "${planned.id}" is missing`);
    results.push({ id: planned.id, ...readResult(result, planned.model, input.cost, planned.fields) });
    if (result.type === 'expired') expired.push(planned.id);
  }
  return buildReport(results, expired, { created_at: batch.created_at, ended_at: batch.ended_at });
};

const isSettled = (ledger: Ledger, calls: PlannedCall[]): boolean =>
  calls.every(({ id }) => ledger.find((entry) => entry.id === batchEntryId(id))?.actual !== undefined);

export const collectPlanned = async (input: {
  dir: string;
  calls: PlannedCall[];
  batches: BatchesApi;
  prices: Prices;
  batchId?: string;
  promptVersion: number;
  wait: () => Promise<void>;
  log: (line: string) => void;
}): Promise<BatchReport> => {
  const { dir, calls, batches, prices, log } = input;
  let batchId = input.batchId;
  let given: Submitted | null = null;
  if (batchId === undefined) {
    const submitted = readSubmitted(dir);
    if (submitted === null) throw new Error(`no batch is submitted, ${batchPath(dir)} is missing`);
    batchId = submitted.batchId;
  } else {
    given = { batchId, submittedAt: (await batches.retrieve(batchId)).created_at };
  }
  const cost = (model: string, usage: TokenUsage): number => costOf(model, usage, prices, true);
  const report = isSettled(readLedger(ledgerPath(dir)), calls)
    ? await rebuildReport({ dir, calls, batches, batchId, cost })
    : (
        await collectBatch({
          batches,
          batchId,
          load: () => readLedger(ledgerPath(dir)),
          cost,
          fields: (customId) => calls.find(({ id }) => id === customId)?.fields,
          wait: input.wait,
          save: (settled) => writeLedger(ledgerPath(dir), settled),
          saveRaw: (customId, result) => {
            if (!calls.some(({ id }) => id === customId)) throw new Error(`the plan holds no call "${customId}"`);
            writeRaw(dir, batchEntryId(customId), result);
          },
        })
      ).report;
  if (given !== null) writeJson(batchPath(dir), given);
  for (const { id, outcome, usage, cost, differed } of report.results) {
    const planned = calls.find((call) => call.id === id) as PlannedCall;
    const record: CallRecord = {
      id: batchEntryId(id),
      run: 'batch',
      sectionId: planned.sectionId,
      kind: planned.kind,
      model: planned.model,
      effort: planned.effort,
      promptVersion: input.promptVersion,
      usage,
      cost,
      outcome,
      ...(differed === undefined ? {} : { differed }),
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
