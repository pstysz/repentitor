import type { BatchReport } from './batch.ts';
import type { TokenUsage } from './client.ts';
import { estimateInactive, readSavingInputs } from './inactive.ts';
import { CRITERIA, type CriterionId } from './judge.ts';
import { type Ledger, spent } from './ledger.ts';
import type { Inputs } from './load.ts';
import { MODELS, type Run } from './plan.ts';
import type { Prices } from './prices.ts';
import { type Counts, compareWithLegacy, keptIds } from './quality.ts';
import { costOf } from './run.ts';
import { changedSectionCost, firstImportCost } from './shapes.ts';
import type { CallRecord } from './store.ts';

type Kept = ReturnType<typeof keptIds>;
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
  quality: { candidate: Counts; legacy: Counts } | null;
  kept: Kept | null;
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
  estimate: Estimate | null;
};

type Inactive = ReturnType<typeof estimateInactive>;

type Report = {
  promptVersion: number;
  spend: number;
  rows: Row[];
  aggregates: Group[];
  largestOutput: { id: string; output: number; thinking: number | null } | null;
  codeFields: Record<string, number>;
  failures: Record<string, number>;
  cache: { fullRecords: number; fullCacheRead: number; cacheReadZero: boolean };
  shapes: { firstImport: number | null; changedSectionMean: number | null };
  batch: Pick<BatchReport, 'cost' | 'runTimeMs' | 'expired' | 'cacheWriteTokens' | 'cacheReadTokens'> | null;
  inactive: Inactive | null;
  judgeBias: string;
};

const ADR_TOKENS = { input: 5000, output: 4000 };

const ADR_COSTS: Record<string, number> = { [MODELS.haiku]: 0.003, [MODELS.sonnet]: 0.05, [MODELS.opus]: 0.1 };

const JUDGE_BIAS = 'Opus judges Opus outputs, so its scores of the Opus sweep outputs may be biased.';

const mean = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0) / values.length;

const meanOrNull = (values: readonly number[]): number | null => (values.length === 0 ? null : mean(values));

const promptTokens = (usage: TokenUsage): number => usage.input + usage.cacheWrite + usage.cacheRead;

const failureOf = (record: CallRecord): string | null =>
  record.outcome.kind === 'lesson' || record.outcome.kind === 'scores' ? null : record.outcome.kind;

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

const rowOf = (record: CallRecord, input: Inputs, scores: ReturnType<typeof scoresOf>): Row => {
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
    quality: lesson === null ? null : compareWithLegacy(section.text, lesson.candidate, lesson.legacy),
    kept: lesson !== null && record.run === 'previous' ? keptIds(lesson.legacy, lesson.candidate) : null,
    scores: record.run === 'sweep' ? (scores.get(record.id) ?? null) : null,
  };
};

const aggregate = (records: readonly CallRecord[]): Group[] => {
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
    return {
      run: first.run,
      kind: first.kind,
      model: first.model,
      effort: first.effort,
      calls: members.length,
      meanInput: mean(usages.map(promptTokens)),
      meanOutput: mean(usages.map(({ output }) => output)),
      meanThinking: meanOrNull(usages.flatMap(({ thinking }) => (thinking === null ? [] : [thinking]))),
      meanCost: mean(members.map((member) => member.cost)),
      estimate: first.run === 'judge' || cost === undefined ? null : { ...ADR_TOKENS, cost },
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
  promptVersion: number;
  ledger: Ledger;
}): Report => {
  const { records, batch, inputs, prices } = input;
  const sonnet = (usage: TokenUsage): number => costOf(MODELS.sonnet, usage, prices);
  const scores = scoresOf(records);
  const withLesson = (run: Run): TokenUsage[] => usagesOf(records.filter((record) => record.run === run && record.outcome.kind === 'lesson'));
  const full = withLesson('full');
  const changed = withLesson('previous').map((usage) => changedSectionCost(usage, sonnet));
  const changedSectionMean = meanOrNull(changed);
  const fullRuns = records.filter((record) => record.run === 'full');
  const fullCacheRead = usagesOf(fullRuns).reduce((total, usage) => total + usage.cacheRead, 0);
  return {
    promptVersion: input.promptVersion,
    spend: spent(input.ledger),
    rows: records.map((record) => rowOf(record, inputs, scores)),
    aggregates: aggregate(records),
    largestOutput: largest(records),
    codeFields: count(records.flatMap((record) => record.differed ?? [])),
    failures: count(records.flatMap((record) => failureOf(record) ?? [])),
    cache: { fullRecords: fullRuns.length, fullCacheRead, cacheReadZero: fullRuns.length > 0 && fullCacheRead === 0 },
    shapes: { firstImport: full.length === 0 ? null : firstImportCost(full, sonnet), changedSectionMean },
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

const entries = (record: Record<string, number>): [string, number][] => Object.entries(record);

export const renderReport = (report: Report): string => {
  const { shapes, cache, batch, inactive } = report;
  const lines: string[] = [
    '# Pipeline spike report',
    '',
    `Prompt version: ${report.promptVersion}. Total spend: ${usd(report.spend)}.`,
    '',
    '## Calls',
    '',
    ...table(
      ['id', 'run', 'section', 'kind', 'model', 'effort', 'input', 'output', 'thinking', 'cache write', 'cache read', 'cost', 'failure'],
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
    'Input holds every prompt token. The ADR 0005 estimate is 5000 input and 4000 output tokens a lesson section.',
    '',
    ...table(
      ['run', 'kind', 'model', 'effort', 'calls', 'mean input', 'mean output', 'mean thinking', 'mean cost', 'ADR 0005 cost'],
      report.aggregates.map((group) => [
        group.run,
        group.kind,
        group.model,
        group.effort,
        group.calls,
        cell(group.meanInput),
        cell(group.meanOutput),
        cell(group.meanThinking),
        usd(group.meanCost),
        usd(group.estimate?.cost ?? null),
      ]),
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
    ...table(['class', 'records'], entries(report.failures)),
    '## Cache',
    '',
    `Full run cache read: ${cache.fullCacheRead} tokens over ${cache.fullRecords} records.`,
    ...(cache.cacheReadZero ? ['The cache read is 0, so the prefix is below the minimum of the model.'] : []),
    '',
    '## Production shapes',
    '',
    `First import at Sonnet prices: ${usd(shapes.firstImport)}.`,
    `One changed section on a cold cache at Sonnet prices: ${usd(shapes.changedSectionMean)}.`,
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
