import { toStructuredSchema } from '@repentitor/core/lesson/json-schema';
import type { ModelCall } from '@repentitor/pipeline/client';
import { type CallResult, type Outcome, readJson, stopFailure } from '@repentitor/pipeline/failure';
import { z } from 'zod';

type Score = { reason: string; score: 1 | 2 | 3 | 4 | 5 };

export type JudgeOutcome =
  | { kind: 'scores'; scores: Record<string, Score> }
  | Extract<Outcome, { kind: 'refusal' | 'truncated' | 'stopped' | 'schema' }>;

export type JudgeInput = { rubric: string; nativeLanguage: string; input: unknown; output: unknown };

const JUDGE_MODEL = 'claude-opus-5-5';
const JUDGE_MAX_TOKENS = 16000;

export const criteriaOf = (rubric: string): string[] => [...rubric.matchAll(/^## ([a-z][A-Za-z]*)\s*$/gm)].map((match) => match[1] ?? '');

const scoreEntry = z.strictObject({ reason: z.string(), score: z.literal([1, 2, 3, 4, 5]) });

const scoreSchema = (criteria: readonly string[]) =>
  z.strictObject({ scores: z.strictObject(Object.fromEntries(criteria.map((criterion) => [criterion, scoreEntry]))) });

export const judgeRequest = ({ rubric, nativeLanguage, input, output }: JudgeInput): ModelCall => ({
  model: JUDGE_MODEL,
  effort: 'medium',
  maxTokens: JUDGE_MAX_TOKENS,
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
