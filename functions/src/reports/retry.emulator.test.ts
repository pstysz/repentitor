import { adminReportPath, learnerPath, lessonPath, platformConfigPath, platformUsagePath, usagePath } from '@repentitor/core/store/paths';
import { type Limits, type ModelSettings, TASK_CLASSES } from '@repentitor/core/store/platform-config';
import type { Report } from '@repentitor/core/store/report';
import type { LearnerUsage } from '@repentitor/core/store/usage';
import type { MessagesApi } from '@repentitor/pipeline/client';
import type { ReportAnswer } from '@repentitor/pipeline/tasks/report';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type DocumentSnapshot, type Firestore, getFirestore, Query, Timestamp } from 'firebase-admin/firestore';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import lessonSeed from '../../../seed/L01.json' with { type: 'json' };
import type { GithubIssue } from './github.ts';
import { createReportIssue } from './issue.ts';
import { createReportPatch } from './patch.ts';
import { createReportRetry, reportRetry } from './retry.ts';
import { createReportShipped } from './shipped.ts';
import { createReportTrigger } from './trigger.ts';

const MINUTE = 60_000;
const HOUR = 3_600_000;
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
const DAY1 = Date.parse('2026-12-08T10:00:00+01:00');
const RETRY = Date.parse('2026-12-09T05:00:00+01:00');
const CREATED = DAY1 - DAY;
const LIVE = Date.parse('2026-12-08T18:00:00+01:00');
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
const LEARNER = { displayName: 'Ann', nativeLanguage: 'pl', level: 'B1', interests: [], openReports: 1, reportSeq: 1 };

const FIX: ReportAnswer = {
  outcome: 'fix',
  note: 'NATIVE: fixed',
  diagnosis: 'The sentence lacked a word.',
  items: [],
  exercises: [
    {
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
    },
  ],
  word: null,
};

let app: App;
let db: Firestore;
let clock = DAY1;

const reportRef = (id = REPORT_ID) => db.doc(`${learnerPath(UID)}/reports/${id}`);
const mirrorRef = (id = REPORT_ID) => db.doc(adminReportPath(UID, id));
const learnerRef = () => db.doc(learnerPath(UID));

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
  createdAt: Timestamp.fromMillis(DAY1 - HOUR),
  status: 'open',
  ...overrides,
});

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
    day: '2026-12-08',
    requests: 0,
    month: '2026-12',
    cost: 0,
    weekOneCost: 0,
    minute: Math.floor(DAY1 / MINUTE),
    burst: 0,
    reservations: {},
    ...current,
  },
});

type Document = Record<string, unknown> | null;

const seed = async ({
  learner = true,
  report = reportOf(),
  mirror = report,
  id = REPORT_ID,
}: {
  learner?: boolean;
  report?: Document;
  mirror?: Document;
  id?: string;
} = {}): Promise<void> => {
  const batch = db.batch();
  if (learner) batch.set(learnerRef(), LEARNER);
  batch.set(db.doc(lessonPath(UID, 'L01')), { ...structuredClone(lessonSeed), updatedAt: SEEDED });
  if (report !== null) batch.set(reportRef(id), report);
  if (mirror !== null) batch.set(mirrorRef(id), { ...mirror, uid: UID });
  await batch.commit();
};

const harness = (replies: string[] = []) => {
  const countTokens = vi.fn(async (_params: unknown) => ({ input_tokens: 1234 }));
  const stream = vi.fn((_params: unknown, _options?: unknown) => ({
    finalMessage: async () => ({
      id: 'msg_1',
      type: 'message',
      role: 'assistant',
      content: [{ type: 'text', text: replies.shift() ?? JSON.stringify(FIX) }],
      stop_reason: 'end_turn',
      stop_details: null,
      usage: USAGE,
    }),
    on: () => undefined,
    currentMessage: undefined,
  }));
  const patch = createReportPatch({
    db,
    messages: () => ({ stream, countTokens }) as unknown as MessagesApi,
    allowlist: [MODEL],
    timeoutMs: LIMITS.callTimeoutMs,
    now: () => clock,
    isAdmin: async () => false,
    creationTime: async () => CREATED,
    write: () => undefined,
  });
  const github = {
    createIssue: vi.fn(async (_issue: { title: string; body: string }) => 101),
    getIssue: vi.fn(async (_number: number): Promise<GithubIssue | 'gone'> => 'gone'),
  };
  const shipped = createReportShipped({ db, github, commitAt, now: () => clock, log: () => undefined });
  const issue = createReportIssue({
    db,
    github,
    now: () => clock,
    timeoutMs: LIMITS.callTimeoutMs,
    cap: 10,
    windowMs: 3 * DAY,
    log: () => undefined,
  });
  return { stream, github, trigger: createReportTrigger({ db, now: () => clock, patch, issue, shipped }) };
};

