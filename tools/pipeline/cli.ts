import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import type { GoogleDoc } from '@repentitor/core/lesson/flatten';
import { dayKey } from '@repentitor/core/stats/flush';
import { createSdk, type MessagesApi, readKey } from '@repentitor/pipeline/client';
import { cost, maxCost } from '@repentitor/pipeline/cost';
import { GOLDEN_DIR, GOLDEN_SOURCES, type GoldenSource, goldenFile, goldenSections, type Recording, replay } from '@repentitor/pipeline/golden';
import type { CostGuard } from '@repentitor/pipeline/guard';
import { MODEL_IDS, type PipelineSettings, readPipelineSettings } from '@repentitor/pipeline/models';
import { type ModelPrices, type Prices, readPrices } from '@repentitor/pipeline/prices';
import { lessonCall, loadPrompt, toProfile } from '@repentitor/pipeline/request';
import { type PlannedSection, runSource, type SendPort, type SourceState, type StoredLesson } from '@repentitor/pipeline/run';
import { singleCalls } from '@repentitor/pipeline/single';
import { fileGuard } from './guard.ts';
import { withLock } from './lock.ts';

export type Deps = {
  log: (line: string) => void;
  now?: () => Date;
  sendPath?: (guard: CostGuard) => SendPort;
  messages?: (apiKey: string) => MessagesApi;
  golden?: string;
};

type Profile = {
  settings: { timezone: string };
  learner: { displayName: string; nativeLanguage: string; level: string; interests: string[] };
};

type Values = { doc?: string; dir?: string; profile?: string; ceiling?: string; key?: string; source?: string; model?: string };

const USAGE = [
  'usage: node tools/pipeline/cli.ts run --doc <documents.get JSON> --dir <state dir> --profile <profile JSON> --ceiling <USD>',
  '       node tools/pipeline/cli.ts record --key <key file> --dir <ledger dir> --ceiling <USD> [--source doc-flatten|doc-private] [--model <model id>]',
].join('\n');

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;

const writeJson = (path: string, value: unknown): void => {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
};

const noRequestPath: SendPort = async ({ requests }) => {
  throw new Error(`no request path is available. Sections to send: ${requests.map(({ sectionId }) => sectionId).join(', ')}`);
};

const readPrompt = () => loadPrompt(readFileSync(new URL('../../packages/pipeline/prompts/lesson.md', import.meta.url), 'utf8'));

const readCeiling = (ceiling: string): number => {
  const limit = Number(ceiling);
  if (!Number.isFinite(limit) || limit <= 0) throw new Error('--ceiling must be a positive number');
  return limit;
};

async function run({ doc, dir, profile, ceiling }: Values, deps: Deps): Promise<number> {
  if (doc === undefined || dir === undefined || profile === undefined || ceiling === undefined) throw new Error(USAGE);
  const limit = readCeiling(ceiling);
  mkdirSync(dir, { recursive: true });
  return withLock(dir, async () => {
    const { settings, learner } = readJson<Profile>(profile);
    const now = (deps.now ?? (() => new Date()))();
    const sourcePath = join(dir, 'source.json');
    const lessonsDir = join(dir, 'lessons');
    const lessonPath = (sectionId: string): string => join(lessonsDir, `${sectionId}.json`);
    const pipelineSettings = readPipelineSettings();
    const result = await runSource({
      doc: readJson<GoogleDoc>(doc),
      state: existsSync(sourcePath) ? readJson<SourceState>(sourcePath) : { sections: {} },
      settings: pipelineSettings,
      prompt: readPrompt(),
      profile: toProfile(learner),
      date: dayKey(now.getTime(), settings.timezone),
      runId: now.toISOString().replace(/[-:.]/g, ''),
      learner: basename(dir),
      previous: (sectionId) => (existsSync(lessonPath(sectionId)) ? readJson<StoredLesson>(lessonPath(sectionId)) : undefined),
      send: deps.sendPath?.(fileGuard(join(dir, 'ledger.json'), limit, pipelineSettings.callTimeoutMs)) ?? noRequestPath,
    });
    if (result.ok || result.report.sent.length > 0) {
      mkdirSync(lessonsDir, { recursive: true });
      for (const { sectionId, stored } of result.lessons) writeJson(lessonPath(sectionId), stored);
      writeJson(sourcePath, result.state);
      writeJson(join(dir, 'report.json'), result.report);
    }
    const { sent, written, unchanged, held, failures } = result.report;
    deps.log(`sent ${sent.length}, written ${written.length}, unchanged ${unchanged.length}, held ${held.length}, failures ${failures.length}`);
    if (result.ok) return 0;
    if ('error' in result) {
      deps.log(`stopped on an error: ${messageOf(result.error)}`);
      return 1;
    }
    deps.log(`reservation refused, remaining budget: ${result.remaining.toFixed(4)} USD`);
    return 2;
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

async function record({ key, dir, ceiling, source, model }: Values, deps: Deps): Promise<number> {
  if (key === undefined || dir === undefined || ceiling === undefined) throw new Error(USAGE);
  const limit = readCeiling(ceiling);
  const sources = readSources(source);
  const settings = readPipelineSettings();
  const models = readModels(model, settings.allowlist);
  const apiKey = readKey(key);
  const real = (deps.messages ?? ((secret) => createSdk(secret).messages))(apiKey);
  mkdirSync(dir, { recursive: true });
  return withLock(dir, async () => {
    const { settings: profileSettings, learner } = readJson<Profile>(fileURLToPath(new URL('../../seed/profile.json', import.meta.url)));
    const prices = readPrices();
    const now = (deps.now ?? (() => new Date()))();
    const capture: Capture = {};
    const recorder: Recorder = {
      send: singleCalls({
        messages: capturing(real, capture),
        guard: fileGuard(join(dir, 'ledger.json'), limit, settings.callTimeoutMs),
        maxCost: (model, promptTokens, maxTokens) => maxCost(pricesOf(prices, model), promptTokens, maxTokens),
        cost: (model, { input, output, cacheWrite, cacheRead }) =>
          cost(pricesOf(prices, model), { inputTokens: input, outputTokens: output, cacheWriteTokens: cacheWrite, cacheReadTokens: cacheRead }),
      }),
      capture,
      settings,
      prompt: readPrompt(),
      profile: toProfile(learner),
      date: dayKey(now.getTime(), profileSettings.timezone),
      runId: now.toISOString().replace(/[-:.]/g, ''),
      golden: deps.golden ?? fileURLToPath(GOLDEN_DIR),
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
      },
    });
    if (positionals.length === 1 && positionals[0] === 'run') return await run(values, deps);
    if (positionals.length === 1 && positionals[0] === 'record') return await record(values, deps);
    throw new Error(USAGE);
  } catch (error) {
    deps.log(messageOf(error));
    return 1;
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2), { log: console.log });
}
