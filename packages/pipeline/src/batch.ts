import type Anthropic from '@anthropic-ai/sdk';
import { APIError } from '@anthropic-ai/sdk';
import { buildParams, countPromptTokens, type MessagesApi, readUsage, type TokenUsage } from './client.ts';
import { cost } from './cost.ts';
import { apiFailure, type CheckCounts, checkResponse, countChecks, type Outcome, type ResponseContext } from './failure.ts';
import { type CostGuard, type GuardEntry, guardEntry, type Refusal, reserveThen, settleResult } from './guard.ts';
import { sum } from './ledger.ts';
import type { PipelineSettings } from './models.ts';
import type { ModelPrices } from './prices.ts';
import {
  applyOutcomes,
  type BatchRecord,
  type BatchSection,
  type Plan,
  type PlannedSection,
  planRun,
  type RunInput,
  type RunReport,
  type RunRequest,
  type RunResult,
  requestOf,
  type SectionOutcome,
  type SourceState,
} from './run.ts';
import { failureOf } from './single.ts';

export const POLL_MS = 60_000;

export type BatchesApi = Pick<Anthropic['messages']['batches'], 'create' | 'retrieve' | 'results' | 'list'>;
type BatchResult = { id: string; outcome: Outcome; usage: TokenUsage | null; cost: number; differed?: string[] };
export type BatchReport = {
  results: { id: string; kind: Outcome['kind']; type?: string; usage: TokenUsage | null; cost: number }[];
  expired: string[];
  runTimeMs: number;
  cost: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
  checks: CheckCounts;
};

export type BatchDeps = {
  messages: MessagesApi;
  batches: BatchesApi;
  guard: CostGuard;
  pricesOf: (model: string) => ModelPrices;
  batchFactor: number;
  now: () => number;
  wait: (ms: number) => Promise<void>;
  deadline: number;
  save: (state: SourceState) => Promise<void>;
};

export type BatchRunInput = Omit<RunInput, 'send'> & { batch: BatchDeps };
type CollectInput = Pick<RunInput, 'learner' | 'previous'> & { batch: Omit<BatchDeps, 'messages' | 'save'> };

type Finished = { sectionId: string; hash: string; found: SectionOutcome };

export const readResult = (
  result: Anthropic.Messages.MessageBatchResult,
  model: string,
  cost: (model: string, usage: TokenUsage) => number,
  context: () => ResponseContext,
): Omit<BatchResult, 'id'> => {
  if (result.type === 'succeeded') {
    const usage = readUsage(result.message.usage);
    const { outcome, differed } = checkResponse({ message: result.message, usage }, context());
    return { outcome, usage, cost: cost(model, usage), ...(differed === undefined ? {} : { differed }) };
  }
  const type = result.type === 'errored' ? result.error.error.type : null;
  return { outcome: apiFailure({ name: result.type, type }), usage: null, cost: 0 };
};

const buildReport = (results: BatchResult[], expired: string[], batch: { created_at: string; ended_at: string }): BatchReport => {
  const usages = results.flatMap(({ usage }) => (usage === null ? [] : [usage]));
  return {
    results: results.map(({ id, outcome, usage, cost }) => ({
      id,
      kind: outcome.kind,
      ...(outcome.kind === 'api' ? { type: outcome.type } : {}),
      usage,
      cost,
    })),
    expired,
    runTimeMs: Date.parse(batch.ended_at) - Date.parse(batch.created_at),
    cost: sum(results.map((item) => item.cost)),
    cacheWriteTokens: sum(usages.map((usage) => usage.cacheWrite)),
    cacheReadTokens: sum(usages.map((usage) => usage.cacheRead)),
    checks: countChecks(results),
  };
};

export const reservationIds = (batch: BatchRecord): string[] => Object.keys(batch.sections).map((sectionId) => `${batch.runId}-${sectionId}`);

export const releaseBatch = async (state: SourceState, guard: CostGuard, learner: string): Promise<SourceState> => {
  const { batch, ...rest } = state;
  if (batch === undefined) return state;
  await guard.settle({ learner, costs: reservationIds(batch).map((id) => ({ id, actual: 0 })) });
  return rest;
};

const reportOf = (state: SourceState, sent: string[]): RunReport => ({
  firstImport: state.firstImport === true,
  sent,
  unchanged: [],
  empty: [],
  notImported: [],
  held: [],
  short: [],
  inOtherSource: [],
  failures: [],
  written: [],
  checks: countChecks([]),
});

const is4xx = (error: unknown): boolean => error instanceof APIError && error.status !== undefined && error.status >= 400 && error.status < 500;

export const isStale = (record: BatchRecord, settings: PipelineSettings, now: number): boolean =>
  now - Date.parse(record.submittedAt) > (record.batchId === undefined ? settings.pendingBatchLifetimeMs : settings.resultRetentionMs);

