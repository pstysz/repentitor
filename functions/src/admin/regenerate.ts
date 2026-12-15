import { type RegenerateLessonsInput, type RegenerateLessonsResult, regenerateLessonsInput } from '@repentitor/core/platform/admin-actions';
import { learnerPath, platformConfigPath, sourcePath } from '@repentitor/core/store/paths';
import { modelSettingsOf } from '@repentitor/core/store/platform-config';
import { maxCost } from '@repentitor/pipeline/cost';
import { parameterCell, parsePipelineSettings } from '@repentitor/pipeline/models';
import type { ModelPrices } from '@repentitor/pipeline/prices';
import { loadPrompt } from '@repentitor/pipeline/request';
import type { SectionState } from '@repentitor/pipeline/run';
import { FieldValue } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import parameters from '../../../docs/parameters.md?raw';
import prompt from '../../../packages/pipeline/prompts/lesson.md?raw';
import { holds } from '../sync/write.ts';
import { type AdminActionDefinition, adminAction } from './action.ts';

type LessonFacts = { id: string; order: number; promptVersion?: unknown; deletedAt?: unknown };
type SourceSections = { id: string; sections: Readonly<Record<string, SectionState>> };
type Marked = { id: string; sourceId: string };

export const promptTokensOf = (markdown: string): number => {
  const found = /^about (\d+)k input/.exec(parameterCell(markdown, 'Lesson section with previous JSON'))?.[1];
  if (found === undefined) throw new Error('docs/parameters.md "Lesson section with previous JSON" row does not parse');
  return Number(found) * 1000;
};

export const reservationOf = (marked: number, prices: ModelPrices, promptTokens: number, maxTokens: number, batchFactor: number): number =>
  marked * maxCost(prices, promptTokens, maxTokens, batchFactor);

export const selectRegeneration = ({
  lessons,
  sources,
  version,
  size,
}: {
  lessons: readonly LessonFacts[];
  sources: readonly SourceSections[];
  version: number;
  size: number;
}): { below: number; marked: Marked[] } => {
  const eligible = lessons
    .filter(({ promptVersion, deletedAt }) => deletedAt === undefined && (typeof promptVersion !== 'number' || promptVersion < version))
    .flatMap(({ id, order }) => {
      const source = sources.find(({ sections }) => holds(sections[id]));
      return source === undefined ? [] : [{ id, order, sourceId: source.id }];
    })
    .toSorted((a, b) => b.order - a.order || a.id.localeCompare(b.id));
  return { below: eligible.length, marked: eligible.slice(0, size).map(({ id, sourceId }) => ({ id, sourceId })) };
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const settings = parsePipelineSettings(parameters);
const PROMPT_TOKENS = promptTokensOf(parameters);
const PROMPT_VERSION = loadPrompt(prompt).version;

const precondition = (code: string): HttpsError => new HttpsError('failed-precondition', code);

const modelSettingsOrRefuse = (data: unknown): ReturnType<typeof modelSettingsOf> => {
  try {
    return modelSettingsOf(data);
  } catch {
    throw precondition('NO_MODEL_SETTINGS');
  }
};

export const regenerateLessonsDefinition: AdminActionDefinition<RegenerateLessonsInput, RegenerateLessonsResult> = {
  name: 'regenerateLessons',
  input: regenerateLessonsInput,
  run: ({ db, input: { uid, dryRun }, audit }) =>
    db.runTransaction(async (tx) => {
      const [learner, config] = await tx.getAll(db.doc(learnerPath(uid)), db.doc(platformConfigPath()));
      if (learner?.exists !== true) throw new HttpsError('not-found', 'LEARNER_NOT_FOUND');
      const { limits, prices, batchFactor, taskClasses } = modelSettingsOrRefuse(config?.data());
      const size = limits.lessonRegeneration;
      const modelPrices = prices[taskClasses.lesson.model];
      if (size === undefined) throw precondition('NO_REGENERATION_SIZE');
      if (modelPrices === undefined) throw precondition('NO_MODEL_PRICES');
      const [lessonDocs, sourceDocs] = await Promise.all([
        tx.get(db.collection(`${learnerPath(uid)}/lessons`).select('order', 'promptVersion', 'deletedAt')),
        tx.get(db.collection(`${learnerPath(uid)}/sources`)),
      ]);
      const { below, marked } = selectRegeneration({
        lessons: lessonDocs.docs.map((doc) => ({
          id: doc.id,
          order: doc.get('order') as number,
          promptVersion: doc.get('promptVersion') as unknown,
          deletedAt: doc.get('deletedAt') as unknown,
        })),
        sources: sourceDocs.docs.map((doc) => {
          const sections: unknown = doc.get('sections');
          return { id: doc.id, sections: isRecord(sections) ? (sections as Record<string, SectionState>) : {} };
        }),
        version: PROMPT_VERSION,
        size,
      });
      const result = {
        below,
        marked: marked.length,
        reservation: reservationOf(marked.length, modelPrices, PROMPT_TOKENS, settings.maxTokens, batchFactor),
      };
      if (dryRun) return result;
      for (const sourceId of new Set(marked.map((entry) => entry.sourceId))) {
        const marks = marked.filter((entry) => entry.sourceId === sourceId).map(({ id }) => [`sections.${id}.regenerate`, true] as const);
        tx.update(db.doc(sourcePath(uid, sourceId)), { ...Object.fromEntries(marks), 'sync.regenerationDropped': FieldValue.delete() });
      }
      audit.inTransaction(tx, { subjectUid: uid, details: { below, marked: marked.length } });
      return result;
    }),
};

export const regenerateLessons = adminAction(regenerateLessonsDefinition);
