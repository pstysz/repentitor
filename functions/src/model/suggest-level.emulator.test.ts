import { learnerPath, lessonPath, platformConfigPath, platformUsagePath } from '@repentitor/core/store/paths';
import { type Limits, type ModelSettings, TASK_CLASSES } from '@repentitor/core/store/platform-config';
import type { MessagesApi } from '@repentitor/pipeline/client';
import { type LevelSuggestion, levelSuggestionSchema } from '@repentitor/pipeline/tasks/level';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import homeworkSeed from '../../../seed/H01.json' with { type: 'json' };
import lessonSeed from '../../../seed/L01.json' with { type: 'json' };
import { modelCall } from './call.ts';
import { suggestLevelDefinition } from './suggest-level.ts';

const LIMITS: Limits = {
  dailyRequests: 200,
  monthCost: 4,
  burstPerMinute: 10,
  weekOneCost: 1,
  weekOneDays: 7,
  learnerShare: 40,
  callTimeoutMs: 300_000,
};
const T = Date.parse('2026-11-30T10:15:20+01:00');
const CREATED = T - 86_400_000;
const UID = 'learner-1';
const MODEL = 'claude-haiku-5-5';
const PRICES = { input: 1, output: 5, cacheWrite5m: 1.25, cacheRead: 0.1 };
const USAGE = {
  input_tokens: 1000,
  output_tokens: 200,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 0,
  output_tokens_details: { thinking_tokens: 50 },
};
const SEEDED = Timestamp.fromMillis(1000);
const FIRST: LevelSuggestion = { level: 'B2', reason: 'The learner writes complex sentences.' };
const SECOND: LevelSuggestion = { level: 'C1', reason: 'The learner now corrects subtle errors.' };

let app: App;
let db: Firestore;

const settings = (): ModelSettings => ({
  prices: { [MODEL]: PRICES },
  batchFactor: 0.5,
  limits: LIMITS,
  taskClasses: Object.fromEntries(
    TASK_CLASSES.map((name) => [name, { model: MODEL, effort: 'low', maxTokens: 2048 }]),
  ) as ModelSettings['taskClasses'],
});

const setConfig = (serviceState: string) => db.doc(platformConfigPath()).set({ serviceState, ...settings() });

const message = (answer: unknown) => ({
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  content: [{ type: 'text', text: JSON.stringify(answer) }],
  stop_reason: 'end_turn',
  stop_details: null,
  usage: USAGE,
});

const harness = (...answers: unknown[]) => {
  const queue = [...answers];
  const countTokens = vi.fn(async (_params: unknown) => ({ input_tokens: 1234 }));
  const stream = vi.fn((_params: unknown, _options?: unknown) => {
    const answer = queue.shift() ?? FIRST;
    return { finalMessage: async () => message(answer), on: () => undefined, currentMessage: undefined };
  });
  const handler = modelCall(suggestLevelDefinition, {
    db,
    messages: () => ({ stream, countTokens }) as unknown as MessagesApi,
    allowlist: [MODEL],
    timeoutMs: 300_000,
    now: () => T,
    creationTime: async () => CREATED,
    write: () => undefined,
  });
  return { handler, countTokens, stream };
};

type Seed = { id: string; kind: 'lesson' | 'homework'; order: number; deleted?: boolean };

const seedLesson = ({ id, kind, order, deleted = false }: Seed) => {
  const base = structuredClone(kind === 'lesson' ? lessonSeed : homeworkSeed);
  return db.doc(lessonPath(UID, id)).set({
    ...base,
    id,
    kind,
    number: Number(id.slice(1)),
    title: id,
    order,
    updatedAt: SEEDED,
    ...(deleted ? { deletedAt: SEEDED } : {}),
  });
};

const seedAll = (seeds: readonly Seed[]) => Promise.all(seeds.map(seedLesson));

const lesson = (id: string, order: number): Seed => ({ id, kind: 'lesson', order });
const homework = (id: string, order: number): Seed => ({ id, kind: 'homework', order });

const PICK_CASE: Seed[] = [
  lesson('L07', 7),
  homework('H06', 6.5),
  lesson('L06', 6),
  lesson('L05', 5),
  homework('H04', 4.5),
  lesson('L04', 4),
  lesson('L03', 3),
  homework('H02', 2.5),
  lesson('L02', 2),
  lesson('L01', 1),
];

const sentLessons = (call: unknown): string[] => {
  const text = JSON.stringify(call);
  return [...text.matchAll(/Lesson JSON:\\n\{[\s\S]*?\\"id\\":\\"([LH]\d+)\\"/g)].map((found) => found[1] as string);
};

const read = async (path: string) => (await db.doc(path).get()).data();
const suggestedAt = (data: unknown): number => (data as { levelSuggestion: { at: Timestamp } }).levelSuggestion.at.toMillis();

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'suggest-level-callable');
  db = getFirestore(app);
});

afterAll(async () => {
  await db.doc(platformConfigPath()).delete();
  await deleteApp(app);
});

