import { readFileSync } from 'node:fs';
import { toStructuredSchema } from '@repentitor/core/lesson/json-schema';
import { entryKey } from '@repentitor/core/store/ids';
import type { CallTaskClass } from '@repentitor/core/store/platform-config';
import { REPORT_REASONS } from '@repentitor/core/store/report';
import { wordSchema } from '@repentitor/core/store/words';
import {
  buildParams,
  type CallOutcome,
  countPromptTokens,
  type MessagesApi,
  type ModelCall,
  streamCall,
  type TokenUsage,
} from '@repentitor/pipeline/client';
import { cost } from '@repentitor/pipeline/cost';
import { type CallResult, checkTaskResponse, type Outcome, readJson, stopFailure, type TaskParser, timedOut } from '@repentitor/pipeline/failure';
import { type CostGuard, type GuardEntry, guardEntry, reserveThen } from '@repentitor/pipeline/guard';
import { modelId, readPipelineSettings } from '@repentitor/pipeline/models';
import type { ModelPrices } from '@repentitor/pipeline/prices';
import { failureOf, SETTLE_MARGIN_MS } from '@repentitor/pipeline/single';
import { checkInputSchema, checkRequest } from '@repentitor/pipeline/tasks/check';
import { explainInputSchema, explainRequest, profileSchema } from '@repentitor/pipeline/tasks/explain';
import { hintInputSchema, hintRequest } from '@repentitor/pipeline/tasks/hint';
import { levelInputLessons, levelRequest, pickLevelLessons } from '@repentitor/pipeline/tasks/level';
import { TASK_OUTPUTS } from '@repentitor/pipeline/tasks/outputs';
import { reportRequest, snapshotCap } from '@repentitor/pipeline/tasks/report';
import { sentencesInputSchema, sentencesRequest } from '@repentitor/pipeline/tasks/sentences';
import { wordInputSchema, wordRequest } from '@repentitor/pipeline/tasks/word';
import { z } from 'zod';

type Score = { reason: string; score: 1 | 2 | 3 | 4 | 5 };

export type JudgeOutcome =
  | { kind: 'scores'; scores: Record<string, Score> }
  | Extract<Outcome, { kind: 'refusal' | 'truncated' | 'stopped' | 'schema' }>;

export type JudgeInput = { rubric: string; nativeLanguage: string; input: unknown; output: unknown };

const JUDGE_MODEL = modelId('Claude Opus 5.5');
const MAX_TOKENS = 16000;

