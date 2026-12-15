import { CALL_TASK_CLASSES } from '@repentitor/core/store/platform-config';
import { expect, test } from 'vitest';
import { checkJsonSchema, checkSchema } from './check.ts';
import { explainJsonSchema, explanationSchema } from './explain.ts';
import { hintJsonSchema, hintSchema } from './hint.ts';
import { levelJsonSchema, levelSuggestionSchema } from './level.ts';
import { TASK_OUTPUTS } from './outputs.ts';
import { reportAnswerSchema, reportJsonSchema } from './report.ts';
import { sentencesJsonSchema, sentencesSchema } from './sentences.ts';
import { wordJsonSchema, wordSuggestionSchema } from './word.ts';

test('TASK_OUTPUTS holds every call task class', () => {
  expect(Object.keys(TASK_OUTPUTS)).toStrictEqual([...CALL_TASK_CLASSES]);
});

test('TASK_OUTPUTS maps each class to its output schema and JSON schema', () => {
  expect(TASK_OUTPUTS).toStrictEqual({
    hint: { output: hintSchema, schema: hintJsonSchema },
    check: { output: checkSchema, schema: checkJsonSchema },
    explain: { output: explanationSchema, schema: explainJsonSchema },
    word: { output: wordSuggestionSchema, schema: wordJsonSchema },
    sentences: { output: sentencesSchema, schema: sentencesJsonSchema },
    level: { output: levelSuggestionSchema, schema: levelJsonSchema },
    report: { output: reportAnswerSchema, schema: reportJsonSchema },
  });
});
