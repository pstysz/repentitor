import { type SyncTask, syncTaskSchema } from '@repentitor/core/platform/sync-task';
import { dayKey } from '@repentitor/core/stats/flush';
import { learnerSchema } from '@repentitor/core/store/learner';
import {
  type Limits,
  type ModelFeatures,
  type ModelPricesConfig,
  modelFeaturesOf,
  modelSettingsOf,
  serviceStateOf,
} from '@repentitor/core/store/platform-config';
import { type BatchesApi, collectBatch, isStale, releaseBatch } from '@repentitor/pipeline/batch';
import type { MessagesApi, TokenUsage } from '@repentitor/pipeline/client';
import { cost, maxCost } from '@repentitor/pipeline/cost';
import type { CostGuard } from '@repentitor/pipeline/guard';
import type { PipelineSettings } from '@repentitor/pipeline/models';
import { runPath } from '@repentitor/pipeline/path';
import type { ModelPrices } from '@repentitor/pipeline/prices';
import { toProfile } from '@repentitor/pipeline/request';
import { type BatchRecord, isFirstImport, planRun, type RunReport, type RunResult, type SourceState } from '@repentitor/pipeline/run';
import type { ReadDoc } from '../grant/read-doc.ts';
import { NO_USAGE, settingsFor } from '../model/call.ts';
import { type LogWrite, logModelCall, type ModelCallLine } from '../model/log.ts';
import type { HealthCount } from '../platform/log-error.ts';
import { type DocRead, docRead } from './doc-read.ts';
import type { LevelRun } from './level.ts';
import { logRegenerationDropped, logSyncDocFailed, logSyncError, logSyncPaused, logSyncRun, logSyncSkipped, type SyncRunLine } from './log.ts';
import { freeIds, type Lease, type Outcome, prepareState, type RunKey, type Store } from './write.ts';

export type SyncRunDeps = {
  store: (key: RunKey) => Store;
  learner: (uid: string) => Promise<unknown>;
  sourceExists: (uid: string, sourceId: string) => Promise<boolean>;
  config: () => Promise<unknown>;
  timezone: (uid: string) => Promise<string | undefined>;
  isAdmin: (uid: string) => Promise<boolean>;
  readDoc: (uid: string, docId: string) => Promise<ReadDoc>;
  guard: (options: { limits: Limits; admin: boolean; modelFeatures: ModelFeatures }) => CostGuard;
  messages: () => MessagesApi;
  batches: () => BatchesApi;
  settings: PipelineSettings;
  prompt: { version: number; body: string };
  timeoutMs: number;
  marginMs: number;
  now: () => number;
  wait: (ms: number) => Promise<void>;
  newRunId: () => string;
  level: LevelRun;
  write?: LogWrite;
  count: HealthCount;
};

type Ids = Pick<SyncTask, 'uid' | 'sourceId' | 'trigger'> & { runId: string };
type Taken = Extract<Lease, { kind: 'taken' }>;
type Leased = { deps: SyncRunDeps; ids: Ids; store: Store; lease: Taken; learner: unknown; config: unknown; start: number };
type DocFailure = Extract<DocRead, { ok: false }>['failure'] | { case: 'readError' };

const tokensOf = ({ input, output, thinking, cacheWrite, cacheRead }: TokenUsage) => ({
  inputTokens: input,
  outputTokens: output,
  thinkingTokens: thinking,
  cacheWriteTokens: cacheWrite,
  cacheReadTokens: cacheRead,
});

const pricesFrom =
  (prices: Record<string, ModelPricesConfig>) =>
  (model: string): ModelPrices => {
    const found = Object.hasOwn(prices, model) ? prices[model] : undefined;
    if (found === undefined) throw new Error(`the model ${model} has no prices`);
    return found;
  };

const quiet = (report: RunReport): boolean =>
  report.stopped !== true && [report.sent, report.written, report.failures, report.held, report.inOtherSource].every((ids) => ids.length === 0);

