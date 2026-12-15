import { type SpawnSyncReturns, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import type { GoogleDoc } from '@repentitor/core/lesson/flatten';
import { dayKey } from '@repentitor/core/stats/flush';
import { CALL_TASK_CLASSES, type CallTaskClass, INTERACTIVE_TASK_CLASSES, type InteractiveTaskClass } from '@repentitor/core/store/platform-config';
import { type BatchesApi, releaseBatch } from '@repentitor/pipeline/batch';
import { createSdk, type MessagesApi, readKey } from '@repentitor/pipeline/client';
import { cost, maxCost } from '@repentitor/pipeline/cost';
import {
  GOLDEN_DIR,
  GOLDEN_SOURCES,
  type GoldenSource,
  goldenFile,
  goldenSections,
  type Recording,
  replay,
  replayTask,
  type TaskRecording,
  taskGoldenFile,
} from '@repentitor/pipeline/golden';
import { readLedger, spent, writeJson } from '@repentitor/pipeline/ledger';
import { MODEL_IDS, type PipelineSettings, readPipelineSettings } from '@repentitor/pipeline/models';
import { runPath } from '@repentitor/pipeline/path';
import { type ModelPrices, type Prices, readPrices } from '@repentitor/pipeline/prices';
import { lessonCall, loadPrompt, toProfile } from '@repentitor/pipeline/request';
import type { BatchRecord, PlannedSection, RunResult, SendPort, SourceState, StoredLesson } from '@repentitor/pipeline/run';
import { type SingleCallDeps, singleCalls } from '@repentitor/pipeline/single';
import { configValues } from '../platform-config.ts';
import { fileGuard } from './guard.ts';
import { withLock } from './lock.ts';
import { type Choice, choose, criteriaOf, measureClass, paidCall, requestOf } from './measure.ts';

export type Deps = {
  log: (line: string) => void;
  now?: () => Date;
  wait?: (ms: number) => Promise<void>;
  messages?: (apiKey: string) => MessagesApi;
  batches?: (apiKey: string) => BatchesApi;
  golden?: string;
  cost: (estimate: number, ledger: string) => string;
};

type Profile = {
  settings: { timezone: string };
  learner: { displayName: string; nativeLanguage: string; level: string; interests: string[] };
};

type Values = {
  doc?: string;
  dir?: string;
  profile?: string;
  ceiling?: string;
  key?: string;
  source?: string;
  model?: string;
  out?: string;
  wait?: boolean;
  'batch-id'?: string;
  trigger?: string;
  task?: string;
  'owner-approved'?: boolean;
};

const CLI = 'node tools/pipeline/cli.ts';

const PIN_WINDOW_MS = 10 * 60_000;

const USAGE = [
  `usage: ${CLI} run --doc <documents.get JSON> --dir <state dir> --profile <profile JSON> --ceiling <USD> --trigger schedule|refresh --key <key file> [--wait] [--batch-id <id>] [--owner-approved]`,
  `       ${CLI} batches --key <key file>`,
  `       ${CLI} release --dir <dir>`,
  `       ${CLI} record --key <key file> --dir <ledger dir> --ceiling <USD> [--source doc-flatten|doc-private|--task <class>|all] [--model <model id>] [--out <dir>] [--owner-approved]`,
  `       ${CLI} measure --key <key file> --dir <ledger dir> --ceiling <USD> [--task <class>] [--owner-approved]`,
].join('\n');

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;

const readState = (path: string): SourceState => (existsSync(path) ? readJson<SourceState>(path) : { sections: {} });

const batchesOf = (deps: Deps, apiKey: string): BatchesApi => (deps.batches ?? ((secret) => createSdk(secret).messages.batches))(apiKey);

const messagesOf = (deps: Deps, apiKey: string): MessagesApi => (deps.messages ?? ((secret) => createSdk(secret).messages))(apiKey);

const readPrompt = () => loadPrompt(readFileSync(new URL('../../packages/pipeline/prompts/lesson.md', import.meta.url), 'utf8'));

const readCeiling = (ceiling: string): number => {
  const limit = Number(ceiling);
  if (!Number.isFinite(limit) || limit <= 0) throw new Error('--ceiling must be a positive number');
  return limit;
};

const round = (usd: number): number => Math.round(usd * 10_000) / 10_000;

const costCheck = (values: Values, deps: Deps, ledger: string, limit: number): boolean => {
  if (values['owner-approved'] === true) return true;
  const used = spent(readLedger(ledger));
  const estimate = round(Math.max(0, limit - used));
  const verdict = deps.cost(estimate, ledger);
  if (verdict === 'run') return true;
  deps.log(verdict);
  deps.log(`estimate ${estimate} USD: ceiling ${limit} minus spent ${round(used)}`);
  deps.log('after an owner answer, run again with --owner-approved');
  return false;
};

const withCostCheck = (values: Values, deps: Deps, dir: string, limit: number, body: () => Promise<number>): Promise<number> =>
  withLock(dir, async () => (costCheck(values, deps, join(dir, 'ledger.json'), limit) ? body() : 3));

const requestsOf = (counts: Awaited<ReturnType<BatchesApi['retrieve']>>['request_counts']): number =>
  Object.values(counts).reduce((total, count) => total + count, 0);

const pin = async (state: SourceState, batches: BatchesApi, batchId: string): Promise<SourceState | string> => {
  const record = state.batch;
  if (record === undefined) return 'no pending batch to pin';
  if (record.batchId !== undefined) return `the batch ${record.batchId} is already pinned`;
  const { created_at, request_counts } = await batches.retrieve(batchId);
  if (Math.abs(Date.parse(created_at) - Date.parse(record.submittedAt)) > PIN_WINDOW_MS) {
    return `the batch ${batchId} was created at ${created_at}, more than 10 minutes from the submit time ${record.submittedAt}`;
  }
  const requests = requestsOf(request_counts);
  const sections = Object.keys(record.sections).length;
  if (requests !== sections) return `the batch ${batchId} holds ${requests} requests, the pending batch has ${sections} sections`;
  return { ...state, batch: { ...record, batchId } };
};

const recoveryOf = (record: BatchRecord, key: string, dir: string): string[] => [
  `the batch submitted at ${record.submittedAt} has no batch id. Its create call failed, but the batch may exist.`,
  `1. Run \`${CLI} batches --key ${key}\` and look for a batch created near ${record.submittedAt} with ${Object.keys(record.sections).length} requests.`,
  `2. If it is there, run \`${CLI} run ... --batch-id <id>\` with the flags of this run.`,
  `3. If it is not there, run \`${CLI} release --dir ${dir}\`.`,
];

const exitOf = (result: RunResult, log: Deps['log'], key: string, dir: string): number => {
  const { sent, written, unchanged, held, failures } = result.report;
  log(`sent ${sent.length}, written ${written.length}, unchanged ${unchanged.length}, held ${held.length}, failures ${failures.length}`);
  if (result.ok) {
    if (result.report.batchOpen !== undefined) log(`batch ${result.report.batchOpen} is open. Run again to collect it`);
    return 0;
  }
  if ('pending' in result) {
    for (const line of recoveryOf(result.pending, key, dir)) log(line);
    return 1;
  }
  if ('error' in result) {
    log(`stopped on an error: ${messageOf(result.error)}`);
    return 1;
  }
  log(`reservation refused, remaining budget: ${result.remaining.toFixed(4)} USD`);
  return 2;
};

async function run(values: Values, deps: Deps): Promise<number> {
  const { doc, dir, profile, ceiling, key, trigger } = values;
  if (doc === undefined || dir === undefined || profile === undefined || ceiling === undefined || key === undefined || trigger === undefined) {
    throw new Error(USAGE);
  }
  if (trigger !== 'schedule' && trigger !== 'refresh') throw new Error('--trigger must be schedule or refresh');
  const limit = readCeiling(ceiling);
  const apiKey = readKey(key);
  const batches = batchesOf(deps, apiKey);
  mkdirSync(dir, { recursive: true });
  return withCostCheck(values, deps, dir, limit, async () => {
    const { settings, learner } = readJson<Profile>(profile);
    const clock = () => (deps.now ?? (() => new Date()))().getTime();
    const now = new Date(clock());
    const sourcePath = join(dir, 'source.json');
    const lessonsDir = join(dir, 'lessons');
    const lessonPath = (sectionId: string): string => join(lessonsDir, `${sectionId}.json`);
    let state = readState(sourcePath);
    const batchId = values['batch-id'];
    if (batchId !== undefined) {
      const pinned = await pin(state, batches, batchId);
      if (typeof pinned === 'string') {
        deps.log(pinned);
        return 1;
      }
      state = pinned;
      writeJson(sourcePath, state);
    }
    const pipelineSettings = readPipelineSettings();
    const prices = readPrices();
    const messages = messagesOf(deps, apiKey);
    const guard = fileGuard(join(dir, 'ledger.json'), limit, pipelineSettings.callTimeoutMs);
    const result = await runPath({
      trigger,
      doc: readJson<GoogleDoc>(doc),
      state,
      settings: pipelineSettings,
      prompt: readPrompt(),
      profile: toProfile(learner),
      date: dayKey(now.getTime(), settings.timezone),
      runId: now.toISOString().replace(/[-:.]/g, ''),
      learner: basename(dir),
      previous: (sectionId) => (existsSync(lessonPath(sectionId)) ? readJson<StoredLesson>(lessonPath(sectionId)) : undefined),
      single: { messages, guard, ...standardCosts(prices) },
      batch: {
        messages,
        batches,
        guard,
        pricesOf: (model) => pricesOf(prices, model),
        batchFactor: prices.batchFactor,
        now: clock,
        wait: deps.wait ?? ((ms) => sleep(ms)),
        deadline: values.wait === true ? Number.POSITIVE_INFINITY : clock(),
        save: async (saved) => writeJson(sourcePath, saved),
      },
    });
    if (!('remaining' in result) || result.report.sent.length > 0) {
      mkdirSync(lessonsDir, { recursive: true });
      for (const { sectionId, stored } of result.lessons) writeJson(lessonPath(sectionId), stored);
      writeJson(sourcePath, result.state);
      writeJson(join(dir, 'report.json'), result.report);
    }
    return exitOf(result, deps.log, key, dir);
  });
}

async function listBatches({ key }: Values, deps: Deps): Promise<number> {
  if (key === undefined) throw new Error(USAGE);
  const page = await batchesOf(deps, readKey(key)).list({ limit: 20 });
  for (const { id, created_at, processing_status, request_counts } of page.data) {
    deps.log(`${id} ${created_at} ${processing_status} ${requestsOf(request_counts)} requests`);
  }
  return 0;
}

async function release({ dir }: Values, deps: Deps): Promise<number> {
  if (dir === undefined) throw new Error(USAGE);
  if (!existsSync(dir)) {
    deps.log('no batch is pending');
    return 0;
  }
  return withLock(dir, async () => {
    const sourcePath = join(dir, 'source.json');
    const state = readState(sourcePath);
    const record = state.batch;
    if (record === undefined) {
      deps.log('no batch is pending');
      return 0;
    }
    if (record.batchId !== undefined) {
      deps.log(`the batch ${record.batchId} is open. Collect it with run, release takes only a pending batch`);
      return 1;
    }
    const guard = fileGuard(join(dir, 'ledger.json'), Number.POSITIVE_INFINITY, readPipelineSettings().callTimeoutMs);
    writeJson(sourcePath, await releaseBatch(state, guard, basename(dir)));
    deps.log(`released the pending batch submitted at ${record.submittedAt}`);
    return 0;
  });
}

const readSources = (source: string | undefined): readonly GoldenSource[] => {
  if (source === undefined) return GOLDEN_SOURCES;
  const found = GOLDEN_SOURCES.find((name) => name === source);
  if (found === undefined) throw new Error(`--source must be one of ${GOLDEN_SOURCES.join(', ')}`);
  return [found];
};

const readModels = (model: string | undefined, allowlist: readonly string[]): readonly string[] => {
  if (model === undefined) return allowlist;
  if (!allowlist.includes(model)) throw new Error(`--model must be one of ${allowlist.join(', ')}`);
  return [model];
};

const pricesOf = (table: Prices, model: string): ModelPrices => {
  const name = Object.keys(MODEL_IDS).find((key) => MODEL_IDS[key] === model);
  const prices = name === undefined ? undefined : table.models.get(name);
  if (prices === undefined) throw new Error(`no prices for the model "${model}"`);
  return prices;
};

const standardCosts = (prices: Prices): Pick<SingleCallDeps, 'maxCost' | 'cost'> => ({
  maxCost: (model, promptTokens, maxTokens) => maxCost(pricesOf(prices, model), promptTokens, maxTokens),
  cost: (model, { input, output, cacheWrite, cacheRead }) =>
    cost(pricesOf(prices, model), { inputTokens: input, outputTokens: output, cacheWriteTokens: cacheWrite, cacheReadTokens: cacheRead }),
});

type Capture = { message?: Recording['message'] | undefined };

const capturing = (real: MessagesApi, capture: Capture): MessagesApi => ({
  countTokens: (...args) => real.countTokens(...args),
  stream: (...args) => {
    const stream = real.stream(...args);
    stream.on('finalMessage', (message) => {
      capture.message = message;
    });
    return stream;
  },
});

type Job = { model: string; source: GoldenSource; planned: PlannedSection };

const plannedJobs = async (sources: readonly GoldenSource[], models: readonly string[], firstImportSize: number): Promise<Job[]> => {
  const jobs: Job[] = [];
  for (const source of sources) {
    const sections = await goldenSections(source, firstImportSize);
    for (const model of models) jobs.push(...sections.map((planned) => ({ model, source, planned })));
  }
  return jobs;
};

type Recorder = {
  send: SendPort;
  capture: Capture;
  settings: PipelineSettings;
  prompt: ReturnType<typeof readPrompt>;
  profile: ReturnType<typeof toProfile>;
  date: string;
  runId: string;
  golden: string;
  log: (line: string) => void;
};

type Step = 'recorded' | 'missing' | { remaining: number } | { error: unknown };

const writeGolden = (golden: string, file: string, value: unknown): void => {
  const path = join(golden, file);
  mkdirSync(dirname(path), { recursive: true });
  writeJson(path, value);
};

const recordJob = async (recorder: Recorder, { model, source, planned: { section, hash, fields } }: Job): Promise<Step> => {
  const { settings, prompt, profile, date, runId, golden, capture } = recorder;
  const call = lessonCall(settings, { prompt: prompt.body, profile, date, section }, model);
  const request = { id: `${runId}-${model}-${source}-${section.id}`, sectionId: section.id, hash, call, context: { fields, previous: null } };
  capture.message = undefined;
  const result = await recorder.send({ learner: 'golden', budget: 'sync', requests: [request] });
  if (!result.ok && !('error' in result)) return { remaining: result.remaining };
  const { message } = capture;
  if (message === undefined) {
    if (!result.ok) return { error: result.error };
    const outcome = result.outcomes[0]?.outcome;
    recorder.log(`no recording for ${model} ${source} ${section.id}: ${outcome?.kind}${outcome?.kind === 'api' ? ` ${outcome.type}` : ''}`);
    return 'missing';
  }
  const recording = { model, promptVersion: prompt.version, source, sectionId: section.id, message };
  writeGolden(golden, goldenFile(model, source, section.id, 'recording'), recording);
  writeGolden(golden, goldenFile(model, source, section.id, 'expected'), replay(recording, { promptVersion: prompt.version, fields }));
  return result.ok ? 'recorded' : { error: result.error };
};

const readTaskClasses = (task: string): readonly InteractiveTaskClass[] => {
  if (task === 'all') return INTERACTIVE_TASK_CLASSES;
  const found = INTERACTIVE_TASK_CLASSES.find((name) => name === task);
  if (found === undefined) throw new Error(`--task must be one of ${INTERACTIVE_TASK_CLASSES.join(', ')} or all`);
  return [found];
};

const readText = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

type TaskPlan = { real: MessagesApi; dir: string; limit: number; settings: PipelineSettings; models: readonly string[]; golden: string };

const recordTasks = async (
  deps: Deps,
  classes: readonly InteractiveTaskClass[],
  { real, dir, limit, settings, models, golden }: TaskPlan,
): Promise<number> => {
  const prices = readPrices();
  const { taskClasses } = configValues(readText('../../docs/parameters.md'));
  const paidDeps = {
    messages: real,
    guard: fileGuard(join(dir, 'ledger.json'), limit, settings.callTimeoutMs),
    pricesOf: (model: string) => pricesOf(prices, model),
    batchFactor: prices.batchFactor,
    runId: (deps.now ?? (() => new Date()))().toISOString().replace(/[-:.]/g, ''),
  };
  let recorded = 0;
  let missing = 0;
  for (const taskClass of classes) {
    const { version, body } = loadPrompt(readText(`../../packages/pipeline/prompts/${taskClass}.md`));
    const { effort, maxTokens } = taskClasses[taskClass];
    for (const { id: caseId, input } of JSON.parse(readText(`../../seed/cases/${taskClass}.json`)) as { id: string; input: unknown }[]) {
      const { request } = requestOf(taskClass, body, input);
      for (const model of models) {
        const paid = await paidCall(paidDeps, `${taskClass}-${caseId}-${model}`, { ...request, model, effort, maxTokens });
        if (paid.kind === 'refused') {
          deps.log(`reservation refused, remaining budget: ${paid.remaining.toFixed(4)} USD`);
          return 2;
        }
        if (paid.kind === 'failed') {
          deps.log(`no recording for ${model} ${taskClass} ${caseId}: api ${paid.outcome.type}`);
          missing += 1;
          continue;
        }
        const recording: TaskRecording = { model, promptVersion: version, taskClass, caseId, message: paid.message };
        writeGolden(golden, taskGoldenFile(model, taskClass, caseId, 'recording'), recording);
        writeGolden(golden, taskGoldenFile(model, taskClass, caseId, 'expected'), replayTask(recording, { promptVersion: version }));
        recorded += 1;
      }
    }
  }
  deps.log(`recorded ${recorded}, missing ${missing}`);
  return 0;
};

async function record(values: Values, deps: Deps): Promise<number> {
  const { key, dir, ceiling, source, model, out, task } = values;
  if (key === undefined || dir === undefined || ceiling === undefined) throw new Error(USAGE);
  if (task !== undefined && source !== undefined) throw new Error('--task and --source cannot be used together');
  const limit = readCeiling(ceiling);
  const classes = task === undefined ? undefined : readTaskClasses(task);
  const sources = readSources(source);
  const settings = readPipelineSettings();
  const models = readModels(model, settings.allowlist);
  const apiKey = readKey(key);
  const real = messagesOf(deps, apiKey);
  mkdirSync(dir, { recursive: true });
  const golden = out ?? deps.golden ?? fileURLToPath(GOLDEN_DIR);
  if (classes !== undefined) {
    return withCostCheck(values, deps, dir, limit, () => recordTasks(deps, classes, { real, dir, limit, settings, models, golden }));
  }
  return withCostCheck(values, deps, dir, limit, async () => {
    const { settings: profileSettings, learner } = readJson<Profile>(fileURLToPath(new URL('../../seed/profile.json', import.meta.url)));
    const prices = readPrices();
    const now = (deps.now ?? (() => new Date()))();
    const capture: Capture = {};
    const recorder: Recorder = {
      send: singleCalls({
        messages: capturing(real, capture),
        guard: fileGuard(join(dir, 'ledger.json'), limit, settings.callTimeoutMs),
        ...standardCosts(prices),
      }),
      capture,
      settings,
      prompt: readPrompt(),
      profile: toProfile(learner),
      date: dayKey(now.getTime(), profileSettings.timezone),
      runId: now.toISOString().replace(/[-:.]/g, ''),
      golden,
      log: deps.log,
    };
    let recorded = 0;
    let missing = 0;
    for (const job of await plannedJobs(sources, models, settings.firstImportSize)) {
      const step = await recordJob(recorder, job);
      if (typeof step === 'object' && 'error' in step) {
        deps.log(`stopped on an error: ${messageOf(step.error)}`);
        return 1;
      }
      if (typeof step === 'object') {
        deps.log(`reservation refused, remaining budget: ${step.remaining.toFixed(4)} USD`);
        return 2;
      }
      if (step === 'recorded') recorded += 1;
      else missing += 1;
    }
    deps.log(`recorded ${recorded}, missing ${missing}`);
    return 0;
  });
}

const readClasses = (task: string | undefined): readonly CallTaskClass[] => {
  if (task === undefined) return INTERACTIVE_TASK_CLASSES;
  const found = CALL_TASK_CLASSES.find((name) => name === task);
  if (found === undefined) throw new Error(`--task must be one of ${CALL_TASK_CLASSES.join(', ')}`);
  return [found];
};

const summaryOf = (taskClass: CallTaskClass, choice: Choice | 'incomplete' | null): string => {
  if (choice === 'incomplete') return `${taskClass}: incomplete, run again with --task ${taskClass}`;
  if (choice === null) return `${taskClass}: no configuration passes`;
  const { model, effort, maxTokens, meanCost, meanInputTokens, largestOutput } = choice;
  return `${taskClass}: ${model} ${effort} max_tokens ${maxTokens} mean cost ${meanCost.toFixed(6)} USD mean input ${Math.round(meanInputTokens)} largest output ${largestOutput}`;
};

async function measure(values: Values, deps: Deps): Promise<number> {
  const { key, dir, ceiling, task } = values;
  if (key === undefined || dir === undefined || ceiling === undefined) throw new Error(USAGE);
  const limit = readCeiling(ceiling);
  const classes = readClasses(task);
  const settings = readPipelineSettings();
  const apiKey = readKey(key);
  const messages = messagesOf(deps, apiKey);
  mkdirSync(dir, { recursive: true });
  return withCostCheck(values, deps, dir, limit, async () => {
    const { learner } = readJson<Profile>(fileURLToPath(new URL('../../seed/profile.json', import.meta.url)));
    const prices = readPrices();
    const measureDeps = {
      messages,
      guard: fileGuard(join(dir, 'ledger.json'), limit, settings.callTimeoutMs),
      pricesOf: (model: string) => pricesOf(prices, model),
      batchFactor: prices.batchFactor,
      runId: (deps.now ?? (() => new Date()))().toISOString().replace(/[-:.]/g, ''),
    };
    mkdirSync(join(dir, 'results'), { recursive: true });
    for (const taskClass of classes) {
      const rubric = readText(`./rubrics/${taskClass}.md`);
      const { rows, remaining } = await measureClass(measureDeps, {
        taskClass,
        prompt: loadPrompt(readText(`../../packages/pipeline/prompts/${taskClass}.md`)).body,
        cases: JSON.parse(readText(`../../seed/cases/${taskClass}.json`)) as { id: string; input: unknown }[],
        rubric,
        nativeLanguage: learner.nativeLanguage,
      });
      const choice = remaining === null ? choose(rows, criteriaOf(rubric), taskClass) : 'incomplete';
      writeJson(join(dir, 'results', `${taskClass}.json`), { rows, choice });
      if (remaining !== null) {
        deps.log(`reservation refused, remaining budget: ${remaining.toFixed(4)} USD`);
        return 2;
      }
      deps.log(summaryOf(taskClass, choice));
    }
    return 0;
  });
}

export const flowVerdict = ({ status, stdout, stderr, error }: Pick<SpawnSyncReturns<string>, 'status' | 'stdout' | 'stderr' | 'error'>): string =>
  error === undefined ? (status === 0 ? stdout : (stderr ?? '')).trim() : error.message;

export const flowCost =
  (root: string): Deps['cost'] =>
  (estimate, ledger) => {
    const flow = fileURLToPath(new URL('../flow/flow.mjs', import.meta.url));
    return flowVerdict(
      spawnSync(process.execPath, [flow, 'cost', String(estimate), '--ledger', resolve(ledger), '--root', root], { encoding: 'utf8' }),
    );
  };

export async function main(argv: string[], deps: Deps): Promise<number> {
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        doc: { type: 'string' },
        dir: { type: 'string' },
        profile: { type: 'string' },
        ceiling: { type: 'string' },
        key: { type: 'string' },
        source: { type: 'string' },
        model: { type: 'string' },
        wait: { type: 'boolean' },
        'batch-id': { type: 'string' },
        out: { type: 'string' },
        trigger: { type: 'string' },
        task: { type: 'string' },
        'owner-approved': { type: 'boolean' },
      },
    });
    if (positionals.length === 1 && positionals[0] === 'run') return await run(values, deps);
    if (positionals.length === 1 && positionals[0] === 'batches') return await listBatches(values, deps);
    if (positionals.length === 1 && positionals[0] === 'release') return await release(values, deps);
    if (positionals.length === 1 && positionals[0] === 'record') return await record(values, deps);
    if (positionals.length === 1 && positionals[0] === 'measure') return await measure(values, deps);
    throw new Error(USAGE);
  } catch (error) {
    deps.log(messageOf(error));
    return 1;
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2), { log: console.log, cost: flowCost(fileURLToPath(new URL('../../', import.meta.url))) });
}
