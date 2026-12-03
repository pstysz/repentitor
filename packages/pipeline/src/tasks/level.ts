import type Anthropic from '@anthropic-ai/sdk';
import { toStructuredSchema } from '@repentitor/core/lesson/json-schema';
import { lessonShape } from '@repentitor/core/lesson/schema';
import { type CefrLevel, cefrLevel } from '@repentitor/core/store/learner';
import { z } from 'zod';
import type { ModelCall } from '../client.ts';
import { parameterCell } from '../models.ts';

export const levelSuggestionSchema = z.strictObject({ level: cefrLevel, reason: z.string() });

export type LevelSuggestion = z.infer<typeof levelSuggestionSchema>;

export const levelJsonSchema = toStructuredSchema(levelSuggestionSchema);

export const levelInputSchema = z.strictObject({});

export type LevelInput = z.infer<typeof levelInputSchema>;

const inputRow = 'Level suggestion input';
const inputPattern = /^the (\d+) most recent lessons/;

export const levelInputLessons = (markdown: string): number => {
  const found = inputPattern.exec(parameterCell(markdown, inputRow))?.[1];
  if (found === undefined) throw new Error(`cannot read the "${inputRow}" row`);
  return Number(found);
};

export type LevelLesson = { order: number; kind: 'lesson' | 'homework'; deletedAt?: unknown } & Record<string, unknown>;

const contentKeys = Object.keys(lessonShape.shape);

const content = (doc: LevelLesson): Record<string, unknown> =>
  Object.fromEntries(contentKeys.map((key) => [key, doc[key]]).filter(([, value]) => value !== undefined));

export const pickLevelLessons = (docs: readonly LevelLesson[], count: number): { lessons: Record<string, unknown>[]; complete: boolean } => {
  const kept: LevelLesson[] = [];
  let lessons = 0;
  for (const doc of docs) {
    if (doc.deletedAt !== undefined) continue;
    kept.push(doc);
    if (doc.kind === 'lesson') lessons += 1;
    if (lessons === count) return { lessons: kept.reverse().map(content), complete: true };
  }
  return { lessons: kept.reverse().map(content), complete: false };
};

const text = (value: string): Anthropic.TextBlockParam => ({ type: 'text', text: value });

export const levelRequest = (
  prompt: string,
  profile: { nativeLanguage: string; level: CefrLevel },
  lessons: readonly Record<string, unknown>[],
): Pick<ModelCall, 'system' | 'messages'> => ({
  system: [text(prompt), text(JSON.stringify(profile))],
  messages: [{ role: 'user', content: lessons.map((lesson) => text(`Lesson JSON:\n${JSON.stringify(lesson)}`)) }],
});