const outcomeOf = (result: RunResult): Outcome => {
  if (!result.ok) {
    if ('error' in result) return { result: 'failed', cause: 'pipeline' };
    if (!('remaining' in result)) return { result: 'waiting' };
    return { result: result.limit === 'importPool' ? 'deferred' : 'limited' };
  }
  if (result.report.batchOpen !== undefined) return { result: 'waiting' };
  return quiet(result.report) ? { result: 'noChanges' } : { result: 'ok' };
};

const batchStateOf = (state: SourceState, report?: RunReport): SyncRunLine['batch'] => {
  if (state.batch !== undefined) return 'open';
  return report?.batch === undefined ? 'none' : 'collected';
};

const countsOf = (report: RunReport, taken: readonly string[]) => ({
  sent: report.sent.length,
  written: report.written.filter((id) => !taken.includes(id)).length,
  unchanged: report.unchanged.length,
  empty: report.empty.length,
  notImported: report.notImported.length,
  held: report.held.length,
  short: report.short.length,
  inOtherSource: report.inOtherSource.length + taken.length,
  failures: report.failures.length,
});

const recordFailure = async (
  { deps, ids, store }: Pick<Leased, 'deps' | 'ids' | 'store'>,
  cause: Parameters<Store['fail']>[0],
  status?: number,
): Promise<boolean> => {
  const failed = await store.fail(cause, status);
  if (failed === false) return false;
  if (failed.pausedNow) logSyncPaused({ uid: ids.uid, sourceId: ids.sourceId, failedRuns: failed.failedRuns }, deps.write);
  return true;
};

const docsOf = (failure: DocFailure): { docs?: { ok?: number; failed?: number } } => {
  if ('status' in failure) return { docs: { failed: 1 } };
  return failure.case === 'readError' ? {} : { docs: { ok: 1 } };
};

const settleBatch = async (
  { deps, ids, store, config }: Pick<Leased, 'deps' | 'ids' | 'store' | 'config'>,
  state: SourceState,
  release = false,
): Promise<SourceState> => {
  const record = state.batch;
  if (record === undefined) return state;
  const { uid } = ids;
  try {
    const { prices, batchFactor, limits } = modelSettingsOf(config);
    const guardOf = async () => deps.guard({ limits, admin: await deps.isAdmin(uid), modelFeatures: modelFeaturesOf(config) });
    if (isStale(record, deps.settings, deps.now())) {
      if (!release) return state;
      const released = await releaseBatch(state, await guardOf(), uid);
      await store.save(released);
      return released;
    }
    const { batchId } = record;
    if (batchId === undefined) return state;
    const stored = await store.storedLessons(Object.keys(record.sections));
    const batch = {
      batches: deps.batches(),
      guard: await guardOf(),
      pricesOf: pricesFrom(prices),
      batchFactor,
      now: deps.now,
      wait: deps.wait,
      deadline: deps.now(),
    };
    const collected = await collectBatch({ learner: uid, previous: (sectionId) => stored.get(sectionId), batch }, state, { ...record, batchId });
    if (!collected.ok && 'error' in collected) await logSyncError({ ...ids, error: collected.error }, deps);
  } catch (error) {
    await logSyncError({ ...ids, error }, deps);
  }
  return state;
};

const docFailed = async (leased: Leased, failure: DocFailure): Promise<void> => {
  const { deps, ids, store, lease, start } = leased;
  const { write } = deps;
  if (failure.case !== 'duplicateHeadings')
    logSyncDocFailed({ ...ids, case: failure.case, ...('status' in failure ? { status: failure.status } : {}) }, write);
  const state = await settleBatch(leased, lease.state, true);
  if (!(await recordFailure({ deps, ids, store }, failure.case, 'status' in failure ? failure.status : undefined))) return;
  logSyncRun(
    {
      ...ids,
      result: 'failed',
      cause: failure.case,
      firstImport: isFirstImport(state),
      counts: {},
      sent: [],
      batch: batchStateOf(state),
      durationMs: deps.now() - start,
    },
    write,
  );
  await deps.count({ ...docsOf(failure), sync: { failed: 1 } });
};

