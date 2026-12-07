import { loadPrompt } from '@repentitor/pipeline/request';
import { type Check, type CheckInput, checkInputSchema, checkJsonSchema, checkRequest, checkSchema } from '@repentitor/pipeline/tasks/check';
import prompt from '../../../packages/pipeline/prompts/check.md?raw';
import { modelCallable, type TaskClassDefinition } from './call.ts';

const { version, body } = loadPrompt(prompt);

export const checkDefinition: TaskClassDefinition<CheckInput, Check> = {
  taskClass: 'check',
  input: checkInputSchema,
  output: checkSchema,
  format: { type: 'json_schema', schema: checkJsonSchema },
  promptVersion: version,
  request: async (input) => checkRequest(body, input),
};

export const check = modelCallable(checkDefinition);
