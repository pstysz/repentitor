import type Anthropic from '@anthropic-ai/sdk';
import { cleanStructuredLesson, lessonJsonSchema, toStructuredSchema } from '@repentitor/core/lesson/json-schema';
import { lessonShape } from '@repentitor/core/lesson/schema';
import type { CefrLevel } from '@repentitor/core/store/learner';
import { lessonDocSchema } from '@repentitor/core/store/lesson';
import type { Report } from '@repentitor/core/store/report';
import { type Word, wordSchema } from '@repentitor/core/store/words';
import { z } from 'zod';
import type { ModelCall } from '../client.ts';
import { parameterCell } from '../models.ts';

type Entry = Record<string, unknown>;

const answerEntry = z.looseObject({ id: z.string() });

const wordPatch = wordSchema.pick({ en: true, example: true, note: true, accept: true });

export const reportAnswerSchema = z.strictObject({
  outcome: z.enum(['fix', 'no-change', 'needs-code']),
  note: z.string(),
  diagnosis: z.string(),
  items: z.array(answerEntry),
  exercises: z.array(answerEntry),
  word: wordPatch.nullable(),
});

export type ReportAnswer = z.infer<typeof reportAnswerSchema>;

const answerJsonSchema = toStructuredSchema(reportAnswerSchema);
const lessonProperties = lessonJsonSchema.properties as Record<string, unknown>;

export const reportJsonSchema = {
  ...answerJsonSchema,
  properties: { ...answerJsonSchema.properties, items: lessonProperties.items, exercises: lessonProperties.exercises },
} as typeof answerJsonSchema;

const snapshotRow = 'Report snapshot cap';
const entryCapRow = 'Patch entry cap';
const failureLimitRow = 'Report failure limit';

const readRow = (markdown: string, name: string, pattern: RegExp): number => {
  const found = pattern.exec(parameterCell(markdown, name))?.[1];
  if (found === undefined) throw new Error(`cannot read the "${name}" row`);
  return Number(found.replaceAll(',', ''));
};

export const snapshotCap = (markdown: string): number => readRow(markdown, snapshotRow, /^([\d,]+) UTF-16 units/);

export const patchEntryCap = (markdown: string): number => readRow(markdown, entryCapRow, /^at most (\d+) replaced entries/);

export const reportFailureLimit = (markdown: string): number => readRow(markdown, failureLimitRow, /^(\d+) paid failed/);

export const reportIssueCap = (markdown: string): number => readRow(markdown, 'Report issues per day', /^at most (\d+) new issues/);

export const reportIssueWindowDays = (markdown: string): number => readRow(markdown, 'Report issue link window', /^(\d+) days/);

const retryTimeRow = 'Report retry time';

export const reportRetrySchedule = (markdown: string): string => {
  const found = /^daily at (\d{2}):(\d{2}) UTC$/.exec(parameterCell(markdown, retryTimeRow));
  if (found === null) throw new Error(`cannot read the "${retryTimeRow}" row`);
  return `${Number(found[2])} ${Number(found[1])} * * *`;
};

export type ReportInput = {
  profile: { nativeLanguage: string; level: CefrLevel };
  report: Pick<Report, 'key' | 'reason' | 'comment' | 'userAnswer' | 'verdict' | 'snapshot'>;
  content: { lesson: Record<string, unknown> } | { word: Word };
};

const text = (value: string): Anthropic.TextBlockParam => ({ type: 'text', text: value });

const contentKeys = Object.keys(lessonShape.shape);

const lessonContent = (doc: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(contentKeys.map((key) => [key, doc[key]]).filter(([, value]) => value !== undefined));

export const reportRequest = (prompt: string, { profile, report, content }: ReportInput, cap: number): Pick<ModelCall, 'system' | 'messages'> => {
  const { key, reason, comment, userAnswer, verdict, snapshot } = report;
  const sent = { reason, comment, userAnswer, verdict, snapshot: snapshot !== null && JSON.stringify(snapshot).length > cap ? null : snapshot };
  return {
    system: [text(prompt), text(JSON.stringify({ nativeLanguage: profile.nativeLanguage, level: profile.level }))],
    messages: [
      {
        role: 'user',
        content: [
          text(`Report:\n${JSON.stringify(sent)}`),
          text(`Target:\n${JSON.stringify({ key })}`),
          text(
            'lesson' in content ? `Lesson JSON:\n${JSON.stringify(lessonContent(content.lesson))}` : `Word JSON:\n${JSON.stringify(content.word)}`,
          ),
        ],
      },
    ],
  };
};

export type ApplyFailure = { kind: 'schema'; paths: string[] };

export type LessonApply = { kind: 'ok'; items: Entry[]; exercises: Entry[]; changed: string[] } | ApplyFailure;

const LISTS = {
  items: { tag: 'kind', kept: ['id', 'kind', 'strictPunct', 'strictSpelling'] },
  exercises: { tag: 'type', kept: ['id', 'type', 'itemId', 'strictSpelling'] },
} as const;

type ListName = keyof typeof LISTS;

const LIST_NAMES = Object.keys(LISTS) as ListName[];

const isRecord = (value: unknown): value is Entry => typeof value === 'object' && value !== null && !Array.isArray(value);

const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, entry: unknown) =>
    isRecord(entry) ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => (a < b ? -1 : 1))) : entry,
  );

