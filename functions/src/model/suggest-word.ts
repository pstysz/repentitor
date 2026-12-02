import { loadPrompt } from '@repentitor/pipeline/request';
import {
  type WordInput,
  type WordSuggestion,
  wordInputSchema,
  wordJsonSchema,
  wordRequest,
  wordSuggestionSchema,
} from '@repentitor/pipeline/tasks/word';
import prompt from '../../../packages/pipeline/prompts/word.md?raw';
import { modelCallable, type TaskClassDefinition } from './call.ts';

const { version, body } = loadPrompt(prompt);

export const suggestWordDefinition: TaskClassDefinition<WordInput, WordSuggestion> = {
  taskClass: 'word',
  input: wordInputSchema,
  output: wordSuggestionSchema,
  format: { type: 'json_schema', schema: wordJsonSchema },
  promptVersion: version,
  request: async (input) => wordRequest(body, input),
};

export const suggestWord = modelCallable(suggestWordDefinition);
