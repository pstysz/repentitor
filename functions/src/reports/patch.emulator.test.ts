import {
  adminReportPath,
  learnerPath,
  lessonPath,
  platformConfigPath,
  platformUsagePath,
  progressPath,
  sourcePath,
  usagePath,
  wordPagePath,
} from '@repentitor/core/store/paths';
import { type Limits, type ModelSettings, TASK_CLASSES } from '@repentitor/core/store/platform-config';
import type { Report } from '@repentitor/core/store/report';
import type { LearnerUsage } from '@repentitor/core/store/usage';
import { SCHEMA_VERSION } from '@repentitor/core/store/version';
import type { MessagesApi } from '@repentitor/pipeline/client';
import type { ReportAnswer } from '@repentitor/pipeline/tasks/report';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type DocumentSnapshot, FieldPath, type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';
import type { LogEntry } from 'firebase-functions/logger';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import lessonSeed from '../../../seed/L01.json' with { type: 'json' };
import { createReportPatch } from './patch.ts';
import { createReportTrigger } from './trigger.ts';

const MINUTE = 60_000;
const DAY = 86_400_000;
const LIMITS: Limits = {
  dailyRequests: 200,
  monthCost: 4,
  burstPerMinute: 10,
  weekOneCost: 1,
  weekOneDays: 7,
  learnerShare: 40,
  callTimeoutMs: 300_000,
};
const T = Date.parse('2026-12-09T10:00:00+01:00');
const CREATED = T - DAY;
const UID = 'learner-1';
const REPORT_ID = 'r1';
const MODEL = 'claude-sonnet-5-5';
const PRICES = { input: 3, output: 15, cacheWrite5m: 3.75, cacheRead: 0.3 };
const USAGE = {
  input_tokens: 1000,
  output_tokens: 200,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 0,
  output_tokens_details: { thinking_tokens: 50 },
};
const SEEDED = Timestamp.fromMillis(Date.parse('2026-12-01T09:00:00+01:00'));
const PAGE_ID = '2026-12';
const WORD_ID = 'Ab3_dE-fGh12';

const gapFiller = {
  id: 'L01-e01',
  type: 'gap',
  prompt: 'Fill in the sentence.',
  sentence: 'He ___ his coffee every morning.',
  answer: 'drinks',
  accept: ['drinks'],
  alt: [],
  explain: 'After he/she/it we add -s.',
  itemId: '',
  options: [],
  native: '',
  strictPunct: false,
};

const FIX: ReportAnswer = {
  outcome: 'fix',
  note: 'NATIVE: fixed',
  diagnosis: 'The sentence lacked a word.',
  items: [],
  exercises: [gapFiller],
  word: null,
};
const NO_CHANGE: ReportAnswer = {
  outcome: 'no-change',
  note: 'NATIVE: the answer is right',
  diagnosis: 'The stored answer is correct.',
  items: [],
  exercises: [],
  word: null,
};
const NEEDS_CODE: ReportAnswer = {
  outcome: 'needs-code',
  note: 'NATIVE: the app is wrong',
  diagnosis: 'The checker rejects a valid form.',
  items: [],
  exercises: [],
  word: null,
};

const word = { native: 'NATIVE: apple', en: 'apple', example: 'An apple a day.', note: '', accept: ['an apple'], at: 1 };
const wordFix = { en: 'apple', example: 'I eat an apple every day.', note: 'NATIVE: a fruit', accept: ['an apple', 'apples'] };
const WORD_FIX: ReportAnswer = { ...FIX, exercises: [], word: wordFix };

const storedLesson = () => ({ ...structuredClone(lessonSeed), updatedAt: SEEDED });
const [seedE01, ...otherExercises] = lessonSeed.exercises;
const patchedE01 = { ...seedE01, sentence: gapFiller.sentence };

let app: App;
let db: Firestore;

const reportRef = () => db.doc(`${learnerPath(UID)}/reports/${REPORT_ID}`);
const mirrorRef = () => db.doc(adminReportPath(UID, REPORT_ID));
const learnerRef = () => db.doc(learnerPath(UID));
const lessonRef = () => db.doc(lessonPath(UID, 'L01'));
const pageRef = () => db.doc(wordPagePath(UID, PAGE_ID));

