import { z } from 'zod';
import { ENTRY_ID, LESSON_ID } from '../entry/key.ts';

const source = z.enum(['tutor', 'homework', 'claude']);
const strings = z.array(z.string());
const flags = { strictPunct: z.boolean().exactOptional(), strictSpelling: z.boolean().exactOptional() };

const vocab = z.strictObject({
  id: z.string().regex(ENTRY_ID),
  kind: z.literal('vocab'),
  native: z.string(),
  en: z.string(),
  accept: strings,
  alt: strings,
  context: z.string(),
  note: z.string(),
  tags: strings,
  source,
  ...flags,
});

const correction = z.strictObject({
  id: z.string().regex(ENTRY_ID),
  kind: z.literal('correction'),
  native: z.string(),
  full: z.string(),
  answer: z.string(),
  accept: strings,
  alt: strings,
  note: z.string(),
  tags: strings,
  source,
  cloze: z.string().exactOptional(),
  wrong: z.string().exactOptional(),
  context: z.string().exactOptional(),
  ...flags,
});

const grammar = z.strictObject({
  id: z.string(),
  title: z.string(),
  rule: z.string(),
  examples: z.array(z.strictObject({ en: z.string(), ok: z.boolean() })),
  source,
});

const exerciseBase = {
  id: z.string().regex(ENTRY_ID),
  prompt: z.string(),
  explain: z.string(),
  itemId: z.string().exactOptional(),
  strictPunct: z.boolean().exactOptional(),
  strictSpelling: z.boolean().exactOptional(),
};

const exercise = z.discriminatedUnion('type', [
  z.strictObject({
    ...exerciseBase,
    type: z.enum(['gap', 'fix']),
    sentence: z.string(),
    answer: z.string(),
    accept: strings,
    alt: strings,
  }),
  z.strictObject({
    ...exerciseBase,
    type: z.literal('choice'),
    sentence: z.string(),
    options: strings,
    answer: z.string(),
    accept: strings.exactOptional(),
    alt: strings.exactOptional(),
  }),
  z.strictObject({
    ...exerciseBase,
    type: z.literal('translate'),
    native: z.string(),
    answer: z.string(),
    accept: strings,
    alt: strings.exactOptional(),
  }),
]);

export const lessonShape = z.strictObject({
  schemaVersion: z.literal(1),
  id: z.string(),
  kind: z.enum(['lesson', 'homework']),
  number: z.int(),
  title: z.string(),
  topic: z.string(),
  date: z.string(),
  dateApprox: z.boolean(),
  order: z.number(),
  items: z.array(z.discriminatedUnion('kind', [vocab, correction])),
  grammar: z.array(grammar),
  exercises: z.array(exercise),
});

type Shape = z.infer<typeof lessonShape>;
type Problem = { path: (string | number)[]; message: string };

const MAX_BYTES = 100_000;
const MIN_LENGTH = new Map([
  ['accept', 1],
  ['options', 2],
  ['examples', 1],
]);

const walkValues = (value: unknown, path: Problem['path']): Problem[] => {
  if (typeof value === 'string') {
    return value === '' && path.at(-1) !== 'note' ? [{ path, message: 'must not be empty' }] : [];
  }
  if (Array.isArray(value)) {
    const min = MIN_LENGTH.get(String(path.at(-1))) ?? 0;
    const short: Problem[] = value.length < min ? [{ path, message: `needs at least ${min} entries` }] : [];
    return short.concat(value.flatMap((entry, index) => walkValues(entry, [...path, index])));
  }
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value).flatMap(([key, entry]) => walkValues(entry, [...path, key]));
  }
  return [];
};

const isCalendarDate = (date: string): boolean => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (match === null) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const parsed = new Date(0);
  parsed.setUTCFullYear(year, month - 1, day);
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
};

const idProblem = (lesson: Shape): string | null => {
  if (!LESSON_ID.test(lesson.id)) return `must match ${LESSON_ID.source}`;
  if (lesson.id[0] !== (lesson.kind === 'lesson' ? 'L' : 'H')) return 'letter must match kind';
  return lesson.id.slice(1) === String(lesson.number).padStart(2, '0') ? null : 'digits must equal number, zero-padded to 2 digits';
};

const headerProblems = (lesson: Shape): Problem[] => {
  const problems: Problem[] = [];
  const id = idProblem(lesson);
  if (id !== null) problems.push({ path: ['id'], message: id });
  if (!isCalendarDate(lesson.date)) problems.push({ path: ['date'], message: 'must be a calendar date YYYY-MM-DD' });
  if (lesson.order <= 0) problems.push({ path: ['order'], message: 'must be above 0' });
  return problems;
};

const duplicateIds = (list: readonly { id: string }[], key: string): Problem[] => {
  const seen = new Set<string>();
  return list.flatMap(({ id }, index) => {
    const repeated = seen.has(id);
    seen.add(id);
    return repeated ? [{ path: [key, index, 'id'], message: 'must be unique' }] : [];
  });
};

const correctionProblems = (lesson: Shape): Problem[] =>
  lesson.items.flatMap((item, index) => {
    if (item.kind !== 'correction') return [];
    const path = ['items', index];
    const problems: Problem[] = [];
    if ((item.cloze === undefined) === (item.wrong === undefined)) {
      problems.push({ path, message: 'needs exactly one of cloze and wrong' });
    }
    if (item.cloze !== undefined && !item.cloze.includes('___')) problems.push({ path, message: 'cloze must contain ___' });
    return problems;
  });

const exerciseProblems = (lesson: Shape): Problem[] => {
  const itemIds = new Set(lesson.items.map((item) => item.id));
  return lesson.exercises.flatMap((entry, index) => {
    const problems: Problem[] = [];
    if (entry.itemId !== undefined && !itemIds.has(entry.itemId)) {
      problems.push({ path: ['exercises', index, 'itemId'], message: 'must name an item of the lesson' });
    }
    if (entry.type === 'choice' && !entry.options.includes(entry.answer)) {
      problems.push({ path: ['exercises', index, 'answer'], message: 'must be one of the options' });
    }
    if (entry.type === 'gap' && !entry.sentence.includes('___')) {
      problems.push({ path: ['exercises', index, 'sentence'], message: 'must contain ___' });
    }
    return problems;
  });
};

const sizeProblems = (lesson: Shape): Problem[] =>
  new TextEncoder().encode(JSON.stringify(lesson)).length < MAX_BYTES ? [] : [{ path: [], message: `must be under ${MAX_BYTES} bytes` }];

export const lessonSchema = lessonShape.superRefine((lesson, ctx) => {
  const problems = [
    ...walkValues(lesson, []),
    ...headerProblems(lesson),
    ...duplicateIds(lesson.items, 'items'),
    ...duplicateIds(lesson.grammar, 'grammar'),
    ...duplicateIds(lesson.exercises, 'exercises'),
    ...correctionProblems(lesson),
    ...exerciseProblems(lesson),
    ...sizeProblems(lesson),
  ];
  for (const problem of problems) ctx.addIssue({ code: 'custom', ...problem });
});

export type Lesson = z.infer<typeof lessonSchema>;
