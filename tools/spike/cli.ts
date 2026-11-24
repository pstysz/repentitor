import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { APIError } from '@anthropic-ai/sdk';
import type { Lesson } from '@repentitor/core/lesson/schema';
import { type BatchesApi, type BatchReport, batchEntryId } from '@repentitor/pipeline/batch';
import { buildParams, countPromptTokens, createSdk, type MessagesApi, readKey } from '@repentitor/pipeline/client';
import { maxCost } from '@repentitor/pipeline/cost';
import { readLedger, spent } from '@repentitor/pipeline/ledger';
import { type Prices, readPrices } from '@repentitor/pipeline/prices';
import { collectPlanned, listBatches, submitPlanned } from './batch-run.ts';
import { checkSections, type Inputs, loadEdits, loadInputs } from './load.ts';
import { type PlannedCall, planBatch, planEdits, planFull, planJudge, planPrevious, planSweep, type Run, sample } from './plan.ts';
import { buildReport, renderReport } from './report.ts';
import { priceOf, runCalls } from './run.ts';
import { type CallRecord, ledgerPath, readErrors, readRecords } from './store.ts';

export type Deps = { api?: MessagesApi; batches?: BatchesApi; log: (line: string) => void; now?: () => Date };

type Context = {
  dir: string;
  ceiling: number;
  timeZone: string | undefined;
  batchId: string | undefined;
  date: string;
  log: (line: string) => void;
  api: () => MessagesApi;
  batches: () => BatchesApi;
};

const USAGE =
  'usage: node tools/spike/cli.ts <check|probe|project|full|sweep|previous|edits|judge|batch-submit|batch-collect|batch-list|report> --dir <path> [--key-file <path>] [--time-zone <IANA zone>] [--ceiling <USD>] [--batch-id <id>]';

const MAX_CEILING = 22;
const POLL_MS = 60_000;
const RUNS: readonly Run[] = ['full', 'batch', 'sweep', 'previous', 'edits', 'judge'];
const PAID = ['probe', 'project', 'full', 'sweep', 'previous', 'edits', 'judge', 'batch-submit', 'batch-collect', 'batch-list'];

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

const usd = (value: number): string => `${value.toFixed(4)} USD`;

const maxOutput = (call: PlannedCall): number => buildParams(call.call).max_tokens;

const execute = async (context: Context, plan: (inputs: Inputs) => PlannedCall[]): Promise<number> => {
  const inputs = loadInputs(context.dir);
  const { done, skipped, stopped } = await runCalls({
    dir: context.dir,
    calls: plan(inputs),
    api: context.api(),
    prices: readPrices(),
    ceiling: context.ceiling,
    promptVersion: inputs.prompt.version,
    log: context.log,
  });
  context.log(`done ${done}, skipped ${skipped}, stopped ${stopped.length}`);
  return stopped.length > 0 ? 2 : 0;
};

const standIns = (inputs: Inputs, date: string): Map<string, Lesson> =>
  new Map(
    planSweep(inputs, date).flatMap((call) => {
      const legacy = inputs.legacy.get(call.sectionId);
      return legacy === undefined ? [] : [[call.id, legacy] as const];
    }),
  );

const sweepLessons = (records: CallRecord[]): Map<string, Lesson> =>
  new Map(
    records.flatMap((record) => (record.run === 'sweep' && record.outcome.kind === 'lesson' ? [[record.id, record.outcome.lesson] as const] : [])),
  );

const planAll = (inputs: Inputs, date: string, lessons: Map<string, Lesson>): PlannedCall[] => [
  ...planFull(inputs, date),
  ...planBatch(inputs, date),
  ...planSweep(inputs, date),
  ...planPrevious(inputs, date),
  ...planJudge(inputs, lessons),
];

const countAll = async (api: MessagesApi, calls: PlannedCall[]): Promise<{ call: PlannedCall; prompt: number }[]> => {
  const counted: { call: PlannedCall; prompt: number }[] = [];
  for (const call of calls) counted.push({ call, prompt: await countPromptTokens(api, call.call) });
  return counted;
};