beforeEach(async () => {
  await db.recursiveDelete(db.collection('usage'));
  await db.recursiveDelete(db.doc(platformUsagePath()));
  await db.recursiveDelete(db.collection('learners'));
  await setConfig('normal');
  await db.doc(learnerPath(UID)).set({ nativeLanguage: 'pl', level: 'B1' });
  await seedAll([lesson('L01', 1), homework('H01', 1.5), lesson('L02', 2)]);
});

describe('the suggestLevel callable on the emulator', () => {
  test('returns a schema-valid answer', async () => {
    const answer = await harness(FIRST).handler(UID, {});
    expect(levelSuggestionSchema.safeParse(answer).success).toBe(true);
  });

  test('writes levelSuggestion, leaves level unchanged and a second call replaces it', async () => {
    const h = harness(FIRST, SECOND);
    await h.handler(UID, {});
    const first = await read(learnerPath(UID));
    expect(first).toEqual({ nativeLanguage: 'pl', level: 'B1', levelSuggestion: { ...FIRST, at: expect.any(Timestamp) } });
    await h.handler(UID, {});
    const second = await read(learnerPath(UID));
    expect(second).toEqual({ nativeLanguage: 'pl', level: 'B1', levelSuggestion: { ...SECOND, at: expect.any(Timestamp) } });
    expect(suggestedAt(second)).toBeGreaterThanOrEqual(suggestedAt(first));
  });

  test.each(['maintenance', 'hardStop'])('maintenance and hardStop refuse with unavailable: %s', async (state) => {
    await setConfig(state);
    const h = harness(FIRST);
    await expect(h.handler(UID, {})).rejects.toMatchObject({ code: 'unavailable' });
    expect(h.countTokens).not.toHaveBeenCalled();
    expect(h.stream).not.toHaveBeenCalled();
    expect(await read(learnerPath(UID))).toEqual({ nativeLanguage: 'pl', level: 'B1' });
  });

  test('a learner without a profile fails with failed-precondition NO_PROFILE', async () => {
    await db.doc(learnerPath(UID)).delete();
    const h = harness(FIRST);
    await expect(h.handler(UID, {})).rejects.toMatchObject({ code: 'failed-precondition', message: 'NO_PROFILE' });
    expect(h.stream).not.toHaveBeenCalled();
  });

  test.each([
    ['no lessons', []],
    [
      'only tombstones',
      [
        { ...lesson('L01', 1), deleted: true },
        { ...homework('H01', 1.5), deleted: true },
      ],
    ],
  ])('%s fail with failed-precondition NO_LESSONS', async (_name, seeds) => {
    await db.recursiveDelete(db.collection(`${learnerPath(UID)}/lessons`));
    await seedAll(seeds);
    const h = harness(FIRST);
    await expect(h.handler(UID, {})).rejects.toMatchObject({ code: 'failed-precondition', message: 'NO_LESSONS' });
    expect(h.stream).not.toHaveBeenCalled();
    expect((await db.doc(`usage/${UID}`).get()).exists).toBe(false);
  });

  test('an input with a field refuses with invalid-argument', async () => {
    const h = harness(FIRST);
    await expect(h.handler(UID, { a: 1 })).rejects.toMatchObject({ code: 'invalid-argument', message: 'INVALID_INPUT' });
    expect(h.stream).not.toHaveBeenCalled();
  });

  test('the ten documents of the pick case send 7 lessons, oldest first', async () => {
    await db.recursiveDelete(db.collection(`${learnerPath(UID)}/lessons`));
    await seedAll(PICK_CASE);
    const h = harness(FIRST);
    await h.handler(UID, {});
    expect(sentLessons(h.stream.mock.calls[0]?.[0])).toEqual(['L03', 'L04', 'H04', 'L05', 'L06', 'H06', 'L07']);
  });

  test('12 tombstones above 5 live lessons need a second page and send the 5 lessons', async () => {
    await db.recursiveDelete(db.collection(`${learnerPath(UID)}/lessons`));
    const tombstones = Array.from({ length: 12 }, (_, index) => ({ ...lesson(`L${50 + index}`, 50 + index), deleted: true }));
    await seedAll([...tombstones, lesson('L01', 1), lesson('L02', 2), lesson('L03', 3), lesson('L04', 4), lesson('L05', 5)]);
    const h = harness(FIRST);
    await h.handler(UID, {});
    expect(sentLessons(h.stream.mock.calls[0]?.[0])).toEqual(['L01', 'L02', 'L03', 'L04', 'L05']);
  });

  test('a homework-only learner gets one model call holding the homework', async () => {
    await db.recursiveDelete(db.collection(`${learnerPath(UID)}/lessons`));
    await seedAll([homework('H01', 1.5)]);
    const h = harness(FIRST);
    await h.handler(UID, {});
    expect(h.stream).toHaveBeenCalledTimes(1);
    expect(sentLessons(h.stream.mock.calls[0]?.[0])).toEqual(['H01']);
  });

  test('a model answer with level B3 fails with internal schema and stores nothing', async () => {
    const h = harness({ level: 'B3', reason: 'x' });
    await expect(h.handler(UID, {})).rejects.toMatchObject({ code: 'internal', message: 'schema' });
    expect(await read(learnerPath(UID))).toEqual({ nativeLanguage: 'pl', level: 'B1' });
  });
});