const sentIds = async (
  doc: Extract<DocRead, { ok: true }>['doc'],
  state: SourceState,
  settings: PipelineSettings,
  trigger: Ids['trigger'],
): Promise<string[]> => {
  const plan = await planRun(doc, state, { ...settings, regenerate: trigger !== 'refresh' });
  const planned = plan.send.map(({ section }) => section.id);
  const batched = Object.keys(state.batch?.sections ?? {});
  return [...new Set([...planned, ...batched])];
};

const droppedCount = (dropped: RunReport['regenerationDropped']): { regenerationDropped?: number } =>
  dropped === undefined ? {} : { regenerationDropped: dropped.ids.length };

const logDropped = ({ deps, ids }: Leased, dropped: RunReport['regenerationDropped']): void => {
  if (dropped === undefined) return;
  logRegenerationDropped({ ...ids, ids: dropped.ids, ...(dropped.limit === undefined ? {} : { limit: dropped.limit }) }, deps.write);
};

const suggestLevel = async (
  { deps, ids, config }: Leased,
  { firstImport, written, admin, deadline }: { firstImport: boolean; written: number; admin: boolean; deadline: number },
): Promise<void> => {
  if (!firstImport || written === 0) return;
  await deps
    .level({ uid: ids.uid, config, admin, timeoutMs: deadline - deps.now(), write: deps.write })
    .catch((error: unknown) => logSyncError({ ...ids, error }, deps));
};

const sync = async (leased: Leased): Promise<void> => {
  const { deps, ids, store, lease, start } = leased;
  const { uid } = ids;
  const { prompt, write } = deps;
  const others = await store.otherSources();
  if (lease.docId === undefined) return docFailed(leased, { case: 'readError' });
  const read = docRead(await deps.readDoc(uid, lease.docId));
  if (!read.ok) return docFailed(leased, read.failure);
  const settings = { ...deps.settings, model: settingsFor(leased.config, 'lesson', deps.settings.allowlist).model };
  const free = await store.storedLessons(freeIds(lease.state.sections, others, read.ids));
  const state: SourceState = { ...lease.state, sections: prepareState(lease.state.sections, others, read.ids, (id) => free.get(id)?.hash) };
  const sent = (await sentIds(read.doc, state, settings, ids.trigger)).filter((id) => !free.has(id));
  const stored = new Map([...free, ...(await store.storedLessons(sent))]);
  const profile = toProfile(learnerSchema.parse(leased.learner));
  const timeZone = await deps.timezone(uid);
  if (timeZone === undefined) throw new Error('the account has no timezone');
  const { prices, batchFactor, limits } = modelSettingsOf(leased.config);
  const admin = await deps.isAdmin(uid);
  const guard = deps.guard({ limits, admin, modelFeatures: modelFeaturesOf(leased.config) });
  const pricesOf = pricesFrom(prices);
  const deadline = start + deps.timeoutMs - deps.marginMs;
  const messages = deps.messages();
  const line = { uid, taskClass: 'lesson', effort: settings.effort } as const;
  let record: BatchRecord | undefined = state.batch;
  const result = await runPath({
    trigger: ids.trigger,
    doc: read.doc,
    state,
    settings,
    prompt,
    profile,
    date: dayKey(start, timeZone),
    runId: ids.runId,
    learner: uid,
    previous: (sectionId) => stored.get(sectionId),
    single: {
      messages,
      guard,
      maxCost: (model, promptTokens, maxTokens) => maxCost(pricesOf(model), promptTokens, maxTokens),
      cost: (model, usage) => cost(pricesOf(model), tokensOf(usage)),
      deadline,
      onCall: ({ model, usage, actual, durationMs, result }) =>
        logModelCall({ ...line, model, promptVersion: prompt.version, ...tokensOf(usage ?? NO_USAGE), durationMs, costUsd: actual, result }, write),
    },
    batch: {
      messages,
      batches: deps.batches(),
      guard,
      pricesOf,
      batchFactor,
      now: deps.now,
      wait: deps.wait,
      deadline,
      save: async (saved) => {
        await store.save(saved);
        record = saved.batch;
      },
    },
  });
  const { report } = result;
  for (const entry of report.batch?.results ?? []) {
    const callResult: ModelCallLine['result'] = entry.kind === 'lesson' ? 'ok' : entry.kind;
    logModelCall(
      {
        ...line,
        model: record?.model ?? settings.model,
        promptVersion: record?.promptVersion ?? prompt.version,
        ...tokensOf(entry.usage ?? NO_USAGE),
        durationMs: report.batch?.runTimeMs ?? 0,
        costUsd: entry.cost,
        result: callResult,
      },
      write,
    );
  }
  const outcome = outcomeOf(result);
  const { regenerationDropped: dropped } = report;
  const finished = await store.finish({
    state: result.state,
    leased: lease.state.sections,
    lessons: result.lessons,
    title: read.title,
    docIds: read.ids,
    outcome,
    ...droppedCount(dropped),
  });
  if (!result.ok && 'error' in result) await logSyncError({ ...ids, error: result.error }, deps);
  if (finished === false) return;
  logDropped(leased, dropped);
  const counts = countsOf(report, finished.taken);
  logSyncRun(
    {
      ...ids,
      result: finished.result,
      ...(outcome.result === 'failed' ? { cause: outcome.cause } : {}),
      firstImport: report.firstImport,
      counts,
      sent: report.sent,
      batch: batchStateOf(result.state, report),
      durationMs: deps.now() - start,
    },
    write,
  );
  await deps.count({ docs: { ok: 1 }, sync: { [finished.result]: 1 } });
  await suggestLevel(leased, { firstImport: report.firstImport, written: counts.written, admin, deadline });
};