const reportOf = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  key: 'L01:ex:L01-e01',
  lessonId: 'L01',
  kind: 'exercise',
  targetId: 'L01-e01',
  reason: 'nonsense',
  comment: 'The sentence misses a word.',
  userAnswer: 'drinks',
  verdict: 'correct',
  snapshot: { sentence: 'He ___ coffee every morning.' },
  createdAt: Timestamp.fromMillis(Date.parse('2026-12-09T09:00:00+01:00')),
  status: 'open',
  ...overrides,
});

const ownReport = () => reportOf({ key: `own:${WORD_ID}`, lessonId: undefined, pageId: PAGE_ID, kind: 'own', targetId: WORD_ID, snapshot: null });

const settings = (): ModelSettings => ({
  prices: { [MODEL]: PRICES },
  batchFactor: 0.5,
  limits: LIMITS,
  taskClasses: Object.fromEntries(
    TASK_CLASSES.map((name) => [name, { model: MODEL, effort: 'medium', maxTokens: 8000 }]),
  ) as ModelSettings['taskClasses'],
});

const setConfig = (serviceState: string) => db.doc(platformConfigPath()).set({ serviceState, ...settings() });

const learnerUsage = (current: Partial<LearnerUsage['current']> = {}): LearnerUsage => ({
  weekOneEnd: CREATED + 7 * DAY,
  current: {
    day: '2026-12-09',
    requests: 0,
    month: '2026-12',
    cost: 0,
    weekOneCost: 0,
    minute: Math.floor(T / MINUTE),
    burst: 0,
    reservations: {},
    ...current,
  },
});

const learnerOf = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  displayName: 'Ann',
  nativeLanguage: 'pl',
  level: 'B1',
  interests: [],
  openReports: 1,
  reportSeq: 1,
  ...overrides,
});

const seed = async ({
  learner = true,
  learnerData = learnerOf(),
  report = reportOf(),
  lesson = storedLesson(),
  page,
}: {
  learner?: boolean;
  learnerData?: Record<string, unknown>;
  report?: Record<string, unknown>;
  lesson?: Record<string, unknown> | null;
  page?: Record<string, unknown>;
} = {}): Promise<void> => {
  const batch = db.batch();
  if (learner) batch.set(learnerRef(), learnerData);
  batch.set(reportRef(), Object.fromEntries(Object.entries(report).filter(([, value]) => value !== undefined)));
  if (lesson !== null) batch.set(lessonRef(), lesson);
  if (page !== undefined) batch.set(pageRef(), { schemaVersion: SCHEMA_VERSION, updatedAt: SEEDED, words: page });
  await batch.commit();
};

const message = (text: string) => ({
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  content: [{ type: 'text', text }],
  stop_reason: 'end_turn',
  stop_details: null,
  usage: USAGE,
});

type Reply = { finalMessage: () => Promise<unknown>; current?: unknown };

const answer = (value: ReportAnswer): Reply => ({ finalMessage: async () => message(JSON.stringify(value)) });

const during = (write: () => Promise<unknown>, value: ReportAnswer): Reply => ({
  finalMessage: async () => {
    await write();
    return message(JSON.stringify(value));
  },
});

type Options = { timeoutMs?: number; now?: () => number; isAdmin?: (uid: string) => Promise<boolean> };

const harnessWith = ({ timeoutMs = LIMITS.callTimeoutMs, now = () => T, isAdmin = async () => false }: Options, ...replies: Reply[]) => {
  const queue = [...replies];
  const entries: LogEntry[] = [];
  const countTokens = vi.fn(async (_params: unknown) => ({ input_tokens: 1234 }));
  const stream = vi.fn((_params: unknown, _options?: unknown) => {
    const reply = queue.shift() ?? answer(FIX);
    return {
      finalMessage: reply.finalMessage,
      on: () => undefined,
      get currentMessage() {
        return reply.current;
      },
    };
  });
  const patch = createReportPatch({
    db,
    messages: () => ({ stream, countTokens }) as unknown as MessagesApi,
    allowlist: [MODEL],
    timeoutMs,
    now,
    isAdmin,
    creationTime: async () => CREATED,
    write: (entry) => entries.push(entry),
  });
  const trigger = createReportTrigger({ db, now: () => T, patch, issue: async () => undefined, shipped: async () => undefined });
  return { stream, trigger, patch, entries };
};

const harness = (...replies: Reply[]) => harnessWith({}, ...replies);

type Harness = ReturnType<typeof harnessWith>;

