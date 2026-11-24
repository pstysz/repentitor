import { readFileSync } from 'node:fs';
import { keepEntryIds } from '@repentitor/core/lesson/ids';
import type { BatchReport } from '@repentitor/pipeline/batch';
import type { TokenUsage } from '@repentitor/pipeline/client';
import { type Ledger, spent } from '@repentitor/pipeline/ledger';
import type { Prices } from '@repentitor/pipeline/prices';
import { codeFields } from '@repentitor/pipeline/request';
import { estimateInactive, readSavingInputs } from './inactive.ts';
import { CRITERIA, type CriterionId } from './judge.ts';
import type { Inputs, loadEdits } from './load.ts';
import { MODELS, type Run } from './plan.ts';
import { type Counts, compareWithLegacy, keptIds, retention } from './quality.ts';
import { costOf } from './run.ts';
import { changedSectionCost, cold, firstImportCost } from './shapes.ts';
import type { CallRecord, ErrorRecord } from './store.ts';

type Kept = ReturnType<typeof keptIds>;
type Retention = { raw: ReturnType<typeof retention>; kept: ReturnType<typeof retention> };
type Estimate = { input: number; output: number; cost: number };

type Row = {
  id: string;
  run: Run;
  sectionId: string;
  kind: 'lesson' | 'homework';
  model: string;
  effort: string;
  tokens: TokenUsage | null;
  cost: number;
  failure: string | null;
  cause: string | null;
  quality: { candidate: Counts; legacy: Counts } | null;
  kept: Kept | null;
  retention: Retention | null;
  scores: Partial<Record<CriterionId, number>> | null;
};

type Group = {
  run: Run;
  kind: 'lesson' | 'homework';
  model: string;
  effort: string;
  calls: number;
  meanInput: number;
  meanOutput: number;
  meanThinking: number | null;
  meanCost: number;
  coldCache: boolean;
  cleaned: number;
  estimate: Estimate | null;
  judge: { scored: number; means: Partial<Record<CriterionId, number>> } | null;
};

type Inactive = ReturnType<typeof estimateInactive>;

type Report = {
  promptVersions: number[];
  spend: number;
  rows: Row[];
  aggregates: Group[];
  largestOutput: { id: string; output: number; thinking: number | null } | null;
  codeFields: Record<string, number>;
  failures: Record<string, number>;
  passes: { run: Run; raw: number; cleaned: number; failed: number }[];
  apiErrors: Pick<ErrorRecord, 'id' | 'attempt' | 'status' | 'type' | 'reserved'>[];
  cache: { fullRecords: number; fullCacheRead: number; cacheReadZero: boolean; fullCost: number; fullUncachedCost: number };
  shapes: {
    firstImport: number | null;
    firstImportSections: number;
    firstImportLimit: number;
    changedSectionMean: number | null;
    previousRecords: number;
    previousPlanned: number;
  };
  batch: Pick<BatchReport, 'cost' | 'runTimeMs' | 'expired' | 'cacheWriteTokens' | 'cacheReadTokens'> | null;
  inactive: Inactive | null;
  judgeBias: string;
};

const ADR_TOKENS = { input: 5000, output: 4000 };

const ADR_COSTS: Record<string, number> = { [MODELS.haiku]: 0.003, [MODELS.sonnet]: 0.05, [MODELS.opus]: 0.1 };

const firstImportPattern = /^\|\s*First import size\s*\|\s*the (\d+) most recent sections\s*\|/m;

const COLD_CACHE_RUNS: readonly Run[] = ['sweep', 'previous'];

const JUDGE_BIAS = 'Opus judges Opus outputs, so its scores of the Opus sweep outputs may be biased.';

export const parseFirstImportSections = (markdown: string): number => {
  const found = firstImportPattern.exec(markdown);
  if (found === null) throw new Error('cannot read the "First import size" row of docs/parameters.md');
  return Number(found[1]);
};

export const readFirstImportSections = (): number =>
  parseFirstImportSections(readFileSync(new URL('../../docs/parameters.md', import.meta.url), 'utf8'));

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

const mean = (values: readonly number[]): number => sum(values) / values.length;

const meanOrNull = (values: readonly number[]): number | null => (values.length === 0 ? null : mean(values));

const promptTokens = (usage: TokenUsage): number => usage.input + usage.cacheWrite + usage.cacheRead;

const failureOf = (record: CallRecord): string | null =>
  record.outcome.kind === 'lesson' || record.outcome.kind === 'scores' ? null : record.outcome.kind;

