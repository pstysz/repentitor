import { loadPrompt } from '@repentitor/pipeline/request';
import {
  type Sentences,
  type SentencesInput,
  sentencesInputSchema,
  sentencesJsonSchema,
  sentencesRequest,
  sentencesSchema,
} from '@repentitor/pipeline/tasks/sentences';
import prompt from '../../../packages/pipeline/prompts/sentences.md?raw';
import { modelCallable, type TaskClassDefinition } from './call.ts';

const { version, body } = loadPrompt(prompt);

export const newSentencesDefinition: TaskClassDefinition<SentencesInput, Sentences> = {
  taskClass: 'sentences',
  input: sentencesInputSchema,
  output: sentencesSchema,
  format: { type: 'json_schema', schema: sentencesJsonSchema },
  promptVersion: version,
  request: async (input) => sentencesRequest(body, input),
};

export const newSentences = modelCallable(newSentencesDefinition);