const drain = async (h: Harness, from: DocumentSnapshot): Promise<void> => {
  let last = from;
  for (let event = 0; event < 10; event++) {
    const next = await reportRef().get();
    if (last.updateTime !== undefined && next.updateTime?.isEqual(last.updateTime)) return;
    await h.trigger(UID, REPORT_ID, last.data() as Report | undefined, next.data() as Report | undefined);
    last = next;
  }
  throw new Error('the trigger did not settle');
};

const create = async (h: Harness): Promise<void> => {
  const start = await reportRef().get();
  await h.trigger(UID, REPORT_ID, undefined, start.data() as Report);
  await drain(h, start);
};

const dataOf = async (ref: () => { get(): Promise<DocumentSnapshot> }) => (await ref().get()).data();
const report = async () => (await dataOf(reportRef)) as Report;

const counters = async () => {
  const learner = await dataOf(learnerRef);
  return { openReports: learner?.openReports, answeredReports: learner?.answeredReports };
};

const expectOpenWithoutClaim = async () => {
  const current = await report();
  expect(current.status).toBe('open');
  expect(current.handling?.claimedAt).toBeUndefined();
  expect(current.resolution).toBeUndefined();
};

const failedResult = (diagnosis: string) => ({
  status: 'rejected',
  claudeVerdict: { outcome: 'needs-code', diagnosis },
  resolution: { at: T, by: 'code', code: 'failed' },
});

const rewrittenE01 = { ...seedE01, sentence: 'He ___ tea every morning.' };

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'report-patch');
  db = getFirestore(app);
});

beforeEach(async () => {
  await db.recursiveDelete(db.doc(platformUsagePath()));
  await setConfig('normal');
});

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all([
    db.recursiveDelete(db.collection('learners')),
    db.recursiveDelete(db.doc('platform/admin')),
    db.recursiveDelete(db.collection('usage')),
    db.recursiveDelete(db.doc(platformUsagePath())),
  ]);
});

afterAll(async () => {
  await db.doc(platformConfigPath()).delete();
  await deleteApp(app);
});