type Harness = ReturnType<typeof harness>;

const log = vi.fn();
const commitAt = vi.fn(async () => LIVE);
const retry = (pageSize?: number) => createReportRetry({ db, now: () => clock, timeoutMs: LIMITS.callTimeoutMs, commitAt, log, pageSize })();

const spyPageSizes = (): number[] => {
  const get = Query.prototype.get;
  const sizes: number[] = [];
  vi.spyOn(Query.prototype, 'get').mockImplementation(async function (this: Query) {
    const snapshot = await get.call(this);
    sizes.push(snapshot.size);
    return snapshot;
  });
  return sizes;
};

const drain = async (h: Harness, from: DocumentSnapshot, id = REPORT_ID): Promise<void> => {
  let last = from;
  for (let event = 0; event < 10; event++) {
    const next = await reportRef(id).get();
    if (last.updateTime !== undefined && next.updateTime?.isEqual(last.updateTime)) return;
    await h.trigger(UID, id, last.data() as Report | undefined, next.data() as Report | undefined);
    last = next;
  }
  throw new Error('the trigger did not settle');
};

const create = async (h: Harness): Promise<void> => {
  const start = await reportRef().get();
  await h.trigger(UID, REPORT_ID, undefined, start.data() as Report);
  await drain(h, start);
};

const retryAndDrain = async (h: Harness, ids = [REPORT_ID]) => {
  const before = await Promise.all(ids.map((id) => reportRef(id).get()));
  const counts = await retry();
  for (const [index, id] of ids.entries()) await drain(h, before[index] as DocumentSnapshot, id);
  return counts;
};

const dataOf = async (ref: { get(): Promise<DocumentSnapshot> }) => (await ref.get()).data();
const report = async (id = REPORT_ID) => (await dataOf(reportRef(id))) as Report;
const retryAtOf = async (id = REPORT_ID) => (await report(id)).handling?.retryAt;

const counters = async () => {
  const learner = await dataOf(learnerRef());
  return { openReports: learner?.openReports, answeredReports: learner?.answeredReports };
};

beforeAll(async () => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'report-retry');
  db = getFirestore(app);
  await db.recursiveDelete(db.doc('platform/admin'));
});

beforeEach(async () => {
  clock = RETRY;
  log.mockClear();
  commitAt.mockReset();
  commitAt.mockImplementation(async () => LIVE);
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
    db.doc('platform/health').delete(),
  ]);
});

afterAll(async () => {
  await db.doc(platformConfigPath()).delete();
  await deleteApp(app);
});