export const collectBatch = (input: CollectInput, state: SourceState, record: BatchRecord & { batchId: string }): Promise<RunResult> =>
  pollAndCollect(input, state, record, record.batchId, reportOf(state, Object.keys(record.sections)));

export const runBatch = async (input: BatchRunInput): Promise<RunResult> => {
  const { batch: deps, learner, settings } = input;
  let state = input.state;
  const record = state.batch;
  if (record !== undefined) {
    if (!isStale(record, settings, deps.now())) {
      const { batchId } = record;
      if (batchId === undefined) return { ok: false, pending: record, state, lessons: [], report: reportOf(state, []) };
      return collectBatch(input, state, { ...record, batchId });
    }
    state = await releaseBatch(state, deps.guard, learner);
    await deps.save(state);
  }
  return submit(input, state);
};

type Counted = { planned: PlannedSection; request: RunRequest; entry: GuardEntry };

const reserveBatch = async (
  input: BatchRunInput,
  plan: Plan,
  report: RunReport,
  batched: Counted[],
): Promise<{ reservation: Refusal | { ok: true }; batched: Counted[] }> => {
  const reserveAll = (list: Counted[]) =>
    reserveThen(
      input.batch.guard,
      {
        learner: input.learner,
        budget: plan.firstImport ? 'firstImport' : 'sync',
        entries: list.map(({ entry }) => entry),
        ...(input.trigger === undefined ? {} : { trigger: input.trigger }),
      },
      async () => undefined,
    );
  const reservation = await reserveAll(batched);
  if (reservation.ok) return { reservation, batched };
  const marked = batched.filter(({ planned }) => plan.state.sections[planned.section.id]?.regenerate === true);
  if (marked.length === 0) return { reservation, batched };
  for (const { planned } of marked) {
    const { regenerate: _dropped, ...rest } = plan.state.sections[planned.section.id] ?? {};
    plan.state.sections[planned.section.id] = rest;
  }
  report.regenerationDropped = {
    ids: marked.map(({ planned }) => planned.section.id),
    ...(reservation.limit === undefined ? {} : { limit: reservation.limit }),
  };
  const unmarked = batched.filter((item) => !marked.includes(item));
  return { reservation: unmarked.length === 0 ? reservation : await reserveAll(unmarked), batched: unmarked };
};

const submit = async (input: BatchRunInput, before: SourceState): Promise<RunResult> => {
  const { batch: deps, learner } = input;
  const plan = await planRun(input.doc, before, { ...input.settings, regenerate: true });
  const { firstImport, unchanged, empty, notImported, held, short, inOtherSource } = plan;
  const report: RunReport = {
    firstImport,
    sent: [],
    unchanged,
    empty,
    notImported,
    held,
    short,
    inOtherSource,
    failures: [],
    written: [],
    checks: countChecks([]),
  };
  if (plan.send.length === 0) return { ok: true, state: plan.state, lessons: [], report };
  const counted = await Promise.all(
    plan.send.map(async (planned) => {
      const request = requestOf(input, planned);
      try {
        const promptTokens = await countPromptTokens(deps.messages, request.call);
        const { model } = request.call;
        const entry = guardEntry(
          { id: request.id, model, batch: true, promptTokens, maxTokens: buildParams(request.call).max_tokens },
          deps.pricesOf(model),
          deps.batchFactor,
        );
        return { planned, request, entry };
      } catch (error) {
        return { planned, request, failure: { id: request.id, outcome: failureOf(error) } };
      }
    }),
  );
  const failed: Finished[] = counted.flatMap(({ request, failure }) =>
    failure === undefined ? [] : [{ sectionId: request.sectionId, hash: request.hash, found: failure }],
  );
  applyOutcomes({ state: plan.state, report, promptVersion: input.prompt.version, finished: failed });
  const counts = counted.flatMap(({ planned, request, entry }) => (entry === undefined ? [] : [{ planned, request, entry }]));
  if (counts.length === 0) return { ok: true, state: plan.state, lessons: [], report };
  let reserved: Awaited<ReturnType<typeof reserveBatch>>;
  try {
    reserved = await reserveBatch(input, plan, report, counts);
  } catch (error) {
    return { ok: false, error, state: plan.state, lessons: [], report };
  }
  const { batched, reservation } = reserved;
  if (!reservation.ok) {
    const { remaining, limit } = reservation;
    return { ok: false, remaining, ...(limit === undefined ? {} : { limit }), state: plan.state, lessons: [], report };
  }
  const first = batched[0];
  if (first === undefined) return { ok: true, state: plan.state, lessons: [], report };
  const pending: BatchRecord = {
    runId: input.runId,
    model: first.request.call.model,
    promptVersion: input.prompt.version,
    submittedAt: new Date(deps.now()).toISOString(),
    sections: Object.fromEntries(batched.map(({ planned }) => [planned.section.id, sectionOf(planned)])),
  };
  const pendingState: SourceState = { ...plan.state, batch: pending };
  try {
    await deps.save(pendingState);
  } catch (error) {
    await releaseBatch(pendingState, deps.guard, learner);
    return { ok: false, error, state: before, lessons: [], report };
  }
  return create(input, pendingState, pending, batched, report);
};