describe('Report patch with a stubbed model client', () => {
  test('a content report becomes fixed, the lesson holds the change, the counters move once and the mirror is gone', async () => {
    await seed();
    const h = harness(answer(FIX));
    await create(h);
    expect(h.stream).toHaveBeenCalledTimes(1);
    const lesson = await dataOf(lessonRef);
    expect(lesson?.exercises).toEqual([patchedE01, ...otherExercises]);
    expect(lesson?.items).toEqual(lessonSeed.items);
    expect((lesson?.updatedAt as Timestamp | undefined)?.isEqual(SEEDED)).toBe(false);
    expect(await report()).toMatchObject({
      status: 'fixed',
      claudeVerdict: { outcome: 'fix', diagnosis: FIX.diagnosis },
      resolution: { at: T, by: 'model', note: FIX.note, changed: ['L01-e01'] },
      handling: { releasedAt: T, answeredAt: T },
    });
    expect((await report()).handling?.claimedAt).toBeUndefined();
    expect(await counters()).toStrictEqual({ openReports: 0, answeredReports: 1 });
    expect((await mirrorRef().get()).exists).toBe(false);
  });

  test('a needs-code answer keeps the mirror and openReports', async () => {
    await seed();
    const h = harness(answer(NEEDS_CODE));
    await create(h);
    const current = await report();
    expect(current).toMatchObject({
      status: 'needs-code',
      claudeVerdict: { outcome: 'needs-code', diagnosis: NEEDS_CODE.diagnosis },
      resolution: { at: T, by: 'model', note: NEEDS_CODE.note },
    });
    expect(await counters()).toStrictEqual({ openReports: 1, answeredReports: 1 });
    expect(await dataOf(mirrorRef)).toStrictEqual({ ...current, uid: UID });
    expect((await dataOf(lessonRef))?.exercises).toEqual(lessonSeed.exercises);
  });

  test('a no-change answer gives rejected', async () => {
    await seed();
    const h = harness(answer(NO_CHANGE));
    await create(h);
    expect(await report()).toMatchObject({
      status: 'rejected',
      claudeVerdict: { outcome: 'no-change', diagnosis: NO_CHANGE.diagnosis },
      resolution: { at: T, by: 'model', note: NO_CHANGE.note },
    });
    expect(await counters()).toStrictEqual({ openReports: 0, answeredReports: 1 });
    expect((await mirrorRef().get()).exists).toBe(false);
    expect((await dataOf(lessonRef))?.exercises).toEqual(lessonSeed.exercises);
  });

  test.each([
    ['a missing lesson', () => seed({ lesson: null })],
    ['a lesson with deletedAt', () => seed({ lesson: { ...storedLesson(), deletedAt: SEEDED } })],
    ['a missing entry id', () => seed({ report: reportOf({ key: 'L01:ex:L01-e99', targetId: 'L01-e99' }) })],
    ['a missing own word', () => seed({ report: ownReport(), page: { other: word } })],
    ['a key that is no entry key', () => seed({ report: reportOf({ key: 'x' }) })],
    ['an own key without a page id', () => seed({ report: reportOf({ key: `own:${WORD_ID}` }) })],
    ['a page id that is no page id', () => seed({ report: { ...ownReport(), pageId: 'abc' }, page: { [WORD_ID]: word } })],
  ])('%s gives rejected with missing and starts no model call', async (_name, arrange) => {
    await arrange();
    const h = harness();
    await create(h);
    expect(h.stream).not.toHaveBeenCalled();
    const current = await report();
    expect(current).toMatchObject({ status: 'rejected', resolution: { at: T, by: 'code', code: 'missing' } });
    expect(current.claudeVerdict).toBeUndefined();
    expect(current.handling?.claimedAt).toBeUndefined();
    expect(await counters()).toStrictEqual({ openReports: 0, answeredReports: 1 });
  });

  test('a lesson that only another learner holds gives rejected with missing and stays as it was', async () => {
    await seed({ lesson: null });
    await db.doc(lessonPath('learner-2', 'L01')).set(storedLesson());
    const h = harness(answer(FIX));
    await create(h);
    expect(h.stream).not.toHaveBeenCalled();
    expect(await report()).toMatchObject({ status: 'rejected', resolution: { at: T, by: 'code', code: 'missing' } });
    expect((await db.doc(lessonPath('learner-2', 'L01')).get()).data()).toEqual(storedLesson());
  });

  test('a day limit gives limited with limitedBy and starts no model call', async () => {
    await seed();
    await db.doc(usagePath(UID)).set(learnerUsage({ requests: LIMITS.dailyRequests }));
    const h = harness();
    await create(h);
    expect(h.stream).not.toHaveBeenCalled();
    const current = await report();
    expect(current.status).toBe('limited');
    expect(current.handling?.limitedBy).toBe('day');
    expect(current.handling?.claimedAt).toBeUndefined();
    expect(await counters()).toStrictEqual({ openReports: 1, answeredReports: undefined });
    expect((await dataOf(mirrorRef))?.status).toBe('limited');
  });

  test('the model features switch off gives limited with limitedBy modelFeatures and starts no model call', async () => {
    await seed();
    await db.doc(platformConfigPath()).set({ serviceState: 'normal', switches: { modelFeatures: 'off' }, ...settings() });
    await db.doc(usagePath(UID)).set(learnerUsage());
    const h = harness();
    await create(h);
    expect(h.stream).not.toHaveBeenCalled();
    const current = await report();
    expect(current.status).toBe('limited');
    expect(current.handling?.limitedBy).toBe('modelFeatures');
    expect(current.handling?.claimedAt).toBeUndefined();
    expect(await counters()).toStrictEqual({ openReports: 1, answeredReports: undefined });
  });

  test('the same create event delivered again during the model call makes one model call and lowers openReports once', async () => {
    await seed();
    const start = await reportRef().get();
    const created = start.data() as Report;
    const deliver = () => h.trigger(UID, REPORT_ID, undefined, created);
    const h: Harness = harness(during(deliver, FIX), answer(FIX));
    await deliver();
    await drain(h, start);
    expect(h.stream).toHaveBeenCalledTimes(1);
    expect((await report()).status).toBe('fixed');
    expect(await counters()).toStrictEqual({ openReports: 0, answeredReports: 1 });
  });

  test('the same create event delivered twice in sequence makes one model call and lowers openReports once', async () => {
    await seed();
    const h = harness(answer(FIX), answer(FIX));
    const start = await reportRef().get();
    await create(h);
    const again = await reportRef().get();
    await h.trigger(UID, REPORT_ID, undefined, start.data() as Report);
    await drain(h, again);
    expect(h.stream).toHaveBeenCalledTimes(1);
    expect(await counters()).toStrictEqual({ openReports: 0, answeredReports: 1 });
  });

  test.each(['maintenance', 'hardStop'])('%s leaves the report open with no model call and no claim', async (state) => {
    await seed();
    await setConfig(state);
    const h = harness();
    await create(h);
    expect(h.stream).not.toHaveBeenCalled();
    await expectOpenWithoutClaim();
    expect(await counters()).toStrictEqual({ openReports: 1, answeredReports: undefined });
    expect(h.entries).toEqual([{ severity: 'WARNING', message: 'modelCallRejected', uid: UID, taskClass: 'report', reason: state }]);
  });

  test('a claim taken by another run during the call keeps the answer out', async () => {
    await seed();
    const h = harness(during(() => reportRef().update({ 'handling.claimedAt': T + 1 }), FIX));
    await create(h);
    expect(h.stream).toHaveBeenCalledTimes(1);
    const current = await report();
    expect(current.status).toBe('open');
    expect(current.handling?.claimedAt).toBe(T + 1);
    expect(current.resolution).toBeUndefined();
    const lesson = await dataOf(lessonRef);
    expect(lesson?.exercises).toEqual(lessonSeed.exercises);
    expect((lesson?.updatedAt as Timestamp | undefined)?.isEqual(SEEDED)).toBe(true);
  });

  test('a call that fails without a response leaves the report open with no claim', async () => {
    await seed();
    const h = harness({
      finalMessage: async () => {
        throw new Error('connection refused');
      },
    });
    await create(h);
    expect(h.stream).toHaveBeenCalledTimes(1);
    await expectOpenWithoutClaim();
    expect((await report()).handling?.failures).toBeUndefined();
  });

  test('a learner profile with an invalid level makes no model call and leaves the report open with no claim', async () => {
    await seed({ learnerData: learnerOf({ level: 'x'.repeat(5000) }) });
    const h = harness();
    await create(h);
    expect(h.stream).not.toHaveBeenCalled();
    await expectOpenWithoutClaim();
  });

  test('a schema-invalid response is a paid failure that gives rejected with failed', async () => {
    await seed();
    const h = harness({ finalMessage: async () => message('{"outcome":"maybe"}') });
    await create(h);
    const current = await report();
    expect(current).toMatchObject(failedResult('schema'));
    expect(current.handling).toMatchObject({ failures: 1 });
    expect(current.handling?.claimedAt).toBeUndefined();
    expect(await counters()).toStrictEqual({ openReports: 0, answeredReports: 1 });
    expect((await mirrorRef().get()).exists).toBe(false);
    expect((await dataOf(lessonRef))?.exercises).toEqual(lessonSeed.exercises);
  });

  test('a call that fails after its response started is a paid failure that gives rejected with failed', async () => {
    await seed();
    const h = harness({
      finalMessage: async () => {
        throw new Error('connection reset');
      },
      current: { usage: USAGE },
    });
    await create(h);
    expect(h.stream).toHaveBeenCalledTimes(1);
    const current = await report();
    expect(current).toMatchObject(failedResult('api'));
    expect(current.handling).toMatchObject({ failures: 1 });
    expect(current.handling?.claimedAt).toBeUndefined();
    expect((await dataOf(lessonRef))?.exercises).toEqual(lessonSeed.exercises);
  });

  test('a replaced entry rewritten during the call keeps the rewrite and drops the answer as a paid failure', async () => {
    await seed();
    const h = harness(during(() => lessonRef().update({ exercises: [rewrittenE01, ...otherExercises] }), FIX));
    await create(h);
    expect((await dataOf(lessonRef))?.exercises).toEqual([rewrittenE01, ...otherExercises]);
    expect(await report()).toMatchObject(failedResult('changed'));
  });

  test('a progress write and an explanation write during the call do not drop the fix', async () => {
    await seed();
    const explanation = { memo: 'memo', compare: 'compare', examples: ['a', 'b', 'c'] };
    const h = harness(
      during(
        () =>
          Promise.all([
            db.doc(progressPath(UID, 'L01')).set({ exercises: { 'L01-e01': { seen: 1 } } }),
            lessonRef().update(new FieldPath('explanations', 'exercises', 'L01-e02'), explanation),
          ]),
        FIX,
      ),
    );
    await create(h);
    expect((await report()).status).toBe('fixed');
    const lesson = await dataOf(lessonRef);
    expect(lesson?.exercises).toEqual([patchedE01, ...otherExercises]);
    expect(lesson?.explanations).toEqual({ exercises: { 'L01-e02': explanation } });
  });

  const sources = [
    ['a source lease', { lease: { runId: 'run-1', at: T - MINUTE } }],
    ['a batch record that holds the lesson id', { batch: { id: 'batch-1', sections: { L01: { hash: 'h' } } } }],
  ] as const;

  test.each(sources)('%s leaves the report open with no model call', async (_name, source) => {
    await seed();
    await db.doc(sourcePath(UID, 'source-1')).set(source);
    const h = harness();
    await create(h);
    expect(h.stream).not.toHaveBeenCalled();
    await expectOpenWithoutClaim();
    expect((await dataOf(lessonRef))?.exercises).toEqual(lessonSeed.exercises);
  });

  test.each(sources)('%s written during the call drops the answer as a paid failure', async (_name, source) => {
    await seed();
    const h = harness(during(() => db.doc(sourcePath(UID, 'source-1')).set(source), FIX));
    await create(h);
    expect(h.stream).toHaveBeenCalledTimes(1);
    expect(await report()).toMatchObject(failedResult('changed'));
    const lesson = await dataOf(lessonRef);
    expect(lesson?.exercises).toEqual(lessonSeed.exercises);
    expect((lesson?.updatedAt as Timestamp | undefined)?.isEqual(SEEDED)).toBe(true);
  });

  test('an own word fix writes the four fields and keeps native and at', async () => {
    await seed({ report: ownReport(), page: { [WORD_ID]: word } });
    const h = harness(answer(WORD_FIX));
    await create(h);
    const page = await dataOf(pageRef);
    expect(page?.words).toEqual({ [WORD_ID]: { ...word, ...wordFix } });
    expect((page?.updatedAt as Timestamp | undefined)?.isEqual(SEEDED)).toBe(false);
    expect(await report()).toMatchObject({ status: 'fixed', resolution: { at: T, by: 'model', note: WORD_FIX.note, changed: [WORD_ID] } });
  });

  test('with learners/{uid} absent, the trigger writes no claim and makes no model call', async () => {
    await seed({ learner: false });
    const h = harness();
    await create(h);
    expect(h.stream).not.toHaveBeenCalled();
    expect(await report()).toStrictEqual(Object.fromEntries(Object.entries(reportOf()).filter(([, value]) => value !== undefined)));
    expect((await mirrorRef().get()).exists).toBe(false);
  });

  test('a learner in week one at the week-one cap still gets the patch', async () => {
    await seed();
    await db.doc(usagePath(UID)).set(learnerUsage({ weekOneCost: LIMITS.weekOneCost }));
    const h = harness(answer(FIX));
    await create(h);
    expect(h.stream).toHaveBeenCalledTimes(1);
    expect((await report()).status).toBe('fixed');
  });

  test('a report deleted after the claim ends the run with no model call', async () => {
    await seed();
    const h = harness();
    const real = db.runTransaction.bind(db);
    const transactions = vi.spyOn(db, 'runTransaction').mockImplementationOnce((async (update: Parameters<typeof real>[0]) => {
      const result = await real(update);
      await reportRef().delete();
      return result;
    }) as typeof real);
    await expect(h.patch(UID, REPORT_ID)).resolves.toBeUndefined();
    expect(transactions).toHaveBeenCalledTimes(2);
    expect(h.stream).not.toHaveBeenCalled();
    expect((await reportRef().get()).exists).toBe(false);
  });

  test('the call deadline starts at the claim', async () => {
    await seed();
    let clock = T;
    const timers = vi.spyOn(globalThis, 'setTimeout');
    const h = harnessWith(
      {
        timeoutMs: 15_025,
        now: () => clock,
        isAdmin: async () => {
          clock = T + 5000;
          return false;
        },
      },
      answer(FIX),
    );
    await h.patch(UID, REPORT_ID);
    expect(h.stream).toHaveBeenCalledTimes(1);
    expect(timers).toHaveBeenCalledWith(expect.any(Function), 25);
    expect(timers).not.toHaveBeenCalledWith(expect.any(Function), 5025);
  });
});