const isCleaned = ({ outcome }: CallRecord): boolean => outcome.kind === 'lesson' && outcome.cleaned === true;

const passesOf = (records: readonly CallRecord[]): Report['passes'] => {
  const runs = [...new Set(records.map((record) => record.run))].filter((run) => run !== 'judge');
  return runs.map((run) => {
    const members = records.filter((record) => record.run === run);
    const failed = members.filter((record) => failureOf(record) !== null).length;
    const cleaned = members.filter(isCleaned).length;
    return { run, raw: members.length - failed - cleaned, cleaned, failed };
  });
};

const causeOf = ({ outcome }: CallRecord): string | null => {
  switch (outcome.kind) {
    case 'refusal':
      return `category ${outcome.category ?? '-'}`;
    case 'truncated':
      return `output ${outcome.outputTokens}, thinking ${outcome.thinkingTokens ?? '-'}`;
    case 'stopped':
      return `stop reason ${outcome.stopReason ?? '-'}`;
    case 'schema':
      return `paths ${outcome.paths.join(', ')}${outcome.rawPaths === undefined ? '' : `. raw paths ${outcome.rawPaths.join(', ')}`}`;
    case 'api':
      return `type ${outcome.type}`;
    default:
      return null;
  }
};

const uncached = (usage: TokenUsage): TokenUsage => ({
  ...usage,
  input: usage.input + usage.cacheWrite + usage.cacheRead,
  cacheWrite: 0,
  cacheRead: 0,
});

const usagesOf = (records: readonly CallRecord[]): TokenUsage[] => records.flatMap(({ usage }) => (usage === null ? [] : [usage]));

const count = (keys: readonly string[]): Record<string, number> => {
  const counts: Record<string, number> = {};
  for (const key of keys) counts[key] = (counts[key] ?? 0) + 1;
  return counts;
};

const scoresOf = (records: readonly CallRecord[]): Map<string, Partial<Record<CriterionId, number>>> => {
  const scores = new Map<string, Partial<Record<CriterionId, number>>>();
  for (const { judged, outcome } of records) {
    if (judged === undefined || outcome.kind !== 'scores') continue;
    const given: Partial<Record<CriterionId, number>> = {};
    for (const id of CRITERIA) {
      const score = outcome.scores[id];
      if (score !== undefined) given[id] = score.score;
    }
    scores.set(judged, given);
  }
  return scores;
};

type EditsInput = Pick<ReturnType<typeof loadEdits>, 'previous'>;

const retentionOf = (record: CallRecord, edits: EditsInput | null): Retention | null => {
  if (record.run !== 'edits' || record.outcome.kind !== 'lesson') return null;
  const source = /-(legacy|pipeline)-\d+$/.exec(record.id)?.[1];
  const previous = source === 'legacy' || source === 'pipeline' ? edits?.previous.get(source)?.get(record.sectionId) : undefined;
  if (previous === undefined) return null;
  const { lesson } = record.outcome;
  return { raw: retention(previous, lesson), kept: retention(previous, keepEntryIds(previous, lesson)) };
};

const rowOf = (record: CallRecord, input: Inputs, scores: ReturnType<typeof scoresOf>, edits: EditsInput | null): Row => {
  const section = input.allSections.find(({ id }) => id === record.sectionId);
  if (section === undefined) throw new Error(`the record "${record.id}" names the section "${record.sectionId}", which the split does not hold`);
  const legacy = input.legacy.get(record.sectionId);
  const lesson = record.outcome.kind === 'lesson' && legacy !== undefined ? { candidate: record.outcome.lesson, legacy } : null;
  return {
    id: record.id,
    run: record.run,
    sectionId: record.sectionId,
    kind: record.kind,
    model: record.model,
    effort: record.effort,
    tokens: record.usage,
    cost: record.cost,
    failure: failureOf(record),
    cause: causeOf(record),
    quality: lesson === null ? null : compareWithLegacy(section.text, lesson.candidate, lesson.legacy),
    kept: lesson !== null && record.run === 'previous' ? keptIds(lesson.legacy, lesson.candidate) : null,
    retention: retentionOf(record, edits),
    scores: record.run === 'sweep' ? (scores.get(record.id) ?? null) : null,
  };
};