describe('the daily report retry', () => {
  test('the schedule runs daily at 04:00 UTC with the limits of the row and no secret', () => {
    const endpoint = reportRetry.__endpoint;
    expect(endpoint.scheduleTrigger?.schedule).toBe('0 4 * * *');
    expect(endpoint.scheduleTrigger?.timeZone).toBe('UTC');
    expect(endpoint.scheduleTrigger?.retryConfig?.retryCount).toBe(0);
    expect(endpoint.timeoutSeconds).toBe(60);
    expect(endpoint.maxInstances).toBe(1);
    expect(endpoint.secretEnvironmentVariables ?? []).toEqual([]);
  });

  test('a limited report is patched once the limit allows', async () => {
    clock = DAY1;
    await seed({ mirror: null });
    await db.doc(usagePath(UID)).set(learnerUsage({ requests: LIMITS.dailyRequests }));
    const h = harness();
    await create(h);
    expect(h.stream).not.toHaveBeenCalled();
    expect(await report()).toMatchObject({ status: 'limited', handling: { limitedBy: 'day' } });
    expect((await dataOf(mirrorRef()))?.status).toBe('limited');

    clock = DAY1 + HOUR;
    expect(await retryAndDrain(h)).toStrictEqual({ retried: 1, skipped: 0, failed: 0 });
    expect(h.stream).not.toHaveBeenCalled();
    expect((await report()).status).toBe('limited');
    expect(await retryAtOf()).toBe(DAY1 + HOUR);

    clock = RETRY;
    expect(await retryAndDrain(h)).toStrictEqual({ retried: 1, skipped: 0, failed: 0 });
    expect(h.stream).toHaveBeenCalledTimes(1);
    expect(await report()).toMatchObject({ status: 'fixed', handling: { retryAt: RETRY } });
    expect(await counters()).toStrictEqual({ openReports: 0, answeredReports: 1 });
    expect((await mirrorRef().get()).exists).toBe(false);
  });

  test('an open report left by maintenance is patched', async () => {
    clock = DAY1;
    await seed({ mirror: null });
    await setConfig('maintenance');
    const h = harness();
    await create(h);
    expect(h.stream).not.toHaveBeenCalled();
    expect(await report()).toMatchObject({ status: 'open' });
    expect((await report()).handling?.claimedAt).toBeUndefined();
    expect((await dataOf(mirrorRef()))?.status).toBe('open');

    clock = RETRY;
    expect(await retry()).toStrictEqual({ retried: 0, skipped: 0, failed: 0 });
    expect(await retryAtOf()).toBeUndefined();

    await setConfig('normal');
    expect(await retryAndDrain(h)).toStrictEqual({ retried: 1, skipped: 0, failed: 0 });
    expect(h.stream).toHaveBeenCalledTimes(1);
    expect((await report()).status).toBe('fixed');
  });

  test('hardStop writes nothing', async () => {
    await seed();
    await setConfig('hardStop');
    expect(await retry()).toStrictEqual({ retried: 0, skipped: 0, failed: 0 });
    expect(await retryAtOf()).toBeUndefined();
  });

  test('a live claim is skipped', async () => {
    const claimed = reportOf({ handling: { claimedAt: RETRY - MINUTE } });
    await seed({ report: claimed });
    expect(await retry()).toStrictEqual({ retried: 0, skipped: 1, failed: 0 });
    expect((await report()).handling?.retryAt).toBeUndefined();
    expect(await dataOf(mirrorRef())).toEqual({ ...claimed, uid: UID });
    expect(await dataOf(learnerRef())).toEqual(LEARNER);
  });

  test('a young open report is skipped', async () => {
    await seed({ report: reportOf({ createdAt: Timestamp.fromMillis(RETRY - MINUTE) }) });
    expect(await retry()).toStrictEqual({ retried: 0, skipped: 1, failed: 0 });
    expect((await report()).handling?.retryAt).toBeUndefined();
  });

  test('a mirror without its learner is skipped and the report stays as it was', async () => {
    await seed({ learner: false });
    expect(await retry()).toStrictEqual({ retried: 0, skipped: 1, failed: 0 });
    expect(await dataOf(reportRef())).toEqual(reportOf());
  });

  test('a mirror without its report is skipped and no report is created', async () => {
    await seed({ report: null, mirror: reportOf() });
    expect(await retry()).toStrictEqual({ retried: 0, skipped: 1, failed: 0 });
    expect((await reportRef().get()).exists).toBe(false);
  });

  test('an open mirror of a fixed report is skipped', async () => {
    await seed({ report: reportOf({ status: 'fixed' }), mirror: reportOf() });
    expect(await retry()).toStrictEqual({ retried: 0, skipped: 1, failed: 0 });
    expect((await report()).handling?.retryAt).toBeUndefined();
  });

  test('a stale claim is retried', async () => {
    await seed({ report: reportOf({ handling: { claimedAt: RETRY - LIMITS.callTimeoutMs } }) });
    expect(await retry()).toStrictEqual({ retried: 1, skipped: 0, failed: 0 });
    expect(await retryAtOf()).toBe(RETRY);
  });

  test('a young limited report is retried and the mirror and the learner stay as seeded', async () => {
    const limited = reportOf({ status: 'limited', createdAt: Timestamp.fromMillis(RETRY - MINUTE) });
    await seed({ report: limited });
    expect(await retry()).toStrictEqual({ retried: 1, skipped: 0, failed: 0 });
    expect(await retryAtOf()).toBe(RETRY);
    expect(await dataOf(mirrorRef())).toEqual({ ...limited, uid: UID });
    expect(await dataOf(learnerRef())).toEqual(LEARNER);
  });

  test('a failed mirror does not stop the others', async () => {
    await seed({ id: 'r1' });
    await seed({ id: 'r2' });
    const real = db.runTransaction.bind(db);
    vi.spyOn(db, 'runTransaction').mockImplementationOnce((async () => {
      throw new Error('aborted');
    }) as typeof real);
    expect(await retry()).toStrictEqual({ retried: 1, skipped: 0, failed: 1 });
    const retried = [await retryAtOf('r1'), await retryAtOf('r2')].filter((at) => at === RETRY);
    expect(retried).toHaveLength(1);
  });

  test('pages through 101 waiting reports and retries all of them', { timeout: 60_000 }, async () => {
    const ids = Array.from({ length: 101 }, (_, index) => `r${index + 1}`);
    const batch = db.batch();
    batch.set(learnerRef(), LEARNER);
    for (const id of ids) {
      batch.set(reportRef(id), reportOf());
      batch.set(mirrorRef(id), { ...reportOf(), uid: UID });
    }
    await batch.commit();

    const sizes = spyPageSizes();
    const run = db.runTransaction.bind(db);
    let inFlight = 0;
    let peak = 0;
    vi.spyOn(db, 'runTransaction').mockImplementation((async (update: Parameters<typeof run>[0]) => {
      peak = Math.max(peak, ++inFlight);
      try {
        return await run(update);
      } finally {
        inFlight -= 1;
      }
    }) as typeof run);

    expect(await retry()).toStrictEqual({ retried: 101, skipped: 0, failed: 0 });
    expect(sizes).toStrictEqual([100, 1, 0]);
    expect(peak).toBeLessThanOrEqual(100);
    const reports = await db.getAll(...ids.map((id) => reportRef(id)));
    expect(reports.filter((snapshot) => snapshot.data()?.handling?.retryAt === RETRY)).toHaveLength(101);
  });

  test('a needs-code report gets retryAt and its issue is filed', async () => {
    await seed({ report: reportOf({ status: 'needs-code', createdAt: Timestamp.fromMillis(RETRY - MINUTE) }) });
    const h = harness();
    expect(await retryAndDrain(h)).toStrictEqual({ retried: 1, skipped: 0, failed: 0 });
    expect(await retryAtOf()).toBe(RETRY);
    expect(h.stream).not.toHaveBeenCalled();
    expect(h.github.createIssue).toHaveBeenCalledTimes(1);
    expect(await report()).toMatchObject({ status: 'issued', resolution: { by: 'code', code: 'issued', issue: 101 } });
    expect(await counters()).toStrictEqual({ openReports: 0, answeredReports: 1 });
    expect((await mirrorRef().get()).exists).toBe(false);
  });

  test('a needs-code report with a live claim is skipped', async () => {
    await seed({ report: reportOf({ status: 'needs-code', handling: { claimedAt: RETRY - MINUTE } }) });
    expect(await retry()).toStrictEqual({ retried: 0, skipped: 1, failed: 0 });
    expect(await retryAtOf()).toBeUndefined();
  });

  test('a stored needs-code report with code failed becomes rejected with no second answer', async () => {
    const resolution = { at: DAY1, by: 'code', code: 'failed' };
    await seed({ report: reportOf({ status: 'needs-code', resolution, handling: { failures: 1, answeredAt: DAY1 } }) });
    await learnerRef().update({ answeredReports: 1 });
    const h = harness();
    expect(await retryAndDrain(h)).toStrictEqual({ retried: 1, skipped: 0, failed: 0 });
    const current = await report();
    expect(current.status).toBe('rejected');
    expect(current.resolution).toStrictEqual(resolution);
    expect(current.handling?.retryAt).toBeUndefined();
    expect(await counters()).toStrictEqual({ openReports: 0, answeredReports: 1 });
    expect((await mirrorRef().get()).exists).toBe(false);
    expect(h.github.createIssue).not.toHaveBeenCalled();
    expect(h.stream).not.toHaveBeenCalled();
  });

  test('a report with one failed run is rejected at once and files no issue', async () => {
    clock = DAY1;
    await seed({ mirror: null });
    const h = harness(['{"outcome":"maybe"}']);
    await create(h);
    expect(await report()).toMatchObject({ status: 'rejected', resolution: { code: 'failed' }, handling: { failures: 1 } });
    expect(await counters()).toStrictEqual({ openReports: 0, answeredReports: 1 });
    expect((await mirrorRef().get()).exists).toBe(false);

    clock = RETRY;
    expect(await retryAndDrain(h)).toStrictEqual({ retried: 0, skipped: 0, failed: 0 });
    expect(h.github.createIssue).not.toHaveBeenCalled();
    expect(h.stream).toHaveBeenCalledTimes(1);
  });

  test('the run logs the counts only', async () => {
    await seed();
    await retry();
    expect(log).toHaveBeenCalledWith({ severity: 'INFO', message: 'reportRetry', retried: 1, skipped: 0, failed: 0 });
  });
});