const thrown = async (
  { deps, ids }: Pick<Leased, 'deps' | 'ids'>,
  leased: Pick<Leased, 'store' | 'lease' | 'config'> | undefined,
  error: unknown,
): Promise<void> => {
  if (leased !== undefined) {
    await settleBatch({ deps, ids, ...leased }, leased.lease.state);
    if (await recordFailure({ deps, ids, store: leased.store }, 'error').catch(() => false)) await deps.count({ sync: { failed: 1 } });
  }
  await logSyncError({ ...ids, error }, deps);
};

export const createSyncRun =
  (deps: SyncRunDeps) =>
  async (data: unknown): Promise<void> => {
    const { write } = deps;
    const start = deps.now();
    const parsed = syncTaskSchema.safeParse(data);
    if (!parsed.success) {
      await logSyncError({ error: parsed.error }, deps);
      return;
    }
    const { uid, sourceId, trigger } = parsed.data;
    const ids: Ids = { uid, sourceId, trigger, runId: deps.newRunId() };
    const skip = (reason: Parameters<typeof logSyncSkipped>[0]['reason']): void => logSyncSkipped({ uid, sourceId, trigger, reason }, write);
    let leased: Pick<Leased, 'store' | 'lease' | 'config'> | undefined;
    try {
      const learner = await deps.learner(uid);
      if (learner === undefined) return skip('noLearner');
      if (!(await deps.sourceExists(uid, sourceId))) return skip('noSource');
      const config = await deps.config();
      if (serviceStateOf(config) !== 'normal') return skip('serviceState');
      const store = deps.store(ids);
      const lease = await store.takeLease(start, deps.timeoutMs);
      if (lease.kind === 'paused' && lease.batch !== undefined) await settleBatch({ deps, ids, store, config }, { sections: {}, batch: lease.batch });
      if (lease.kind !== 'taken') return skip(lease.kind);
      leased = { store, lease, config };
      await sync({ deps, ids, ...leased, learner, start });
    } catch (error) {
      await thrown({ deps, ids }, leased, error);
    }
  };