const judgeMeans = (given: readonly Partial<Record<CriterionId, number>>[]): NonNullable<Group['judge']> => {
  const means: Partial<Record<CriterionId, number>> = {};
  for (const id of CRITERIA) {
    const found = meanOrNull(given.flatMap((scores) => scores[id] ?? []));
    if (found !== null) means[id] = found;
  }
  return { scored: given.length, means };
};

const aggregate = (records: readonly CallRecord[], scores: ReturnType<typeof scoresOf>, prices: Prices): Group[] => {
  const groups = new Map<string, CallRecord[]>();
  for (const record of records) {
    if (record.usage === null) continue;
    const key = [record.run, record.kind, record.model, record.effort].join('|');
    groups.set(key, [...(groups.get(key) ?? []), record]);
  }
  return [...groups.values()].map((members) => {
    const [first] = members as [CallRecord];
    const usages = usagesOf(members);
    const cost = ADR_COSTS[first.model];
    const coldCache = COLD_CACHE_RUNS.includes(first.run);
    return {
      run: first.run,
      kind: first.kind,
      model: first.model,
      effort: first.effort,
      calls: members.length,
      meanInput: mean(usages.map(promptTokens)),
      meanOutput: mean(usages.map(({ output }) => output)),
      meanThinking: meanOrNull(usages.flatMap(({ thinking }) => (thinking === null ? [] : [thinking]))),
      meanCost: coldCache ? mean(usages.map((usage) => costOf(first.model, cold(usage), prices))) : mean(members.map((member) => member.cost)),
      coldCache,
      cleaned: members.filter(isCleaned).length,
      estimate: first.run === 'judge' || cost === undefined ? null : { ...ADR_TOKENS, cost },
      judge: first.run === 'sweep' ? judgeMeans(members.flatMap(({ id }) => scores.get(id) ?? [])) : null,
    };
  });
};

const largest = (records: readonly CallRecord[]): Report['largestOutput'] => {
  let found: Report['largestOutput'] = null;
  for (const { id, run, usage } of records) {
    if (run === 'judge' || usage === null || (found !== null && usage.output <= found.output)) continue;
    found = { id, output: usage.output, thinking: usage.thinking };
  }
  return found;
};

export const buildReport = (input: {
  records: CallRecord[];
  batch: BatchReport | null;
  inputs: Inputs;
  prices: Prices;
  timeZone: string;
  ledger: Ledger;
  errors: ErrorRecord[];
  previousPlanned: number;
  edits?: EditsInput | null;
}): Report => {
  const { records, batch, inputs, prices } = input;
  const sonnet = (usage: TokenUsage): number => costOf(MODELS.sonnet, usage, prices);
  const scores = scoresOf(records);
  const order = new Map(inputs.allSections.map((section, index) => [section.id, codeFields(inputs.allSections, index).order]));
  const byOrder = (a: string, b: string): number => (order.get(b) ?? 0) - (order.get(a) ?? 0);
  const firstImportLimit = readFirstImportSections();
  const top = new Set([...order.keys()].sort(byOrder).slice(0, firstImportLimit));
  const fullRuns = records.filter((record) => record.run === 'full');
  const recent = usagesOf(fullRuns.filter((record) => top.has(record.sectionId)).sort((a, b) => byOrder(a.sectionId, b.sectionId)));
  const changed = usagesOf(records.filter((record) => record.run === 'previous')).map((usage) => changedSectionCost(usage, sonnet));
  const changedSectionMean = meanOrNull(changed);
  const fullUsages = usagesOf(fullRuns);
  const fullCacheRead = sum(fullUsages.map((usage) => usage.cacheRead));
  return {
    promptVersions: [...new Set(records.map((record) => record.promptVersion))].sort((a, b) => a - b),
    spend: spent(input.ledger),
    rows: records.map((record) => rowOf(record, inputs, scores, input.edits ?? null)),
    aggregates: aggregate(records, scores, prices),
    largestOutput: largest(records),
    codeFields: count(records.flatMap((record) => record.differed ?? [])),
    failures: count(records.flatMap((record) => failureOf(record) ?? [])),
    passes: passesOf(records),
    apiErrors: input.errors.map(({ id, attempt, status, type, reserved }) => ({ id, attempt, status, type, reserved })),
    cache: {
      fullRecords: fullRuns.length,
      fullCacheRead,
      cacheReadZero: fullRuns.length > 0 && fullCacheRead === 0,
      fullCost: sum(fullRuns.map((record) => record.cost)),
      fullUncachedCost: sum(fullRuns.flatMap((record) => (record.usage === null ? [] : [costOf(record.model, uncached(record.usage), prices)]))),
    },
    shapes: {
      firstImport: recent.length === 0 ? null : firstImportCost(recent, sonnet),
      firstImportSections: recent.length,
      firstImportLimit,
      changedSectionMean,
      previousRecords: changed.length,
      previousPlanned: input.previousPlanned,
    },
    batch:
      batch === null
        ? null
        : {
            cost: batch.cost,
            runTimeMs: batch.runTimeMs,
            expired: batch.expired,
            cacheWriteTokens: batch.cacheWriteTokens,
            cacheReadTokens: batch.cacheReadTokens,
          },
    inactive: changedSectionMean === null ? null : estimateInactive(inputs.backup, input.timeZone, changedSectionMean, readSavingInputs()),
    judgeBias: JUDGE_BIAS,
  };
};

