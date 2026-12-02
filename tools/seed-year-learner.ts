import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { exerciseKey, itemKey, ownKey } from '@repentitor/core/entry/key';
import { mulberry32 } from '@repentitor/core/hint/ladder';
import type { Lesson } from '@repentitor/core/lesson/schema';
import { ratingOf } from '@repentitor/core/srs/outcome';
import { DAY } from '@repentitor/core/srs/time';
import { dayKey } from '@repentitor/core/stats/flush';
import { lessonDocSchema } from '@repentitor/core/store/lesson';
import { learnerPath, lessonPath, progressPath, reviewLogPath, statsMonthPath, wordPagePath } from '@repentitor/core/store/paths';
import { progressSchema } from '@repentitor/core/store/progress';
import { reviewLogDaySchema } from '@repentitor/core/store/review-log';
import { statsMonthSchema } from '@repentitor/core/store/stats';
import { wordPageSchema } from '@repentitor/core/store/words';
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, type Firestore, getFirestore } from 'firebase-admin/firestore';
import { readSeedLessons } from './seed-content.ts';

const USAGE = 'usage: node tools/seed-year-learner.ts --uid <uid>';
const PROJECT_ID = 'demo-repentitor';
const TIME_ZONE = 'Europe/Berlin';
const SEED = 20251201;
const FIRST_DAY = Date.UTC(2025, 11, 1, 10);
const LAST_DAY = FIRST_DAY + 364 * DAY;
const CALENDAR = Array.from({ length: 365 }, (_, index) => dayKey(FIRST_DAY + index * DAY, TIME_ZONE));
const RECORDS_PER_DAY = 150;
const OWN_WORDS = 200;
const GENERATED_FROM = 2;
const GENERATED_TO = 99;
const VOCAB_ITEMS = 15;
const CORRECTION_ITEMS = 10;
const EXERCISES = 20;
const GRAMMAR_NOTES = 3;
const NOTE_CHARS = 190;
const RULE_CHARS = 420;
const EXPLANATION_CHARS = 1400;
const OUTCOMES = [
  ...Array<'correct'>(70).fill('correct'),
  ...Array<'alt'>(3).fill('alt'),
  ...Array<'typo'>(8).fill('typo'),
  ...Array<'initials'>(2).fill('initials'),
  ...Array<'hint'>(5).fill('hint'),
  ...Array<'wrong'>(10).fill('wrong'),
  ...Array<'skip'>(2).fill('skip'),
] as const;
const WORDS = [
  'after',
  'always',
  'before',
  'carry',
  'during',
  'every',
  'forget',
  'garden',
  'happen',
  'inside',
  'journey',
  'kitchen',
  'listen',
  'market',
  'notice',
  'office',
];
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

export const YEAR_LEARNER = { lessons: 100, wordPages: 12, trainingDays: 250 };

type Data = Record<string, unknown>;
type Doc = { path: string; data: Data };

interface Deps {
  env: { FIRESTORE_EMULATOR_HOST?: string };
  db(projectId: string): Firestore;
  log(line: string): void;
}

const pad2 = (value: number): string => String(value).padStart(2, '0');

const checked = (schema: { parse(value: unknown): unknown }, path: string, data: Data): Doc => {
  schema.parse(data);
  return { path, data };
};

const generator = () => {
  const random = mulberry32(SEED);
  const int = (min: number, max: number): number => min + Math.floor(random() * (max - min + 1));
  const pick = <T>(list: readonly T[]): T => list[int(0, list.length - 1)] as T;
  const text = (chars: number): string => {
    const words: string[] = [];
    let length = 0;
    while (length < chars) {
      const word = pick(WORDS);
      words.push(word);
      length += word.length + 1;
    }
    return `${words.join(' ')}.`;
  };
  const id = (length: number): string => Array.from({ length }, () => pick([...ALPHABET])).join('');
  const entryState = (): Data => {
    const reviewedAt = LAST_DAY - int(0, 60) * DAY;
    return {
      state: 2,
      scheduleStatus: 'review',
      stability: Math.round(random() * 600_000) / 10_000,
      stabilityFast: Math.round(random() * 400_000) / 10_000,
      difficulty: Math.round((1 + random() * 9) * 10_000) / 10_000,
      dueAt: reviewedAt + int(1, 90) * DAY,
      lastReviewAt: reviewedAt,
      reps: int(1, 25),
      lapses: int(0, 4),
      scheduledDays: int(1, 90),
      learningStep: 0,
      v: 1,
      recent: Array.from({ length: int(3, 8) }, (_, index) => ({
        t: reviewedAt - (8 - index) * DAY,
        o: pick(['correct', 'correct', 'alt', 'typo', 'wrong']),
      })),
      hard: null,
    };
  };
  return { random, int, pick, text, id, entryState };
};

type Generator = ReturnType<typeof generator>;