describe('the report retry hands over the issued reports', () => {
  const issuedReport = (issue = 101, handling: Record<string, unknown> = {}, issuedAt = DAY1) =>
    reportOf({
      status: 'issued',
      resolution: { at: issuedAt, by: 'code', code: 'issued', issue },
      handling: { releasedAt: issuedAt, answeredAt: issuedAt, ...handling },
    });
  const completed = (closedAt: number): GithubIssue => ({ state: 'closed', stateReason: 'completed', closedAt });
  const OPEN: GithubIssue = { state: 'open', stateReason: null, closedAt: null };
  const NONE = { retried: 0, skipped: 0, failed: 0 };
  const ONE = { retried: 1, skipped: 0, failed: 0 };

  test('the report of a shipped issue becomes fixed and the report of an open issue stays issued', async () => {
    await seed({ id: 'r1', report: issuedReport(101), mirror: null });
    await seed({ id: 'r2', report: issuedReport(102), mirror: null });
    const h = harness();
    h.github.getIssue.mockImplementation(async (number) => (number === 101 ? completed(LIVE - HOUR) : OPEN));

    expect(await retryAndDrain(h, ['r1', 'r2'])).toStrictEqual({ retried: 2, skipped: 0, failed: 0 });

    expect(await report('r1')).toMatchObject({ status: 'fixed', resolution: { at: RETRY, by: 'code', code: 'shipped', issue: 101 } });
    expect(await report('r2')).toMatchObject({ status: 'issued', resolution: { code: 'issued', issue: 102 }, handling: { retryAt: RETRY } });
    expect(await counters()).toStrictEqual({ openReports: 1, answeredReports: 1 });
  });

  test('an open issue gets one check per release', async () => {
    await seed({ report: issuedReport(), mirror: null });
    const h = harness();
    h.github.getIssue.mockResolvedValue(OPEN);
    expect(await retryAndDrain(h)).toStrictEqual(ONE);

    clock = RETRY + DAY;
    expect(await retryAndDrain(h)).toStrictEqual(NONE);
    expect(h.github.getIssue).toHaveBeenCalledTimes(1);
    expect(await retryAtOf()).toBe(RETRY);

    commitAt.mockResolvedValue(RETRY + HOUR);
    h.github.getIssue.mockResolvedValue(completed(RETRY + MINUTE));
    expect(await retryAndDrain(h)).toStrictEqual(ONE);
    expect(h.github.getIssue).toHaveBeenCalledTimes(2);
    expect((await report()).status).toBe('fixed');
  });

  test('a report not checked since the live commit is checked, also when its issue closed before an earlier release', async () => {
    await seed({ report: issuedReport(101, { retryAt: LIVE - 1 }), mirror: null });
    const h = harness();
    h.github.getIssue.mockResolvedValue(completed(LIVE - 7 * DAY));
    expect(await retryAndDrain(h)).toStrictEqual(ONE);
    expect((await report()).status).toBe('fixed');
  });

  test('a report checked at the live commit time is not checked again', async () => {
    await seed({ report: issuedReport(101, { retryAt: LIVE }), mirror: null });
    expect(await retry()).toStrictEqual(NONE);
    expect(await retryAtOf()).toBe(LIVE);
  });

  test.each([
    ['before', LIVE],
    ['at', LIVE + HOUR],
  ])('a retryAt set %s the time the report turned issued is no check', async (_when, retryAt) => {
    await seed({ report: issuedReport(101, { retryAt }, LIVE + HOUR), mirror: null });
    const h = harness();
    h.github.getIssue.mockResolvedValue(completed(LIVE - HOUR));
    expect(await retryAndDrain(h)).toStrictEqual(ONE);
    expect((await report()).status).toBe('fixed');
  });

  test.each(['maintenance', 'hardStop'])('%s writes nothing and reads no commit time', async (state) => {
    await seed({ report: issuedReport(), mirror: null });
    await setConfig(state);
    expect(await retry()).toStrictEqual(NONE);
    expect(await dataOf(reportRef())).toEqual(issuedReport());
    expect(commitAt).not.toHaveBeenCalled();
  });

  test('a mirror with the code issued gets no write', async () => {
    await seed({ report: null, mirror: issuedReport() });
    const before = await mirrorRef().get();
    expect(await retry()).toStrictEqual(NONE);
    expect((await mirrorRef().get()).updateTime?.toMillis()).toBe(before.updateTime?.toMillis());
  });

  test('a report without its learner is skipped', async () => {
    await seed({ learner: false, report: issuedReport(), mirror: null });
    expect(await retry()).toStrictEqual({ retried: 0, skipped: 1, failed: 0 });
    expect(await retryAtOf()).toBeUndefined();
  });

  test('reads the issued reports in pages, also past a page with nothing due', async () => {
    await seed({ id: 'r1', report: issuedReport(101, { retryAt: LIVE }), mirror: null });
    await seed({ id: 'r2', report: issuedReport(102, { retryAt: LIVE }), mirror: null });
    await seed({ id: 'r3', report: issuedReport(103), mirror: null });
    const sizes = spyPageSizes();
    expect(await retry(2)).toStrictEqual(ONE);
    expect(sizes).toStrictEqual([0, 2, 1]);
    expect(await retryAtOf('r3')).toBe(RETRY);
  });

  test('a failing later page keeps the counts of the earlier pages', async () => {
    for (const id of ['r1', 'r2', 'r3']) await seed({ id, report: issuedReport(), mirror: null });
    const get = Query.prototype.get;
    let reads = 0;
    vi.spyOn(Query.prototype, 'get').mockImplementation(async function (this: Query) {
      if (++reads === 3) throw new TypeError('down');
      return get.call(this);
    });
    const counts = { retried: 2, skipped: 0, failed: 0 };
    expect(await retry(2)).toStrictEqual(counts);
    expect(log.mock.calls).toStrictEqual([
      [{ severity: 'ERROR', message: 'reportShippedQueryFailed', errorName: 'TypeError' }],
      [{ severity: 'INFO', message: 'reportRetry', ...counts }],
    ]);
  });

  test('a failed handover logs the ids and is counted', async () => {
    await seed({ report: issuedReport(), mirror: null });
    vi.spyOn(db, 'runTransaction').mockRejectedValueOnce(new TypeError('aborted'));
    expect(await retry()).toStrictEqual({ retried: 0, skipped: 0, failed: 1 });
    expect(log).toHaveBeenCalledWith({
      severity: 'ERROR',
      message: 'reportShippedFailed',
      uid: UID,
      reportId: REPORT_ID,
      errorName: 'TypeError',
    });
  });

  test.each([
    ['commit time read', () => commitAt.mockRejectedValue(new TypeError('down'))],
    [
      'group query',
      () =>
        vi.spyOn(db, 'collectionGroup').mockImplementation(() => {
          throw new TypeError('no index');
        }),
    ],
  ])('a failing %s logs one line and the mirrors are still retried', async (_name, fail) => {
    await seed({ report: reportOf({ status: 'limited' }) });
    fail();
    expect(await retry()).toStrictEqual(ONE);
    expect(await retryAtOf()).toBe(RETRY);
    expect(log.mock.calls).toStrictEqual([
      [{ severity: 'ERROR', message: 'reportShippedQueryFailed', errorName: 'TypeError' }],
      [{ severity: 'INFO', message: 'reportRetry', ...ONE }],
    ]);
  });
});
