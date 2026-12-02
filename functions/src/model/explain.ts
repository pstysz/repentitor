import { parseKey } from '@repentitor/core/entry/key';
import { lessonPath, wordPagePath } from '@repentitor/core/store/paths';
import { loadPrompt } from '@repentitor/pipeline/request';
import {
  type ExplainInput,
  type Explanation,
  explainInputSchema,
  explainJsonSchema,
  explainRequest,
  explanationSchema,
} from '@repentitor/pipeline/tasks/explain';
import { FieldPath, FieldValue } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import prompt from '../../../packages/pipeline/prompts/explain.md?raw';
import { modelCallable, type TaskClassDefinition } from './call.ts';

const { version, body } = loadPrompt(prompt);

const NOT_FOUND = 5;

const placeOf = (uid: string, { key, page }: ExplainInput['target']) => {
  const entry = parseKey(key);
  if (entry.kind === 'own') {
    if (page === null) throw new Error(`${key}: an own word needs a page`);
    return { path: wordPagePath(uid, page), field: new FieldPath('explanations', entry.id) };
  }
  const map = entry.kind === 'item' ? 'items' : 'exercises';
  return { path: lessonPath(uid, entry.lessonId), field: new FieldPath('explanations', map, entry.id) };
};

export const explainDefinition: TaskClassDefinition<ExplainInput, Explanation> = {
  taskClass: 'explain',
  input: explainInputSchema,
  output: explanationSchema,
  format: { type: 'json_schema', schema: explainJsonSchema },
  promptVersion: version,
  request: async (input) => explainRequest(body, input),
  store: async ({ db, uid, input, answer }) => {
    const { path, field } = placeOf(uid, input.target);
    await db
      .doc(path)
      .update(field, answer, 'updatedAt', FieldValue.serverTimestamp())
      .catch((error: unknown) => {
        if ((error as { code?: unknown }).code === NOT_FOUND) throw new HttpsError('not-found', 'NOT_FOUND');
        throw error;
      });
  },
};

export const explain = modelCallable(explainDefinition);