const cell = (value: number | string | null, digits = 0): string =>
  value === null ? '-' : typeof value === 'number' ? value.toFixed(digits) : value;

const usd = (value: number | null): string => (value === null ? '-' : `${value.toFixed(4)} USD`);

const table = (headers: readonly string[], rows: readonly (readonly (number | string | null)[])[]): string[] => [
  `| ${headers.join(' | ')} |`,
  `| ${headers.map(() => '---').join(' | ')} |`,
  ...rows.map((row) => `| ${row.map((value) => cell(value)).join(' | ')} |`),
  '',
];

const counts = (value: Counts): string =>
  `${value.items}/${value.corrections}/${value.exercises}/${value.capitals.reached} of ${value.capitals.total}`;

const keptText = (kept: Kept): string =>
  `${kept.items.kept} of ${kept.items.previous} items, ${kept.exercises.kept} of ${kept.exercises.previous} exercises`;

const retainedText = (value: Retention['raw']['items']): string =>
  `same ${value.same}, renamed ${value.renamed}, reused ${value.reused}, gone ${value.gone} of ${value.previous}`;

const entries = (record: Record<string, number>): [string, number][] => Object.entries(record);

const versionsText = (versions: readonly number[]): string =>
  `Prompt versions: ${versions.join(', ') || '-'}.${versions.length > 1 ? ' Warning: the records come from more than one prompt version.' : ''}`;