const printProjection = (input: {
  log: (line: string) => void;
  prices: Prices;
  counted: { call: PlannedCall; prompt: number }[];
  stored: Map<string, number>;
  output: (call: PlannedCall) => number;
  estimateLabel: string;
  ledgerSpent: number;
}): void => {
  const { log, prices, counted } = input;
  const price = (item: { call: PlannedCall; prompt: number }, output: number): number =>
    input.stored.get(item.call.id) ??
    maxCost(priceOf(item.call.model, prices), item.prompt, output, item.call.run === 'batch' ? prices.batchFactor : 1);
  const bound = (item: { call: PlannedCall; prompt: number }): number => price(item, maxOutput(item.call));
  const estimate = (item: { call: PlannedCall; prompt: number }): number => price(item, input.output(item.call));
  for (const run of RUNS) {
    const items = counted.filter((item) => item.call.run === run);
    log(`${run.padEnd(9)}bound: ${usd(sum(items.map(bound)))}, ${input.estimateLabel}: ${usd(sum(items.map(estimate)))}`);
  }
  log(`${'total'.padEnd(9)}bound: ${usd(sum(counted.map(bound)))}, ${input.estimateLabel}: ${usd(sum(counted.map(estimate)))}`);
  log(`spent(ledger): ${usd(input.ledgerSpent)}`);
};

const probe = async (context: Context): Promise<number> => {
  const { dir, log, date } = context;
  const inputs = loadInputs(dir);
  const shortest = sample(inputs.sections)
    .filter((section) => section.kind === 'lesson')
    .sort((a, b) => a.chars - b.chars)[0];
  if (shortest === undefined) throw new Error('the sample holds no lesson section');
  const calls = planSweep(inputs, date).filter((call) => call.sectionId === shortest.id && call.effort === 'low');
  let stopped: string[];
  try {
    ({ stopped } = await runCalls({
      dir,
      calls,
      api: context.api(),
      prices: readPrices(),
      ceiling: context.ceiling,
      promptVersion: inputs.prompt.version,
      log,
    }));
  } catch (error) {
    const cause = (error as Error).cause;
    if (cause instanceof APIError && cause.status === 400) {
      log(`the API rejected the request, probably the schema: ${cause.message}`);
      return 1;
    }
    throw error;
  }
  const records = readRecords(dir);
  const probed = calls.flatMap((call) => records.filter((record) => record.id === call.id));
  for (const record of probed) log(`${record.id}: ${record.outcome.kind}, schema accepted`);
  if (stopped.length > 0) return 2;
  const outputs = new Map(probed.flatMap((record) => (record.usage === null ? [] : [[record.model, record.usage.output] as const])));
  const prices = readPrices();
  const counted = await countAll(context.api(), planAll(inputs, date, standIns(inputs, date)));
  printProjection({
    log,
    prices,
    counted,
    stored: new Map(),
    output: (call) => outputs.get(call.model) ?? maxOutput(call),
    estimateLabel: 'estimate (floor: low effort, shortest lesson)',
    ledgerSpent: spent(readLedger(ledgerPath(dir))),
  });
  log('Run project after full for a projection from measured outputs.');
  return 0;
};

const project = async (context: Context): Promise<number> => {
  const { dir, log, date } = context;
  const inputs = loadInputs(dir);
  const records = readRecords(dir);
  const prices = readPrices();
  const lessons = new Map([...standIns(inputs, date), ...sweepLessons(records)]);
  const counted = await countAll(context.api(), planAll(inputs, date, lessons));
  const costs = new Map(records.map((record) => [record.id, record.cost]));
  const stored = new Map(
    counted.flatMap(({ call }) => {
      const found = costs.get(call.run === 'batch' ? batchEntryId(call.id) : call.id);
      return found === undefined ? [] : [[call.id, found] as const];
    }),
  );
  const outputs = records.flatMap((record) => (record.usage === null ? [] : [{ model: record.model, output: record.usage.output }]));
  const output = (call: PlannedCall): number => {
    const same = outputs.filter((item) => item.model === call.model).map((item) => item.output);
    return same.length === 0 ? maxOutput(call) : sum(same) / same.length;
  };
  printProjection({ log, prices, counted, stored, output, estimateLabel: 'estimate', ledgerSpent: spent(readLedger(ledgerPath(dir))) });
  return 0;
};

const check = (context: Context): number => {
  const inputs = loadInputs(context.dir);
  const result = checkSections(inputs);
  const ok = result.ok && inputs.legacyFailures.length === 0;
  context.log(ok ? 'ok' : 'not ok');
  context.log(`sections: ${inputs.sections.length}`);
  context.log(`skipped: ${inputs.skipped.join(', ') || '-'}`);
  context.log(`missing: ${result.missing.join(', ') || '-'}`);
  context.log(`extra: ${result.extra.join(', ') || '-'}`);
  context.log(`duplicates: ${result.duplicates.join(', ') || '-'}`);
  context.log(`legacy failures: ${inputs.legacyFailures.join(', ') || '-'}`);
  return ok ? 0 : 1;
};