export const criteriaOf = (rubric: string): string[] => [...rubric.matchAll(/^## ([a-z][A-Za-z]*)\s*$/gm)].map((match) => match[1] ?? '');

const scoreEntry = z.strictObject({ reason: z.string(), score: z.literal([1, 2, 3, 4, 5]) });

const scoreSchema = (criteria: readonly string[]) =>
  z.strictObject({ scores: z.strictObject(Object.fromEntries(criteria.map((criterion) => [criterion, scoreEntry]))) });

export const judgeRequest = ({ rubric, nativeLanguage, input, output }: JudgeInput): ModelCall => ({
  model: JUDGE_MODEL,
  effort: 'medium',
  maxTokens: MAX_TOKENS,
  system: [
    { type: 'text', text: rubric },
    { type: 'text', text: `Native language: ${nativeLanguage}` },
  ],
  messages: [
    {
      role: 'user',
      content: [
        { type: 'text', text: `Case input:\n${JSON.stringify(input)}` },
        { type: 'text', text: `Candidate output:\n${JSON.stringify(output)}` },
      ],
    },
  ],
  format: { type: 'json_schema', schema: toStructuredSchema(scoreSchema(criteriaOf(rubric))) },
});

export const scoreOf = (result: CallResult, criteria: readonly string[]): JudgeOutcome => {
  const failure = stopFailure(result);
  if (failure !== null) return failure;
  const parsed = scoreSchema(criteria).safeParse(readJson(result.message.content));
  return parsed.success
    ? { kind: 'scores', scores: parsed.data.scores }
    : { kind: 'schema', paths: parsed.error.issues.map((issue) => issue.path.join('.')) };
};

type Config = { model: string; effort: ModelCall['effort'] };

export const CONFIGS: readonly Config[] = ['Claude Haiku 5.5', 'Claude Sonnet 5.5'].flatMap((name) =>
  (['low', 'medium'] as const).map((effort) => ({ model: modelId(name), effort })),
);

export const configsOf = (taskClass: CallTaskClass): readonly Config[] =>
  taskClass === 'report' ? (['low', 'medium'] as const).map((effort) => ({ model: readPipelineSettings().model, effort })) : CONFIGS;

type ClassRequest = { request: Pick<ModelCall, 'system' | 'messages' | 'format'>; output: TaskParser<unknown> };

const levelCaseSchema = z.strictObject({
  profile: profileSchema,
  lessons: z.array(z.looseObject({ order: z.number(), kind: z.enum(['lesson', 'homework']) })),
});

const readParameters = () => readFileSync(new URL('../../docs/parameters.md', import.meta.url), 'utf8');

const levelBuild = (prompt: string, input: unknown) => {
  const { profile, lessons } = levelCaseSchema.parse(input);
  return levelRequest(prompt, profile, pickLevelLessons(lessons, levelInputLessons(readParameters())).lessons);
};

export const reportCaseSchema = z.strictObject({
  profile: profileSchema,
  report: z.strictObject({
    key: entryKey,
    reason: z.enum(REPORT_REASONS),
    comment: z.string(),
    userAnswer: z.string().nullable(),
    verdict: z.enum(['empty', 'correct', 'alt', 'typo', 'wrong']).nullable(),
    snapshot: z.record(z.string(), z.unknown()).nullable(),
  }),
  content: z.union([z.strictObject({ lesson: z.record(z.string(), z.unknown()) }), z.strictObject({ word: wordSchema })]),
  expected: z.enum(['fix', 'no-change', 'needs-code']),
});

const reportBuild = (prompt: string, input: unknown) => {
  const { profile, report, content } = reportCaseSchema.parse(input);
  return reportRequest(prompt, { profile, report, content }, snapshotCap(readParameters()));
};

const BUILDS: Record<CallTaskClass, (prompt: string, input: unknown) => Pick<ModelCall, 'system' | 'messages'>> = {
  hint: (prompt, input) => hintRequest(prompt, hintInputSchema.parse(input)),
  check: (prompt, input) => checkRequest(prompt, checkInputSchema.parse(input)),
  explain: (prompt, input) => explainRequest(prompt, explainInputSchema.parse(input)),
  word: (prompt, input) => wordRequest(prompt, wordInputSchema.parse(input)),
  sentences: (prompt, input) => sentencesRequest(prompt, sentencesInputSchema.parse(input)),
  level: levelBuild,
  report: reportBuild,
};

export const requestOf = (taskClass: CallTaskClass, prompt: string, input: unknown): ClassRequest => {
  const { output, schema } = TASK_OUTPUTS[taskClass];
  return { request: { ...BUILDS[taskClass](prompt, input), format: { type: 'json_schema', schema } }, output };
};

export type MeasureDeps = {
  messages: MessagesApi;
  guard: CostGuard;
  pricesOf: (model: string) => ModelPrices;
  batchFactor: number;
  runId: string;
};

type ApiOutcome = Extract<Outcome, { kind: 'api' }>;

type Paid =
  | { kind: 'refused'; remaining: number }
  | { kind: 'failed'; outcome: ApiOutcome; usage: TokenUsage | null; cost: number }
  | { kind: 'done'; message: Extract<CallOutcome, { ok: true }>['message']; usage: TokenUsage; cost: number };

const LEARNER = 'measure';

export const paidCall = async ({ messages, guard, pricesOf, batchFactor, runId }: MeasureDeps, id: string, call: ModelCall): Promise<Paid> => {
  const prices = pricesOf(call.model);
  let entry: GuardEntry;
  try {
    const promptTokens = await countPromptTokens(messages, call);
    entry = guardEntry(
      { id: `${runId}-${id}`, model: call.model, batch: false, promptTokens, maxTokens: buildParams(call).max_tokens },
      prices,
      batchFactor,
    );
  } catch (error) {
    return { kind: 'failed', outcome: failureOf(error) as ApiOutcome, usage: null, cost: 0 };
  }
  const controller = new AbortController();
  const reserved = await reserveThen(guard, { learner: LEARNER, budget: 'interactive', entries: [entry] }, async () => {
    const timer = setTimeout(() => controller.abort(), guard.callTimeoutMs - SETTLE_MARGIN_MS);
    try {
      return await streamCall(messages, call, controller.signal);
    } finally {
      clearTimeout(timer);
    }
  });
  if (!reserved.ok) return { kind: 'refused', remaining: reserved.remaining };
  const result = reserved.value;
  const actual = result.ok
    ? cost(prices, {
        inputTokens: result.usage.input,
        outputTokens: result.usage.output,
        cacheWriteTokens: result.usage.cacheWrite,
        cacheReadTokens: result.usage.cacheRead,
      })
    : result.usage === null
      ? 0
      : entry.maxCost;
  await guard.settle({ learner: LEARNER, costs: [{ id: entry.id, actual }] });
  if (!result.ok) {
    const outcome = controller.signal.aborted ? timedOut : (failureOf(result.error) as ApiOutcome);
    return { kind: 'failed', outcome, usage: result.usage, cost: actual };
  }
  return { kind: 'done', message: result.message, usage: result.usage, cost: actual };
};

type RowOutcome = { kind: 'ok' } | Exclude<Outcome, { kind: 'lesson' }>;

export type Row = Config & {
  caseId: string;
  outcome: RowOutcome;
  answer: unknown;
  input: number;
  output: number;
  thinking: number | null;
  cost: number;
  scores: Record<string, Score> | null;
};

type Case = { id: string; input: unknown };

export type ClassPlan = { taskClass: CallTaskClass; prompt: string; cases: readonly Case[]; rubric: string; nativeLanguage: string };

type Measured = { rows: Row[]; remaining: number | null };

const candidateOf = (paid: Exclude<Paid, { kind: 'refused' }>, output: TaskParser<unknown>): { outcome: RowOutcome; answer: unknown } => {
  if (paid.kind === 'failed') return { outcome: paid.outcome, answer: null };
  const checked = checkTaskResponse(output, paid);
  return checked.kind === 'ok' ? { outcome: { kind: 'ok' }, answer: checked.answer } : { outcome: checked, answer: null };
};

const rowOf = (caseId: string, config: Config, paid: Exclude<Paid, { kind: 'refused' }>, output: TaskParser<unknown>): Row => ({
  caseId,
  ...config,
  ...candidateOf(paid, output),
  input: paid.usage?.input ?? 0,
  output: paid.usage?.output ?? 0,
  thinking: paid.usage?.thinking ?? null,
  cost: paid.cost,
  scores: null,
});

const scoresOf = (judged: Exclude<Paid, { kind: 'refused' }>, criteria: readonly string[]): Row['scores'] => {
  if (judged.kind === 'failed') return null;
  const score = scoreOf(judged, criteria);
  return score.kind === 'scores' ? score.scores : null;
};

export const measureClass = async (deps: MeasureDeps, { taskClass, prompt, cases, rubric, nativeLanguage }: ClassPlan): Promise<Measured> => {
  const criteria = criteriaOf(rubric);
  const rows: Row[] = [];
  for (const { id: caseId, input } of cases) {
    const { request, output } = requestOf(taskClass, prompt, input);
    for (const config of configsOf(taskClass)) {
      const id = `${taskClass}-${caseId}-${config.model}-${config.effort}`;
      const paid = await paidCall(deps, id, { ...request, ...config, maxTokens: MAX_TOKENS });
      if (paid.kind === 'refused') return { rows, remaining: paid.remaining };
      const row = rowOf(caseId, config, paid, output);
      rows.push(row);
      if (row.outcome.kind !== 'ok') continue;
      const judged = await paidCall(deps, `${id}-judge`, judgeRequest({ rubric, nativeLanguage, input, output: row.answer }));
      if (judged.kind === 'refused') return { rows, remaining: judged.remaining };
      row.scores = scoresOf(judged, criteria);
    }
  }
  return { rows, remaining: null };
};

export type Choice = Config & { maxTokens: number; meanCost: number; largestOutput: number; meanInputTokens: number };

const MODEL_FAILURES: readonly string[] = ['schema', 'truncated', 'refusal', 'stopped'];

const PASS_MEAN = 4;

const mean = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0) / values.length;

const passes = (rows: readonly Row[], criteria: readonly string[]): boolean =>
  rows.length > 0 &&
  rows.every(({ outcome }) => !MODEL_FAILURES.includes(outcome.kind)) &&
  criteria.every((criterion) => mean(rows.map(({ scores }) => scores?.[criterion]?.score ?? 0)) >= PASS_MEAN);

export const choose = (rows: readonly Row[], criteria: readonly string[], taskClass: CallTaskClass): Choice | 'incomplete' | null => {
  if (rows.some(({ outcome, scores }) => outcome.kind === 'api' || (outcome.kind === 'ok' && scores === null))) return 'incomplete';
  let best: Choice | null = null;
  for (const { model, effort } of configsOf(taskClass)) {
    const own = rows.filter((row) => row.model === model && row.effort === effort);
    if (!passes(own, criteria)) continue;
    const meanCost = mean(own.map((row) => row.cost));
    if (best !== null && (taskClass === 'report' || best.meanCost <= meanCost)) continue;
    const largestOutput = Math.max(...own.map((row) => row.output));
    best = {
      model,
      effort,
      maxTokens: Math.ceil((2 * largestOutput) / 1000) * 1000,
      meanCost,
      largestOutput,
      meanInputTokens: mean(own.map((row) => row.input)),
    };
  }
  return best;
};