const generateLesson = ({ pick, text }: Generator, number: number): Lesson => {
  const lessonId = `L${pad2(number)}`;
  const word = (index: number): string => `${pick(WORDS)}${index}`;
  const vocab = Array.from({ length: VOCAB_ITEMS }, (_, index) => {
    const en = word(index);
    return {
      id: `${lessonId}-v${pad2(index + 1)}`,
      kind: 'vocab' as const,
      native: `NATIVE: ${en}`,
      en,
      accept: [en],
      alt: [],
      context: `I ${en} every day.`,
      note: text(NOTE_CHARS),
      tags: ['vocab'],
      source: 'tutor' as const,
    };
  });
  const corrections = Array.from({ length: CORRECTION_ITEMS }, (_, index) => {
    const answer = word(index);
    return {
      id: `${lessonId}-c${pad2(index + 1)}`,
      kind: 'correction' as const,
      native: `NATIVE: She ${answer} in an office.`,
      cloze: `She ___ in an office ${index}.`,
      answer,
      full: `She ${answer} in an office ${index}.`,
      accept: [answer],
      alt: [],
      context: `She ${answer} in an office ${index}.`,
      note: text(NOTE_CHARS),
      tags: ['grammar'],
      source: 'tutor' as const,
    };
  });
  const exercises = Array.from({ length: EXERCISES }, (_, index) => {
    const base = {
      id: `${lessonId}-e${pad2(index + 1)}`,
      prompt: 'Complete the task.',
      explain: text(NOTE_CHARS),
      accept: [`answer ${index}`],
      alt: [],
    };
    const answer = `answer ${index}`;
    switch (index % 4) {
      case 0:
        return {
          ...base,
          type: 'gap' as const,
          sentence: `He ___ coffee ${index}.`,
          answer,
          itemId: `${lessonId}-c${pad2((index % CORRECTION_ITEMS) + 1)}`,
        };
      case 1:
        return {
          ...base,
          type: 'choice' as const,
          sentence: `My sister ___ near the station ${index}.`,
          options: [answer, `other ${index}`],
          answer,
        };
      case 2:
        return { ...base, type: 'fix' as const, sentence: `She go to work ${index}.`, answer };
      default:
        return {
          ...base,
          type: 'translate' as const,
          native: `NATIVE: I wake up at seven ${index}.`,
          answer,
          itemId: `${lessonId}-v${pad2((index % VOCAB_ITEMS) + 1)}`,
        };
    }
  });
  return {
    schemaVersion: 1,
    id: lessonId,
    kind: 'lesson',
    number,
    title: `Lesson ${number}`,
    topic: text(40),
    date: CALENDAR[Math.floor(((number - 1) * CALENDAR.length) / 100)] as string,
    dateApprox: false,
    order: number,
    items: [...vocab, ...corrections],
    grammar: Array.from({ length: GRAMMAR_NOTES }, (_, index) => ({
      id: `${lessonId}-g${pad2(index + 1)}`,
      title: `Rule ${index + 1}`,
      rule: text(RULE_CHARS),
      examples: [
        { en: 'He plays tennis.', ok: true },
        { en: 'He play tennis.', ok: false },
      ],
      source: 'tutor' as const,
    })),
    exercises,
  };
};

const entriesOf = (lesson: Lesson, entryState: () => Data) => ({
  items: Object.fromEntries(lesson.items.map((item) => [item.id, entryState()])),
  exercises: Object.fromEntries(lesson.exercises.map((exercise) => [exercise.id, entryState()])),
});

const keysOf = (lesson: Lesson): string[] => [
  ...lesson.items.map((item) => itemKey(lesson.id, item.id)),
  ...lesson.exercises.map((exercise) => exerciseKey(lesson.id, exercise.id)),
];

