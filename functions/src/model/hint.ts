import { loadPrompt } from '@repentitor/pipeline/request';
import { type Hint, type HintInput, hintInputSchema, hintJsonSchema, hintRequest, hintSchema, maskHint } from '@repentitor/pipeline/tasks/hint';
import prompt from '../../../packages/pipeline/prompts/hint.md?raw';
import { modelCallable, type TaskClassDefinition } from './call.ts';

const { version, body } = loadPrompt(prompt);

export const hintDefinition: TaskClassDefinition<HintInput, Hint> = {
  taskClass: 'hint',
  input: hintInputSchema,
  output: hintSchema,
  format: { type: 'json_schema', schema: hintJsonSchema },
  promptVersion: version,
  request: async (input) => hintRequest(body, input),
  finish: (input, { hint }) => ({ hint: maskHint(hint, input.card.answer) }),
};

export const hint = modelCallable(hintDefinition);