const submit = async (context: Context): Promise<number> => {
  const result = await submitPlanned({
    dir: context.dir,
    calls: planBatch(loadInputs(context.dir), context.date),
    messages: context.api(),
    batches: context.batches(),
    prices: readPrices(),
    ceiling: context.ceiling,
    log: context.log,
  });
  return result.ok ? 0 : 2;
};

const collect = async (context: Context): Promise<number> => {
  const inputs = loadInputs(context.dir);
  const report = await collectPlanned({
    dir: context.dir,
    calls: planBatch(inputs, context.date),
    batches: context.batches(),
    prices: readPrices(),
    ...(context.batchId === undefined ? {} : { batchId: context.batchId }),
    promptVersion: inputs.prompt.version,
    wait: () => new Promise((resolve) => setTimeout(resolve, POLL_MS)),
    log: context.log,
  });
  context.log(`cost: ${usd(report.cost)}, expired: ${report.expired.length}`);
  return 0;
};

const list = async (context: Context): Promise<number> => {
  for (const batch of await listBatches(context.batches())) context.log(`${batch.id} ${batch.createdAt} ${batch.status}`);
  return 0;
};

const report = (context: Context): number => {
  const { dir, timeZone } = context;
  if (timeZone === undefined) throw new Error('--time-zone is required');
  const inputs = loadInputs(dir);
  const batchPath = join(dir, 'batch-report.json');
  const records = readRecords(dir);
  const built = buildReport({
    records,
    batch: existsSync(batchPath) ? (JSON.parse(readFileSync(batchPath, 'utf8')) as BatchReport) : null,
    inputs,
    prices: readPrices(),
    timeZone,
    ledger: readLedger(ledgerPath(dir)),
    errors: readErrors(dir),
    previousPlanned: planPrevious(inputs, context.date).length,
    edits: records.some((record) => record.run === 'edits') ? loadEdits(dir, inputs) : null,
  });
  writeFileSync(join(dir, 'report.md'), renderReport(built));
  writeFileSync(join(dir, 'report.json'), `${JSON.stringify(built, null, 2)}\n`);
  context.log(`wrote ${join(dir, 'report.md')} and ${join(dir, 'report.json')}`);
  return 0;
};

const commands: Record<string, (context: Context) => number | Promise<number>> = {
  check,
  probe,
  project,
  full: (context) => execute(context, (inputs) => planFull(inputs, context.date)),
  sweep: (context) => execute(context, (inputs) => planSweep(inputs, context.date)),
  previous: (context) => execute(context, (inputs) => planPrevious(inputs, context.date)),
  edits: (context) => execute(context, (inputs) => planEdits(inputs, loadEdits(context.dir, inputs), context.date)),
  judge: (context) => execute(context, (inputs) => planJudge(inputs, sweepLessons(readRecords(context.dir)))),
  'batch-submit': submit,
  'batch-collect': collect,
  'batch-list': list,
  report,
};

export async function main(argv: string[], deps: Deps): Promise<number> {
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        dir: { type: 'string' },
        'key-file': { type: 'string' },
        'time-zone': { type: 'string' },
        ceiling: { type: 'string' },
        'batch-id': { type: 'string' },
      },
    });
    const [command, ...extra] = positionals;
    const run = command !== undefined && Object.hasOwn(commands, command) ? commands[command] : undefined;
    if (command === undefined || run === undefined || extra.length > 0 || values.dir === undefined) throw new Error(USAGE);
    const ceiling = values.ceiling === undefined ? MAX_CEILING : Number(values.ceiling);
    if (!Number.isFinite(ceiling) || ceiling <= 0) throw new Error('--ceiling must be a positive number');
    if (ceiling > MAX_CEILING) throw new Error('the ceiling is at most 22 USD per docs/specs/pipeline-spike.md');
    const keyFile = values['key-file'];
    if (PAID.includes(command) && keyFile === undefined) throw new Error(`${command} needs --key-file`);
    let sdk: ReturnType<typeof createSdk> | undefined;
    const client = (): ReturnType<typeof createSdk> => {
      if (keyFile === undefined) throw new Error('--key-file is required');
      sdk ??= createSdk(readKey(keyFile));
      return sdk;
    };
    return await run({
      dir: values.dir,
      ceiling,
      timeZone: values['time-zone'],
      batchId: values['batch-id'],
      date: (deps.now ?? (() => new Date()))().toISOString().slice(0, 10),
      log: deps.log,
      api: () => deps.api ?? client().messages,
      batches: () => deps.batches ?? client().messages.batches,
    });
  } catch (error) {
    deps.log(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2), { log: console.log });
}
