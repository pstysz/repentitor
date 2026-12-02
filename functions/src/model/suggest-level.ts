import { learnerSchema } from '@repentitor/core/store/learner';
import { learnerPath } from '@repentitor/core/store/paths';
import { loadPrompt } from '@repentitor/pipeline/request';
import {
  type LevelInput,
  type LevelLesson,
  type LevelSuggestion,
  levelInputLessons,
  levelInputSchema,
  levelJsonSchema,
  levelRequest,
  levelSuggestionSchema,
  pickLevelLessons,
} from '@repentitor/pipeline/tasks/level';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import parameters from '../../../docs/parameters.md?raw';
import prompt from '../../../packages/pipeline/prompts/level.md?raw';
import { modelCallable, type TaskClassDefinition } from './call.ts';

const { version, body } = loadPrompt(prompt);

const COUNT = levelInputLessons(parameters);
const PAGE = 10;

const profileOf = (data: Record<string, unknown> | undefined) => {
  const native = learnerSchema.shape.nativeLanguage.safeParse(data?.nativeLanguage);
  const level = learnerSchema.shape.level.safeParse(data?.level);
  return native.success && level.success ? { nativeLanguage: native.data, level: level.data } : undefined;
};

const pickFrom = async (db: Firestore, uid: string) => {
  const query = db
    .collection(`${learnerPath(uid)}/lessons`)
    .orderBy('order', 'desc')
    .limit(PAGE);
  const docs: LevelLesson[] = [];
  let page = await query.get();
  for (;;) {
    docs.push(...page.docs.map((doc) => doc.data() as LevelLesson));
    const picked = pickLevelLessons(docs, COUNT);
    const last = page.docs.at(-1);
    if (picked.complete || page.size < PAGE || last === undefined) return picked.lessons;
    page = await query.startAfter(last).get();
  }
};

export const suggestLevelDefinition: TaskClassDefinition<LevelInput, LevelSuggestion> = {
  taskClass: 'level',
  input: levelInputSchema,
  output: levelSuggestionSchema,
  format: { type: 'json_schema', schema: levelJsonSchema },
  promptVersion: version,
  request: async (_input, uid, db) => {
    const profile = profileOf((await db.doc(learnerPath(uid)).get()).data());
    if (profile === undefined) throw new HttpsError('failed-precondition', 'NO_PROFILE');
    const lessons = await pickFrom(db, uid);
    if (lessons.length === 0) throw new HttpsError('failed-precondition', 'NO_LESSONS');
    return levelRequest(body, profile, lessons);
  },
  store: async ({ db, uid, answer }) => {
    await db.doc(learnerPath(uid)).update('levelSuggestion', { ...answer, at: FieldValue.serverTimestamp() });
  },
};

export const suggestLevel = modelCallable(suggestLevelDefinition);
