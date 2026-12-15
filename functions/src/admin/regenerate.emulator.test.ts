import { learnerPath, platformConfigPath, sourcePath } from '@repentitor/core/store/paths';
import { type Limits, type ModelSettings, TASK_CLASSES } from '@repentitor/core/store/platform-config';
import { parsePipelineSettings } from '@repentitor/pipeline/models';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import parameters from '../../../docs/parameters.md?raw';
import type { AdminRequest } from './action.ts';
import { createAdminHandler } from './action.ts';
import { promptTokensOf, regenerateLessonsDefinition, reservationOf } from './regenerate.ts';

const PIPELINE = parsePipelineSettings(parameters);
const PRICES = { input: 2, output: 10, cacheWrite5m: 2.5, cacheRead: 0.2 };
const LIMITS: Limits = {
  dailyRequests: 200,
  monthCost: 4,
  burstPerMinute: 10,
  weekOneCost: 1,
  weekOneDays: 7,
  learnerShare: 40,
  callTimeoutMs: 300_000,
};
const settingsWith = (limits: Limits): ModelSettings => ({
  prices: { [PIPELINE.model]: PRICES },
  batchFactor: 0.5,
  limits,
  taskClasses: Object.fromEntries(
    TASK_CLASSES.map((name) => [name, { model: PIPELINE.model, effort: 'low', maxTokens: 2048 }]),
  ) as ModelSettings['taskClasses'],
});
const ADMIN_UID = 'regenerate-admin';
const UID = 'u-regenerate';
const KEY_A = 'a'.repeat(64);
const KEY_B = 'b'.repeat(64);
const CURRENT = 9999;
const held = { hash: 'h' };

const asAdmin = (data: unknown): AdminRequest => ({ auth: { uid: ADMIN_UID, token: { admin: true } }, data });

let app: App;
let db: Firestore;

const regenerate = (dryRun: boolean, uid = UID) => createAdminHandler(regenerateLessonsDefinition, { db })(asAdmin({ uid, dryRun }));
const entries = async (): Promise<Record<string, unknown>[]> => (await db.collection('auditLog').get()).docs.map((doc) => doc.data());
const sectionsOf = async (key: string): Promise<Record<string, Record<string, unknown>>> =>
  (await db.doc(sourcePath(UID, key)).get()).get('sections') as Record<string, Record<string, unknown>>;
const markedIn = async (key: string): Promise<string[]> =>
  Object.entries(await sectionsOf(key))
    .filter(([, state]) => state.regenerate === true)
    .map(([id]) => id)
    .toSorted();

const seedConfig = (limits: Limits = { ...LIMITS, lessonRegeneration: 10 }) => db.doc(platformConfigPath()).set(settingsWith(limits));
const seedLessons = async (lessons: Record<string, Record<string, unknown>>) => {
  await db.doc(learnerPath(UID)).set({ displayName: 'Anna' });
  for (const [id, fields] of Object.entries(lessons)) await db.doc(`${learnerPath(UID)}/lessons/${id}`).set(fields);
};
const seedSource = (key: string, sections: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  db.doc(sourcePath(UID, key)).set({ docId: `doc-${key.slice(0, 4)}`, sections, ...extra });

const seedNewest = async () => {
  await seedLessons({
    L10: { order: 10, promptVersion: 0 },
    L11: { order: 11, promptVersion: 0 },
    L12: { order: 12, promptVersion: 0 },
  });
  await seedSource(KEY_A, { L10: held, L11: held, L12: held });
};

const clean = async () => {
  await db.recursiveDelete(db.collection('learners'));
  await db.recursiveDelete(db.collection('auditLog'));
  await db.doc(platformConfigPath()).delete();
};

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'regenerate-lessons');
  db = getFirestore(app);
});

beforeEach(async () => {
  await clean();
  await seedConfig();
});

afterAll(async () => {
  await clean();
  await deleteApp(app);
});

