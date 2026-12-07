import { readFileSync } from 'node:fs';
import { toStructuredSchema } from '@repentitor/core/lesson/json-schema';
import type { TaskClass } from '@repentitor/core/store/platform-config';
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
import { type CallResult, type Outcome, readJson, stopFailure, timedOut } from '@repentitor/pipeline/failure';
import { type CostGuard, type GuardEntry, guardEntry, reserveThen } from '@repentitor/pipeline/guard';
import { MODEL_IDS } from '@repentitor/pipeline/models';
import type { ModelPrices } from '@repentitor/pipeline/prices';
import { failureOf, SETTLE_MARGIN_MS } from '@repentitor/pipeline/single';
import { checkInputSchema, checkJsonSchema, checkRequest, checkSchema } from '@repentitor/pipeline/tasks/check';
import { explainInputSchema, explainJsonSchema, explainRequest, explanationSchema, profileSchema } from '@repentitor/pipeline/tasks/explain';
import { hintInputSchema, hintJsonSchema, hintRequest, hintSchema } from '@repentitor/pipeline/tasks/hint';
import { levelInputLessons, levelJsonSchema, levelRequest, levelSuggestionSchema, pickLevelLessons } from '@repentitor/pipeline/tasks/level';
import { sentencesInputSchema, sentencesJsonSchema, sentencesRequest, sentencesSchema } from '@repentitor/pipeline/tasks/sentences';
import { wordInputSchema, wordJsonSchema, wordRequest, wordSuggestionSchema } from '@repentitor/pipeline/tasks/word';
import { z } from 'zod';

type Score = { reason: string; score: 1 | 2 | 3 | 4 | 5 };

export type JudgeOutcome =
  | { kind: 'scores'; scores: Record<string, Score> }
  | Extract<Outcome, { kind: 'refusal' | 'truncated' | 'stopped' | 'schema' }>;

export type JudgeInput = { rubric: string; nativeLanguage: string; input: unknown; output: unknown };

const JUDGE_MODEL = 'claude-opus-5-5';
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

const modelId = (name: string): string => {
  const id = MODEL_IDS[name];
  if (id === undefined) throw new Error(`no API id for the model "${name}"`);
  return id;
};

export const CONFIGS: readonly Config[] = ['Claude Haiku 5.5', 'Claude Sonnet 5.5'].flatMap((name) =>
  (['low', 'medium'] as const).map((effort) => ({ model: modelId(name), effort })),
);

type Parser = { safeParse(data: unknown): { success: true; data: unknown } | { success: false; error: z.ZodError } };

type ClassRequest = { request: Pick<ModelCall, 'system' | 'messages' | 'format'>; output: Parser };

const levelCaseSchema = z.strictObject({
  profile: profileSchema,
  lessons: z.array(z.looseObject({ order: z.number(), kind: z.enum(['lesson', 'homework']) })),
});

const levelBuild = (prompt: string, input: unknown) => {
  const { profile, lessons } = levelCaseSchema.parse(input);
  const parameters = readFileSync(new URL('../../docs/parameters.md', import.meta.url), 'utf8');
  return levelRequest(prompt, profile, pickLevelLessons(lessons, levelInputLessons(parameters)).lessons);
};

const CLASSES: Record<
  TaskClass,
  {
    build: (prompt: string, input: unknown) => Pick<ModelCall, 'system' | 'messages'>;
    output: Parser;
    schema: NonNullable<ModelCall['format']>['schema'];
  }
> = {
  hint: { build: (prompt, input) => hintRequest(prompt, hintInputSchema.parse(input)), output: hintSchema, schema: hintJsonSchema },
  check: { build: (prompt, input) => checkRequest(prompt, checkInputSchema.parse(input)), output: checkSchema, schema: checkJsonSchema },
  explain: {
    build: (prompt, input) => explainRequest(prompt, explainInputSchema.parse(input)),
    output: explanationSchema,
    schema: explainJsonSchema,
  },
  word: { build: (prompt, input) => wordRequest(prompt, wordInputSchema.parse(input)), output: wordSuggestionSchema, schema: wordJsonSchema },
  sentences: {
    build: (prompt, input) => sentencesRequest(prompt, sentencesInputSchema.parse(input)),
    output: sentencesSchema,
    schema: sentencesJsonSchema,
  },
  level: { build: levelBuild, output: levelSuggestionSchema, schema: levelJsonSchema },
};

export const requestOf = (taskClass: TaskClass, prompt: string, input: unknown): ClassRequest => {
  const { build, output, schema } = CLASSES[taskClass];
  return { request: { ...build(prompt, input), format: { type: 'json_schema', schema } }, output };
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

export type ClassPlan = { taskClass: TaskClass; prompt: string; cases: readonly Case[]; rubric: string; nativeLanguage: string };

type Measured = { rows: Row[]; remaining: number | null };

const candidateOf = (paid: Exclude<Paid, { kind: 'refused' }>, output: Parser): { outcome: RowOutcome; answer: unknown } => {
  if (paid.kind === 'failed') return { outcome: paid.outcome, answer: null };
  const failure = stopFailure(paid);
  if (failure !== null) return { outcome: failure, answer: null };
  const parsed = output.safeParse(readJson(paid.message.content));
  return parsed.success
    ? { outcome: { kind: 'ok' }, answer: parsed.data }
    : { outcome: { kind: 'schema', paths: parsed.error.issues.map((issue) => issue.path.join('.')) }, answer: null };
};

const rowOf = (caseId: string, config: Config, paid: Exclude<Paid, { kind: 'refused' }>, output: Parser): Row => ({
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
    for (const config of CONFIGS) {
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

export const choose = (rows: readonly Row[], criteria: readonly string[]): Choice | 'incomplete' | null => {
  if (rows.some(({ outcome, scores }) => outcome.kind === 'api' || (outcome.kind === 'ok' && scores === null))) return 'incomplete';
  let best: Choice | null = null;
  for (const { model, effort } of CONFIGS) {
    const own = rows.filter((row) => row.model === model && row.effort === effort);
    if (!passes(own, criteria)) continue;
    const meanCost = mean(own.map((row) => row.cost));
    if (best !== null && best.meanCost <= meanCost) continue;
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
