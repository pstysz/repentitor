import type { SyncTask } from '@repentitor/core/platform/sync-task';
import { type BatchRunInput, collectBatch, isStale, releaseBatch, runBatch } from './batch.ts';
import type { CheckCounts } from './failure.ts';
import { CODE_KEYS } from './request.ts';
import { isFirstImport, type RunReport, type RunResult, runSource, type SourceState } from './run.ts';
import { type SingleCallDeps, singleCalls } from './single.ts';

export type Trigger = SyncTask['trigger'];

export type PathInput = BatchRunInput & { trigger: Trigger; single: SingleCallDeps };

const singlePath = (input: PathInput, state: SourceState, waiting: readonly string[] = []): Promise<RunResult> =>
  runSource({ ...input, state, send: singleCalls(input.single), waiting });

const addChecks = (a: CheckCounts, b: CheckCounts): CheckCounts => ({
  codeFields: Object.fromEntries(CODE_KEYS.map((key) => [key, a.codeFields[key] + b.codeFields[key]])) as CheckCounts['codeFields'],
  cleaned: a.cleaned + b.cleaned,
});

const mergeReports = (collected: RunReport, single: RunReport, waiting: readonly string[]): RunReport => ({
  ...single,
  sent: [...collected.sent, ...single.sent],
  written: [...collected.written, ...single.written],
  failures: [...collected.failures, ...single.failures],
  unchanged: single.unchanged.filter((id) => !waiting.includes(id)),
  held: [...collected.held, ...single.held.filter((id) => !waiting.includes(id))],
  checks: addChecks(collected.checks, single.checks),
  ...(collected.batchOpen === undefined ? {} : { batchOpen: collected.batchOpen }),
  ...(collected.batch === undefined ? {} : { batch: collected.batch }),
});

export const runPath = async (input: PathInput): Promise<RunResult> => {
  const { batch: deps, settings, state } = input;
  if (input.trigger !== 'refresh' || isFirstImport(state)) return runBatch(input);
  const record = state.batch;
  if (record === undefined) return singlePath(input, state);
  if (isStale(record, settings, deps.now())) {
    const released = await releaseBatch(state, deps.guard, input.learner);
    await deps.save(released);
    return singlePath(input, released);
  }
  const { batchId } = record;
  if (batchId === undefined) return runBatch(input);
  const collected = await collectBatch({ ...input, batch: { ...deps, deadline: deps.now() } }, state, { ...record, batchId });
  if (!collected.ok) return collected;
  const waiting = Object.keys(record.sections);
  const single = await singlePath(input, collected.state, waiting);
  return { ...single, lessons: [...collected.lessons, ...single.lessons], report: mergeReports(collected.report, single.report, waiting) };
};