describe('regenerateLessons', () => {
  test('marks only older lessons whose id a source holds', async () => {
    await seedLessons({
      L01: { order: 1, promptVersion: 0 },
      L02: { order: 2, promptVersion: CURRENT },
      L03: { order: 3, promptVersion: 0, deletedAt: Timestamp.now() },
      L04: { order: 4, promptVersion: 0 },
      L05: { order: 5, promptVersion: 0 },
      L06: { order: 6, promptVersion: 0 },
    });
    await seedSource(KEY_A, {
      L01: held,
      L02: held,
      L03: held,
      L05: { inOtherSource: true },
      L06: { hash: 'h', missing: true },
    });

    await expect(regenerate(false)).resolves.toMatchObject({ below: 1, marked: 1 });

    expect(await markedIn(KEY_A)).toStrictEqual(['L01']);
    const written = await entries();
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ action: 'regenerateLessons', subjectUid: UID, details: { below: 1, marked: 1 }, result: 'ok' });
  });

  test('marks an imported lesson that has no promptVersion', async () => {
    await seedLessons({ L01: { order: 1 } });
    await seedSource(KEY_A, { L01: held });

    await regenerate(false);

    expect(await markedIn(KEY_A)).toStrictEqual(['L01']);
  });

  test('marks up to the size, newest order first', async () => {
    await seedConfig({ ...LIMITS, lessonRegeneration: 2 });
    await seedNewest();

    await expect(regenerate(false)).resolves.toMatchObject({ below: 3, marked: 2 });

    expect(await markedIn(KEY_A)).toStrictEqual(['L11', 'L12']);
  });

  test('marks in the source that holds each lesson and clears its dropped count', async () => {
    await seedLessons({ L01: { order: 1, promptVersion: 0 }, L02: { order: 2, promptVersion: 0 } });
    await seedSource(KEY_A, { L01: held, L02: { inOtherSource: true } }, { sync: { regenerationDropped: 3, result: 'ok' } });
    await seedSource(KEY_B, { L02: held });

    await regenerate(false);

    expect(await markedIn(KEY_A)).toStrictEqual(['L01']);
    expect(await markedIn(KEY_B)).toStrictEqual(['L02']);
    expect((await db.doc(sourcePath(UID, KEY_A)).get()).get('sync')).toStrictEqual({ result: 'ok' });
  });

  test('keeps the other fields of a section state', async () => {
    await seedLessons({ L01: { order: 1, promptVersion: 0 } });
    await seedSource(KEY_A, { L01: { hash: 'h', short: true } });

    await regenerate(false);

    expect((await sectionsOf(KEY_A)).L01).toStrictEqual({ hash: 'h', short: true, regenerate: true });
  });

  test('a dry run returns the same counts and the reservation and writes nothing', async () => {
    await seedConfig({ ...LIMITS, lessonRegeneration: 2 });
    await seedNewest();

    const result = await regenerate(true);

    expect(result).toMatchObject({ below: 3, marked: 2 });
    expect(result.reservation).toBeGreaterThan(0);
    expect(result.reservation).toBeCloseTo(reservationOf(2, PRICES, promptTokensOf(parameters), PIPELINE.maxTokens, 0.5), 6);
    expect(await markedIn(KEY_A)).toStrictEqual([]);
    expect(await entries()).toStrictEqual([]);
    await expect(regenerate(false)).resolves.toMatchObject({ below: result.below, marked: result.marked });
  });

  test('a dry run prices the reservation by the lesson model of the config', async () => {
    const pricier = { input: 6, output: 30, cacheWrite5m: 7.5, cacheRead: 0.6 };
    const config = settingsWith({ ...LIMITS, lessonRegeneration: 2 });
    await db.doc(platformConfigPath()).set({
      ...config,
      prices: { ...config.prices, 'model-b': pricier },
      taskClasses: { ...config.taskClasses, lesson: { model: 'model-b', effort: 'low', maxTokens: 2048 } },
    });
    await seedNewest();

    const result = await regenerate(true);

    expect(result.reservation).toBeCloseTo(reservationOf(2, pricier, promptTokensOf(parameters), PIPELINE.maxTokens, 0.5), 6);
  });

  test('returns not-found when the learner is absent', async () => {
    await expect(regenerate(false, 'u-absent')).rejects.toMatchObject({ code: 'not-found' });
    expect(await entries()).toStrictEqual([]);
  });

  test('returns failed-precondition while the size limit is absent', async () => {
    await seedConfig(LIMITS);
    await seedNewest();

    await expect(regenerate(false)).rejects.toMatchObject({ code: 'failed-precondition' });
    expect(await markedIn(KEY_A)).toStrictEqual([]);
    expect(await entries()).toStrictEqual([]);
  });

  test('still marks with serviceState hardStop', async () => {
    await db.doc(platformConfigPath()).set({ ...settingsWith({ ...LIMITS, lessonRegeneration: 10 }), serviceState: 'hardStop' });
    await seedNewest();

    await expect(regenerate(false)).resolves.toMatchObject({ below: 3, marked: 3 });

    expect(await markedIn(KEY_A)).toStrictEqual(['L10', 'L11', 'L12']);
  });
});
