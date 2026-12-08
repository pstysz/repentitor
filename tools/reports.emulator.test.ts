import { adminReportPath, learnerPath, lessonPath, platformConfigPath, platformUsagePath } from '@repentitor/core/store/paths';
import { type Limits, type ModelSettings, TASK_CLASSES } from '@repentitor/core/store/platform-config';
import type { Report } from '@repentitor/core/store/report';
import type { MessagesApi } from '@repentitor/pipeline/client';
import type { ReportAnswer } from '@repentitor/pipeline/tasks/report';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type DocumentSnapshot, type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { createReportPatch } from '../functions/src/reports/patch.ts';
import { createReportTrigger } from '../functions/src/reports/trigger.ts';
import lessonSeed from '../seed/L01.json' with { type: 'json' };
import { main } from './reports.ts';

const UID = 'learner-1';
const REPORT_ID = 'r1';
const NOW = Date.parse('2026-12-09T11:00:00+01:00');
const MODEL_AT = Date.parse('2026-12-09T10:00:00+01:00');
const URL_7 = 'https://github.com/example/repo/issues/7';
const MODEL = 'claude-sonnet-5-5';
const LIMITS: Limits = {
  dailyRequests: 200,
  monthCost: 4,
  burstPerMinute: 10,
  weekOneCost: 1,
  weekOneDays: 7,
  learnerShare: 40,
  callTimeoutMs: 300_000,
};
const NEEDS_CODE: ReportAnswer = {
  outcome: 'needs-code',
  note: 'NATIVE: the app is wrong',
  diagnosis: 'The checker rejects a valid form.',
  items: [],
  exercises: [],
  word: null,
};

let app: App;
let db: Firestore;

const reportRef = () => db.doc(`${learnerPath(UID)}/reports/${REPORT_ID}`);

const reportOf = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  key: 'L01:ex:L01-e01',
  lessonId: 'L01',
  kind: 'exercise',
  targetId: 'L01-e01',
  reason: 'nonsense',
  comment: 'The checker refuses my answer.',
  userAnswer: 'drinks',
  verdict: 'wrong',
  snapshot: { sentence: 'He ___ his coffee every morning.' },
  createdAt: Timestamp.fromMillis(Date.parse('2026-12-09T09:00:00+01:00')),
  status: 'needs-code',
  claudeVerdict: { outcome: 'needs-code', diagnosis: 'The checker rejects a valid form.' },
  resolution: { at: MODEL_AT, by: 'model', note: 'NATIVE: the app is wrong' },
  handling: { answeredAt: MODEL_AT },
  ...overrides,
});

const seed = async (report: Record<string, unknown> = reportOf()) => {
  const batch = db.batch();
  batch.set(db.doc(learnerPath(UID)), { openReports: 1, answeredReports: 1, reportSeq: 1 });
  batch.set(reportRef(), report);
  batch.set(db.doc(lessonPath(UID, 'L01')), lessonSeed);
  batch.set(db.doc(adminReportPath(UID, REPORT_ID)), { ...report, uid: UID });
  await batch.commit();
};

const run = async (argv: string[], gh = vi.fn(async (_args: string[]) => `${URL_7}\n`)) => {
  const log = vi.fn();
  const code = await main([...argv, '--project', 'demo-repentitor'], { db: () => db, gh, log, now: () => NOW });
  return { code, gh, log, lines: log.mock.calls.map((call) => String(call[0])) };
};

const report = async () => (await reportRef().get()).data() as Report;

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'reports');
  db = getFirestore(app);
});