export const renderReport = (report: Report): string => {
  const { shapes, cache, batch, inactive } = report;
  const previousCount = `${shapes.previousRecords} of ${shapes.previousPlanned} Previous records`;
  const lines: string[] = [
    '# Pipeline spike report',
    '',
    `${versionsText(report.promptVersions)} Total spend: ${usd(report.spend)}.`,
    '',
    '## Calls',
    '',
    ...table(
      ['id', 'run', 'section', 'kind', 'model', 'effort', 'input', 'output', 'thinking', 'cache write', 'cache read', 'cost', 'failure', 'cause'],
      report.rows.map((row) => [
        row.id,
        row.run,
        row.sectionId,
        row.kind,
        row.model,
        row.effort,
        row.tokens?.input ?? null,
        row.tokens?.output ?? null,
        row.tokens?.thinking ?? null,
        row.tokens?.cacheWrite ?? null,
        row.tokens?.cacheRead ?? null,
        usd(row.cost),
        row.failure,
        row.cause,
      ]),
    ),
    '## Quality',
    '',
    'Counts are items, corrections, exercises and capital phrases that reach a correction.',
    '',
    ...table(
      ['id', 'candidate', 'legacy', 'kept ids'],
      report.rows.flatMap((row) =>
        row.quality === null
          ? []
          : [[row.id, counts(row.quality.candidate), counts(row.quality.legacy), row.kept === null ? null : keptText(row.kept)]],
      ),
    ),
    '## Entry id retention',
    '',
    'Each cell counts the entries of the previous lesson. Before is the lesson as the model returned it. After is the lesson after keepEntryIds.',
    '',
    ...table(
      ['id', 'items before', 'items after', 'exercises before', 'exercises after'],
      report.rows.flatMap((row) =>
        row.retention === null
          ? []
          : [
              [
                row.id,
                retainedText(row.retention.raw.items),
                retainedText(row.retention.kept.items),
                retainedText(row.retention.raw.exercises),
                retainedText(row.retention.kept.exercises),
              ],
            ],
      ),
    ),
    '## Judge scores',
    '',
    ...table(
      ['id', ...CRITERIA],
      report.rows.flatMap((row) => (row.scores === null ? [] : [[row.id, ...CRITERIA.map((id) => row.scores?.[id] ?? null)]])),
    ),
    report.judgeBias,
    '',
    '## Aggregates',
    '',
    `Input holds every prompt token. The ADR 0005 estimate is ${ADR_TOKENS.input} input and ${ADR_TOKENS.output} output tokens a lesson section.`,
    '',
    ...table(
      [
        'run',
        'kind',
        'model',
        'effort',
        'calls',
        'mean input',
        'mean output',
        'mean thinking',
        'mean cost',
        'mean cost (cold cache)',
        'ADR 0005 cost',
        'cleaned',
      ],
      report.aggregates.map((group) => [
        group.run,
        group.kind,
        group.model,
        group.effort,
        group.calls,
        cell(group.meanInput),
        cell(group.meanOutput),
        cell(group.meanThinking),
        group.coldCache ? null : usd(group.meanCost),
        group.coldCache ? usd(group.meanCost) : null,
        usd(group.estimate?.cost ?? null),
        group.cleaned,
      ]),
    ),
    '## Judge means',
    '',
    ...table(
      ['kind', 'model', 'effort', 'scored', ...CRITERIA],
      report.aggregates.flatMap(({ kind, model, effort, judge }) =>
        judge === null ? [] : [[kind, model, effort, judge.scored, ...CRITERIA.map((id) => cell(judge.means[id] ?? null, 1))]],
      ),
    ),
    '## Largest output',
    '',
    report.largestOutput === null
      ? 'No lesson call.'
      : `${report.largestOutput.id}: ${report.largestOutput.output} output tokens, ${cell(report.largestOutput.thinking)} of them thinking.`,
    '',
    '## Code field differences',
    '',
    ...table(['field', 'records'], entries(report.codeFields)),
    '## Failures',
    '',
    ...table(
      ['run', 'raw pass', 'pass after cleanup', 'fail'],
      report.passes.map((pass) => [pass.run, pass.raw, pass.cleaned, pass.failed]),
    ),
    ...table(['class', 'records'], entries(report.failures)),
    ...table(
      ['id', 'class', 'cause'],
      report.rows.flatMap((row) => (row.failure === null ? [] : [[row.id, row.failure, row.cause]])),
    ),
    '## API errors',
    '',
    ...table(
      ['id', 'attempt', 'status', 'type', 'reserved'],
      report.apiErrors.map((error) => [error.id, error.attempt, error.status, error.type, error.reserved ? 'yes' : 'no']),
    ),
    '## Cache',
    '',
    `Full run cost: ${usd(cache.fullCost)}. Without cache: ${usd(cache.fullUncachedCost)}.`,
    `Full run cache read: ${cache.fullCacheRead} tokens over ${cache.fullRecords} records.`,
    ...(cache.cacheReadZero ? ['The cache read is 0, so the prefix is below the minimum of the model.'] : []),
    '',
    '## Production shapes',
    '',
    `First import at Sonnet prices: ${usd(shapes.firstImport)}, measured on ${shapes.firstImportSections} of ${shapes.firstImportLimit} sections.`,
    `One changed section on a cold cache at Sonnet prices: ${usd(shapes.changedSectionMean)}, from ${previousCount}.`,
    '',
    '## Batch',
    '',
    ...(batch === null
      ? ['No batch report.']
      : [
          `Cost: ${usd(batch.cost)}. Run time: ${(batch.runTimeMs / 1000).toFixed(0)} s.`,
          `Cache write: ${batch.cacheWriteTokens} tokens. Cache read: ${batch.cacheReadTokens} tokens.`,
          `Expired: ${batch.expired.length === 0 ? 'none' : batch.expired.join(', ')}.`,
        ]),
    '',
    '## Inactive learners',
    '',
    ...(inactive === null
      ? ['No Previous lesson, so no estimate.']
      : [
          `The estimate uses ${previousCount}.`,
          `Longest gap: ${inactive.longestGap} days. Proposed inactive days: ${inactive.inactiveDays}.`,
          `Saving per paused learner and month: ${usd(inactive.savingPerLearner)}.`,
          '',
          `Monthly saving (${inactive.sensitivity.label}):`,
          '',
          ...table(
            ['learners', 'inactive share', 'inactive learners', 'saving'],
            inactive.sensitivity.rows.map((row) => [row.learners, `${row.sharePercent}%`, row.inactiveLearners, usd(row.saving)]),
          ),
        ]),
  ];
  return `${lines.join('\n')}\n`;
};