export function yearLearnerDocs(uid: string): Doc[] {
  const gen = generator();
  const serverTime = FieldValue.serverTimestamp();
  const generated = Array.from({ length: GENERATED_TO - GENERATED_FROM + 1 }, (_, index) => generateLesson(gen, GENERATED_FROM + index));
  const lessons = [...readSeedLessons(), ...generated];
  const docs: Doc[] = generated.map((lesson) => checked(lessonDocSchema, lessonPath(uid, lesson.id), { ...lesson, updatedAt: serverTime }));
  for (const lesson of lessons) {
    docs.push(
      checked(progressSchema, progressPath(uid, lesson.id), { schemaVersion: 1, updatedAt: serverTime, ...entriesOf(lesson, gen.entryState) }),
    );
  }

  const months = [...new Set(CALENDAR.map((day) => day.slice(0, 7)))];
  const wordKeys: string[] = [];
  let wordNumber = 0;
  months.forEach((month, index) => {
    const count = Math.floor(OWN_WORDS / months.length) + (index < OWN_WORDS % months.length ? 1 : 0);
    const ids = Array.from({ length: count }, () => `w${String(++wordNumber).padStart(3, '0')}`);
    wordKeys.push(...ids.map(ownKey));
    const added = Date.parse(`${month}-15T10:00:00Z`);
    const data = {
      schemaVersion: 1,
      updatedAt: serverTime,
      words: Object.fromEntries(
        ids.map((id) => {
          const en = `${gen.pick(WORDS)} ${id}`;
          return [id, { native: `NATIVE: ${en}`, en, example: `I ${en} every day.`, note: gen.text(60), accept: [en], at: added }];
        }),
      ),
      items: Object.fromEntries(ids.map((id) => [id, gen.entryState()])),
      explanations: Object.fromEntries(ids.map((id) => [id, { text: gen.text(EXPLANATION_CHARS) }])),
    };
    docs.push(checked(wordPageSchema, wordPagePath(uid, month), data));
  });

  const order = CALENDAR.map((_, index) => index);
  for (let index = order.length - 1; index > 0; index--) {
    const other = gen.int(0, index);
    [order[index], order[other]] = [order[other] as number, order[index] as number];
  }
  const trainingDays = order
    .slice(0, YEAR_LEARNER.trainingDays)
    .sort((a, b) => a - b)
    .map((index) => CALENDAR[index] as string);
  const entryKeys = [...lessons.flatMap(keysOf), ...wordKeys];
  const statsDays = new Map<string, Data[]>();
  for (const day of trainingDays) {
    const start = Date.parse(`${day}T09:00:00Z`);
    const records = Array.from({ length: RECORDS_PER_DAY }, (_, index) => {
      const o = gen.pick(OUTCOMES);
      return [
        gen.id(16),
        { k: gen.pick(entryKeys), t: start + index * 10_000, g: o === 'skip' ? null : ratingOf(o), o, ms: gen.int(1500, 9500), fix: null },
      ] as const;
    });
    docs.push(checked(reviewLogDaySchema, reviewLogPath(uid, day), { schemaVersion: 1, r: Object.fromEntries(records) }));
    const outcomes = records.map(([, record]) => record.o);
    const count = (...of: string[]): number => outcomes.filter((o) => of.includes(o)).length;
    const month = statsDays.get(day.slice(0, 7)) ?? [];
    month.push({
      day,
      n: RECORDS_PER_DAY - count('skip'),
      ok: count('correct', 'alt'),
      typo: count('typo', 'initials', 'hint'),
      wrong: count('wrong'),
      hint: count('hint', 'initials'),
      ms: records.reduce((sum, [, record]) => sum + record.ms, 0),
      skip: count('skip'),
    });
    statsDays.set(day.slice(0, 7), month);
  }
  for (const [month, days] of statsDays) {
    const data = {
      schemaVersion: 1,
      activeDays: days.map(({ day }) => day),
      days: Object.fromEntries(days.map(({ day, ...counters }) => [(day as string).slice(8), counters])),
    };
    docs.push(checked(statsMonthSchema, statsMonthPath(uid, month), data));
  }
  return docs;
}

function parse(argv: string[]) {
  try {
    return parseArgs({ args: argv, allowPositionals: true, strict: true, options: { uid: { type: 'string' } } });
  } catch {
    return undefined;
  }
}

async function readBack(db: Firestore, uid: string): Promise<typeof YEAR_LEARNER> {
  const count = async (name: string): Promise<number> =>
    (
      await db
        .collection(`${learnerPath(uid)}/${name}`)
        .count()
        .get()
    ).data().count;
  const stats = await db.collection(`${learnerPath(uid)}/stats`).get();
  const trainingDays = stats.docs.reduce((sum, doc) => sum + ((doc.data().activeDays as string[] | undefined) ?? []).length, 0);
  return { lessons: await count('lessons'), wordPages: await count('words'), trainingDays };
}

export async function main(argv: string[], deps: Deps): Promise<number> {
  const parsed = parse(argv);
  const uid = parsed?.values.uid;
  if (parsed === undefined || typeof uid !== 'string' || uid === '' || parsed.positionals.length > 0) {
    deps.log(USAGE);
    return 2;
  }
  if (deps.env.FIRESTORE_EMULATOR_HOST === undefined || deps.env.FIRESTORE_EMULATOR_HOST === '') {
    deps.log('refused: FIRESTORE_EMULATOR_HOST is not set');
    return 1;
  }
  try {
    const docs = yearLearnerDocs(uid);
    const db = deps.db(PROJECT_ID);
    const writer = db.bulkWriter();
    const writes = Promise.all(docs.map(({ path, data }) => writer.set(db.doc(path), data)));
    await writer.close();
    await writes;
    const found = await readBack(db, uid);
    for (const name of ['lessons', 'wordPages', 'trainingDays'] as const) {
      if (found[name] !== YEAR_LEARNER[name]) throw new Error(`${name} ${found[name]}, expected ${YEAR_LEARNER[name]}`);
    }
    const bytes = docs.reduce((sum, { data }) => sum + new TextEncoder().encode(JSON.stringify(data)).length, 0);
    deps.log(`year learner: lessons ${found.lessons}, word pages ${found.wordPages}, training days ${found.trainingDays}, bytes ${bytes}`);
    return 0;
  } catch (error) {
    deps.log(`failed: ${error instanceof Error ? error.message : 'unknown'}`);
    return 3;
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2), {
    env: process.env,
    db: (projectId) => getFirestore(initializeApp({ projectId })),
    log: console.log,
  });
}