const failure = (paths: string[]): ApplyFailure => ({ kind: 'schema', paths });

const cleaned = (name: ListName, entry: Entry): Entry => (cleanStructuredLesson({ [name]: [entry] }) as Record<ListName, [Entry]>)[name][0];

const replacement = (name: ListName, entry: Entry, old: Entry): Entry => {
  const { tag, kept } = LISTS[name];
  const rest = Object.entries(cleaned(name, { ...entry, [tag]: old[tag] })).filter(
    ([key, value]) => !(kept as readonly string[]).includes(key) && !(key === 'strictPunct' && value === false && !Object.hasOwn(old, key)),
  );
  const restored = kept.filter((key) => Object.hasOwn(old, key)).map((key) => [key, old[key]]);
  return Object.fromEntries([...rest, ...restored]);
};

const listOf = (doc: Entry, name: ListName): Entry[] => (Array.isArray(doc[name]) ? (doc[name] as Entry[]) : []);

export const applyLessonPatch = (doc: Record<string, unknown>, answer: Pick<ReportAnswer, 'items' | 'exercises'>, entryCap: number): LessonApply => {
  if (answer.items.length + answer.exercises.length > entryCap) return failure(LIST_NAMES);
  const stored = { items: listOf(doc, 'items'), exercises: listOf(doc, 'exercises') };
  const unknown = LIST_NAMES.flatMap((name) =>
    answer[name].flatMap((entry, index) =>
      answer[name].findIndex((other) => other.id === entry.id) === index && stored[name].some((old) => old.id === entry.id)
        ? []
        : [`${name}.${index}.id`],
    ),
  );
  if (unknown.length > 0) return failure(unknown);
  const next = { items: [...stored.items], exercises: [...stored.exercises] };
  const changed: string[] = [];
  for (const name of LIST_NAMES) {
    for (const entry of answer[name]) {
      const index = stored[name].findIndex((old) => old.id === entry.id);
      const old = stored[name][index] as Entry;
      const rebuilt = replacement(name, entry, old);
      if (canonical(rebuilt) === canonical(cleaned(name, old))) continue;
      next[name][index] = rebuilt;
      changed.push(entry.id);
    }
  }
  if (changed.length === 0) return failure(LIST_NAMES);
  const checked = lessonDocSchema.safeParse({ ...doc, ...next });
  if (!checked.success) return failure(checked.error.issues.map((issue) => issue.path.join('.')));
  return { kind: 'ok', ...next, changed };
};

export type WordFields = NonNullable<ReportAnswer['word']>;

export type WordApply = { kind: 'ok'; fields: WordFields } | ApplyFailure;

const WORD_FIELDS = ['en', 'example', 'note', 'accept'] as const;

export const applyWordPatch = (stored: unknown, patch: ReportAnswer['word']): WordApply => {
  if (patch === null) return failure(['word']);
  const old = isRecord(stored) ? stored : {};
  const fields: WordFields = { en: patch.en, example: patch.example, note: patch.note, accept: patch.accept };
  if (canonical(fields) === canonical(Object.fromEntries(WORD_FIELDS.map((key) => [key, old[key]])))) return failure(['word']);
  const checked = wordSchema.safeParse({ ...old, ...fields });
  if (!checked.success) return failure(checked.error.issues.map((issue) => issue.path.join('.')));
  return { kind: 'ok', fields };
};

export const blocksPatch = (source: Record<string, unknown>, lessonId: string): boolean => {
  if (source.lease !== undefined && source.lease !== null) return true;
  const { batch } = source;
  return isRecord(batch) && isRecord(batch.sections) && Object.hasOwn(batch.sections, lessonId);
};
