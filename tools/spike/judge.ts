import { toStructuredSchema } from '@repentitor/core/lesson/json-schema';
import type { Lesson } from '@repentitor/core/lesson/schema';
import type { ModelCall } from '@repentitor/pipeline/client';
import { type CallResult, type Outcome, readJson, stopFailure } from '@repentitor/pipeline/failure';
import { z } from 'zod';

export const CRITERIA = [
  'capitals',
  'noInventedLearnerText',
  'nativeExplanations',
  'newExerciseSentences',
  'homeworkAnswersChecked',
  'noPersonalContent',
] as const;

export type CriterionId = (typeof CRITERIA)[number];

type SectionKind = 'lesson' | 'homework';

export type Score = { reason: string; score: 1 | 2 | 3 | 4 | 5 };

export type JudgeInput = {
  rubric: string;
  firstName: string;
  nativeLanguage: string;
  section: { kind: SectionKind; text: string };
  legacy: object;
  candidate: Lesson;
};

export type JudgeOutcome =
  | { kind: 'scores'; scores: Partial<Record<CriterionId, Score>> }
  | Extract<Outcome, { kind: 'refusal' | 'truncated' | 'stopped' | 'schema' }>;

export const criteriaFor = (kind: SectionKind): CriterionId[] => CRITERIA.filter((id) => kind === 'homework' || id !== 'homeworkAnswersChecked');

const scoreEntry = z.strictObject({ reason: z.string(), score: z.literal([1, 2, 3, 4, 5]) });

const scoreSchema = (kind: SectionKind) =>
  z.strictObject({ scores: z.strictObject(Object.fromEntries(criteriaFor(kind).map((id) => [id, scoreEntry]))) });

export const buildJudgeRequest = ({ rubric, firstName, nativeLanguage, section, legacy, candidate }: JudgeInput): ModelCall => {
  return {
    model: 'claude-opus-5-5',
    effort: 'medium',
    system: [
      { type: 'text', text: rubric },
      { type: 'text', text: `Learner first name: ${firstName}\nNative language: ${nativeLanguage}` },
    ],
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: `Section:\n${section.text}` },
          { type: 'text', text: `Reference lesson:\n${JSON.stringify(legacy)}`, cache_control: { type: 'ephemeral' } },
          { type: 'text', text: `Candidate lesson:\n${JSON.stringify(candidate)}` },
        ],
      },
    ],
    format: { type: 'json_schema', schema: toStructuredSchema(scoreSchema(section.kind)) },
  };
};

export const scoreResponse = (result: CallResult, kind: SectionKind): JudgeOutcome => {
  const failure = stopFailure(result);
  if (failure !== null) return failure;
  const parsed = scoreSchema(kind).safeParse(readJson(result.message.content));
  return parsed.success
    ? { kind: 'scores', scores: parsed.data.scores }
    : { kind: 'schema', paths: parsed.error.issues.map((issue) => issue.path.join('.')) };
};

export const runJudge = async (input: JudgeInput, call: (request: ModelCall) => Promise<CallResult>): Promise<JudgeOutcome> =>
  scoreResponse(await call(buildJudgeRequest(input)), input.section.kind);