afterEach(async () => {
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

describe('reports list on the emulator', () => {
  test('prints each needs-code mirror in full with the comment and the diagnosis', async () => {
    await seed();
    await db.doc(adminReportPath('learner-2', 'r3')).set({ ...reportOf({ status: 'open', comment: 'An open report.' }), uid: 'learner-2' });
    const { code, lines } = await run(['list']);
    expect(code).toBe(0);
    const output = lines.join('\n');
    expect(output).toContain('The checker refuses my answer.');
    expect(output).toContain('The checker rejects a valid form.');
    expect(output).toContain(`"uid": "${UID}"`);
    expect(output).toContain('"createdAt": "2026-12-09T08:00:00.000Z"');
    expect(output).not.toContain('An open report.');
  });

  test('says so when the queue is empty', async () => {
    const { code, lines } = await run(['list']);
    expect(code).toBe(0);
    expect(lines).toStrictEqual(['no needs-code reports']);
  });
});

describe('reports approve on the emulator', () => {
  test('creates one bug issue with a stubbed gh and records issued with the issue number', async () => {
    await seed();
    const { code, gh, lines } = await run(['approve', UID, REPORT_ID]);
    expect(code).toBe(0);
    expect(gh).toHaveBeenCalledTimes(1);
    const args = gh.mock.calls[0]?.[0] ?? [];
    expect(args.slice(0, 2)).toStrictEqual(['issue', 'create']);
    expect(args[args.indexOf('--label') + 1]).toBe('bug');
    expect(args[args.indexOf('--title') + 1]).toBe('Report on L01 L01-e01: nonsense');
    for (const secret of [UID, REPORT_ID, 'The checker refuses my answer.', 'drinks', 'He ___ his', 'The checker rejects']) {
      expect(args.join('\n')).not.toContain(secret);
    }
    const current = await report();
    expect(current.status).toBe('issued');
    expect(current.resolution).toStrictEqual({ at: NOW, by: 'admin', code: 'issued', issue: 7 });
    expect(current.handling).toStrictEqual({ answeredAt: MODEL_AT });
    expect(lines).toContain(`issued: ${URL_7}`);
  });

  test('--issue records that issue without a second one', async () => {
    await seed();
    const { code, gh } = await run(['approve', UID, REPORT_ID, '--issue', '12']);
    expect(code).toBe(0);
    expect(gh).not.toHaveBeenCalled();
    expect((await report()).resolution).toStrictEqual({ at: NOW, by: 'admin', code: 'issued', issue: 12 });
  });

  test('prints the issue URL and no --issue hint when the report leaves needs-code after the issue exists', async () => {
    await seed();
    const gh = vi.fn(async (_args: string[]) => {
      await reportRef().update({ status: 'fixed' });
      return `${URL_7}\n`;
    });
    const { code, lines } = await run(['approve', UID, REPORT_ID], gh);
    expect(code).toBe(3);
    expect(gh).toHaveBeenCalledTimes(1);
    expect(lines).toContain(`issue created: ${URL_7}`);
    expect(lines).toContain('refused: the report is fixed, not needs-code');
    expect(lines.join('\n')).not.toContain('--issue');
    expect((await report()).status).toBe('fixed');
  });

  test('prints the issue URL and the --issue hint when the report write fails after the issue exists', async () => {
    await seed();
    const transaction = vi.spyOn(db, 'runTransaction').mockRejectedValueOnce(new Error('unavailable'));
    try {
      const { code, gh, lines } = await run(['approve', UID, REPORT_ID]);
      expect(code).toBe(3);
      expect(gh).toHaveBeenCalledTimes(1);
      expect(lines).toContain(`issue created: ${URL_7}`);
      expect(lines).toContain('the report write failed');
      expect(lines.join('\n')).toContain(`approve ${UID} ${REPORT_ID} --issue 7`);
    } finally {
      transaction.mockRestore();
    }
    expect(await report()).toStrictEqual(reportOf());
  });

  test.each(['open', 'limited', 'fixed', 'rejected', 'issued'])('refuses a %s report with no gh call and no write', async (status) => {
    await seed(reportOf({ status }));
    const { code, gh, lines } = await run(['approve', UID, REPORT_ID]);
    expect(code).toBe(1);
    expect(gh).not.toHaveBeenCalled();
    expect(lines).toContain(`refused: the report is ${status}, not needs-code`);
    expect(await report()).toStrictEqual(reportOf({ status }));
  });

  test('refuses an absent report', async () => {
    const { code, gh, lines } = await run(['approve', UID, REPORT_ID]);
    expect(code).toBe(1);
    expect(gh).not.toHaveBeenCalled();
    expect(lines).toContain('refused: the report is absent, not needs-code');
  });
});

describe('reports reject on the emulator', () => {
  test('records rejected with the admin note', async () => {
    await seed();
    const { code, gh } = await run(['reject', UID, REPORT_ID, '--note', 'NATIVE: works as intended']);
    expect(code).toBe(0);
    expect(gh).not.toHaveBeenCalled();
    const current = await report();
    expect(current.status).toBe('rejected');
    expect(current.resolution).toStrictEqual({ at: NOW, by: 'admin', code: 'rejected', note: 'NATIVE: works as intended' });
  });

  test('records rejected without a note', async () => {
    await seed();
    expect((await run(['reject', UID, REPORT_ID])).code).toBe(0);
    expect((await report()).resolution).toStrictEqual({ at: NOW, by: 'admin', code: 'rejected' });
  });

  test.each(['open', 'limited', 'fixed', 'rejected', 'issued'])('refuses a %s report with no write', async (status) => {
    await seed(reportOf({ status }));
    const { code, lines } = await run(['reject', UID, REPORT_ID]);
    expect(code).toBe(1);
    expect(lines).toContain(`refused: the report is ${status}, not needs-code`);
    expect(await report()).toStrictEqual(reportOf({ status }));
  });
});

describe('reports approve after a stubbed model answer', () => {
  const settings = (): ModelSettings => ({
    prices: { [MODEL]: { input: 3, output: 15, cacheWrite5m: 3.75, cacheRead: 0.3 } },
    batchFactor: 0.5,
    limits: LIMITS,
    taskClasses: Object.fromEntries(
      TASK_CLASSES.map((name) => [name, { model: MODEL, effort: 'medium', maxTokens: 8000 }]),
    ) as ModelSettings['taskClasses'],
  });

  const message = (text: string) => ({
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    content: [{ type: 'text', text }],
    stop_reason: 'end_turn',
    stop_details: null,
    usage: {
      input_tokens: 1000,
      output_tokens: 200,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
      output_tokens_details: { thinking_tokens: 50 },
    },
  });

  const harness = () => {
    const stream = vi.fn((_params: unknown, _options?: unknown) => ({
      finalMessage: async () => message(JSON.stringify(NEEDS_CODE)),
      on: () => undefined,
      currentMessage: undefined,
    }));
    const countTokens = vi.fn(async (_params: unknown) => ({ input_tokens: 1234 }));
    const patch = createReportPatch({
      db,
      messages: () => ({ stream, countTokens }) as unknown as MessagesApi,
      allowlist: [MODEL],
      timeoutMs: LIMITS.callTimeoutMs,
      now: () => MODEL_AT,
      isAdmin: async () => false,
      creationTime: async () => Date.parse('2026-12-08T09:00:00+01:00'),
      write: () => undefined,
    });
    return { stream, trigger: createReportTrigger({ db, now: () => MODEL_AT, patch }) };
  };

  const drain = async (trigger: ReturnType<typeof harness>['trigger'], from: DocumentSnapshot): Promise<void> => {
    let last = from;
    for (let event = 0; event < 10; event++) {
      const next = await reportRef().get();
      if (last.updateTime !== undefined && next.updateTime?.isEqual(last.updateTime)) return;
      await trigger(UID, REPORT_ID, last.data() as Report | undefined, next.data() as Report | undefined);
      last = next;
    }
    throw new Error('the trigger did not settle');
  };

  const counters = async () => {
    const learner = (await db.doc(learnerPath(UID)).get()).data();
    return { openReports: learner?.openReports, answeredReports: learner?.answeredReports };
  };

  test('a needs-code answer and a later approve each raise answeredReports by 1', async () => {
    await db.doc(platformConfigPath()).set({ serviceState: 'normal', ...settings() });
    const batch = db.batch();
    batch.set(db.doc(learnerPath(UID)), { displayName: 'Ann', nativeLanguage: 'pl', level: 'B1', interests: [], openReports: 1, reportSeq: 1 });
    const open = reportOf({ status: 'open', claudeVerdict: undefined, resolution: undefined, handling: undefined });
    batch.set(reportRef(), Object.fromEntries(Object.entries(open).filter(([, value]) => value !== undefined)));
    batch.set(db.doc(lessonPath(UID, 'L01')), lessonSeed);
    await batch.commit();
    const { stream, trigger } = harness();

    const created = await reportRef().get();
    await trigger(UID, REPORT_ID, undefined, created.data() as Report);
    await drain(trigger, created);
    expect(stream).toHaveBeenCalledTimes(1);
    expect((await report()).status).toBe('needs-code');
    expect(await counters()).toStrictEqual({ openReports: 1, answeredReports: 1 });
    expect((await db.doc(adminReportPath(UID, REPORT_ID)).get()).exists).toBe(true);

    const queuedReport = await reportRef().get();
    const { code } = await run(['approve', UID, REPORT_ID]);
    expect(code).toBe(0);
    await drain(trigger, queuedReport);
    const current = await report();
    expect(current.status).toBe('issued');
    expect(current.resolution?.issue).toBe(7);
    expect(current.handling?.answeredAt).toBe(NOW);
    expect(await counters()).toStrictEqual({ openReports: 0, answeredReports: 2 });
    expect((await db.doc(adminReportPath(UID, REPORT_ID)).get()).exists).toBe(false);
    expect(stream).toHaveBeenCalledTimes(1);
  });
});