const sectionOf = ({ hash, fields, change }: PlannedSection): BatchSection => ({ hash, fields, change });

const create = async (
  input: BatchRunInput,
  pendingState: SourceState,
  pending: BatchRecord,
  batched: readonly { request: RunRequest }[],
  report: RunReport,
): Promise<RunResult> => {
  const { batch: deps, learner } = input;
  let batchId: string;
  try {
    const created = await deps.batches.create({
      requests: batched.map(({ request }) => ({ custom_id: request.sectionId, params: buildParams(request.call) })),
    });
    batchId = created.id;
  } catch (error) {
    if (!is4xx(error)) return { ok: false, error, state: pendingState, lessons: [], report };
    const released = await releaseBatch(pendingState, deps.guard, learner);
    await deps.save(released);
    return { ok: false, error, state: released, lessons: [], report };
  }
  report.sent = Object.keys(pending.sections);
  const open = { ...pending, batchId };
  const openState: SourceState = { ...pendingState, batch: open };
  try {
    await deps.save(openState);
  } catch (cause) {
    return {
      ok: false,
      error: new Error(`the batch "${batchId}" was created, but its id was not saved`, { cause }),
      state: openState,
      lessons: [],
      report,
    };
  }
  return pollAndCollect(input, openState, open, batchId, report);
};

const pollAndCollect = async (
  input: CollectInput,
  state: SourceState,
  record: BatchRecord,
  batchId: string,
  report: RunReport,
): Promise<RunResult> => {
  const { batch: deps, learner } = input;
  let batch = await deps.batches.retrieve(batchId);
  while (batch.processing_status !== 'ended' && deps.now() + POLL_MS <= deps.deadline) {
    await deps.wait(POLL_MS);
    batch = await deps.batches.retrieve(batchId);
  }
  if (batch.processing_status !== 'ended') return { ok: true, state, lessons: [], report: { ...report, batchOpen: batchId } };
  const endedAt = batch.ended_at;
  if (endedAt === null) throw new Error(`the batch "${batchId}" has ended without an end time`);
  const raw = new Map<string, Anthropic.Messages.MessageBatchResult>();
  for await (const { custom_id, result } of await deps.batches.results(batchId)) {
    if (!(custom_id in record.sections)) throw new Error(`the batch "${batchId}" holds the custom id "${custom_id}" outside its record`);
    raw.set(custom_id, result);
  }
  let read: ReturnType<typeof readAll>;
  try {
    read = readAll(input, record, raw);
    await deps.guard.settle({
      learner,
      costs: read.results.map(({ id, cost, outcome }) => ({ id: `${record.runId}-${id}`, actual: cost, result: settleResult(outcome) })),
    });
  } catch (error) {
    return { ok: false, error, state, lessons: [], report };
  }
  const { results, expired, finished } = read;
  const { batch: _collected, ...rest } = state;
  const next: SourceState = { ...rest, sections: { ...rest.sections } };
  const lessons = applyOutcomes({ state: next, report, promptVersion: record.promptVersion, finished });
  report.batch = buildReport(results, expired, { created_at: batch.created_at, ended_at: endedAt });
  return { ok: true, state: next, lessons, report };
};

const readAll = (
  input: CollectInput,
  record: BatchRecord,
  raw: ReadonlyMap<string, Anthropic.Messages.MessageBatchResult>,
): { results: BatchResult[]; expired: string[]; finished: Finished[] } => {
  const { pricesOf, batchFactor } = input.batch;
  const priced = (model: string, usage: TokenUsage): number =>
    cost(
      pricesOf(model),
      { inputTokens: usage.input, outputTokens: usage.output, cacheWriteTokens: usage.cacheWrite, cacheReadTokens: usage.cacheRead },
      batchFactor,
    );
  const results: BatchResult[] = [];
  const expired: string[] = [];
  const finished: Finished[] = [];
  for (const [sectionId, section] of Object.entries(record.sections)) {
    const result = raw.get(sectionId);
    const read =
      result === undefined
        ? { outcome: apiFailure({ name: 'missing', type: null }), usage: null, cost: 0 }
        : readResult(result, record.model, priced, () => contextOf(input, sectionId, section));
    if (result?.type === 'expired') expired.push(sectionId);
    results.push({ id: sectionId, ...read });
    const { outcome, differed } = read;
    finished.push({ sectionId, hash: section.hash, found: { id: sectionId, outcome, ...(differed === undefined ? {} : { differed }) } });
  }
  return { results, expired, finished };
};

const contextOf = (input: CollectInput, sectionId: string, { fields, change }: BatchSection): ResponseContext => {
  const stored = input.previous(sectionId);
  if (stored === undefined && change === 'changed') throw new Error(`no stored lesson for the changed section "${sectionId}"`);
  return { fields, previous: stored?.lesson ?? null };
};
