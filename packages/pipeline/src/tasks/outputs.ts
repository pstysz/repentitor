import type { CallTaskClass } from '@repentitor/core/store/platform-config';
import type { ModelCall } from '../client.ts';
import type { TaskParser } from '../failure.ts';
import { checkJsonSchema, checkSchema } from './check.ts';
import { explainJsonSchema, explanationSchema } from './explain.ts';
import { hintJsonSchema, hintSchema } from './hint.ts';
import { levelJsonSchema, levelSuggestionSchema } from './level.ts';
import { reportAnswerSchema, reportJsonSchema } from './report.ts';
import { sentencesJsonSchema, sentencesSchema } from './sentences.ts';
import { wordJsonSchema, wordSuggestionSchema } from './word.ts';

type TaskOutput = { output: TaskParser<unknown>; schema: NonNullable<ModelCall['format']>['schema'] };

export const TASK_OUTPUTS: Record<CallTaskClass, TaskOutput> = {
  hint: { output: hintSchema, schema: hintJsonSchema },
  check: { output: checkSchema, schema: checkJsonSchema },
  explain: { output: explanationSchema, schema: explainJsonSchema },
  word: { output: wordSuggestionSchema, schema: wordJsonSchema },
  sentences: { output: sentencesSchema, schema: sentencesJsonSchema },
  level: { output: levelSuggestionSchema, schema: levelJsonSchema },
  report: { output: reportAnswerSchema, schema: reportJsonSchema },
};
