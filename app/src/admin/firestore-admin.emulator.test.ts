import { assertFails, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { statisticsWindow } from '@repentitor/core/platform/stats';
import { issueText } from '@repentitor/core/report/issue';
import {
  adminReportPath,
  auditLogPath,
  learnerPath,
  lessonPath,
  platformConfigPath,
  platformDayPath,
  platformHealthHourPath,
  platformHealthPath,
  platformUsageMonthPath,
  platformUsagePath,
  reportPath,
  sourcePath,
  syncFailurePath,
} from '@repentitor/core/store/paths';
import { TASK_CLASSES } from '@repentitor/core/store/platform-config';
import { utcDay, utcMonth } from '@repentitor/core/store/usage';
import { type DocumentData, doc, type Firestore, setDoc, Timestamp } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { REPORT_LIST_LENGTH } from '../profile/firestore-profile.ts';
import { firestoreAdminPort, PAGE_LENGTH } from './firestore-admin.ts';
import type { AdminReport } from './port.ts';

const BASE = 1_790_000_000;

const noCall = async (): Promise<unknown> => undefined;

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-repentitor' });
});

beforeEach(async () => {
  await env.clearFirestore();
});

afterAll(async () => {
  await env?.cleanup();
});

const portOf = (db: Firestore) => firestoreAdminPort(db, noCall);
const adminDb = () => env.authenticatedContext('admin1', { admin: true }).firestore() as unknown as Firestore;
const seed = (id: string, data: DocumentData) => env.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), auditLogPath(id)), data));

const entry = (n: number, extra: DocumentData = {}) => ({
  at: new Timestamp(BASE + n, 0),
  action: 'setBudget',
  actor: 'admin',
  actorUid: 'admin1',
  subjectUid: 'u1',
  details: { limit: n, mode: 'hardStop' },
  result: 'ok',
  ...extra,
});

describe('firestoreAdminPort', () => {
  it('returns the newest 50 entries first and the rest on the next page', async () => {
    for (let n = 0; n <= PAGE_LENGTH; n++) await seed(`e${String(n).padStart(2, '0')}`, entry(n));
    const port = portOf(adminDb());

    const first = await port.auditLog();
    expect(first.entries).toHaveLength(PAGE_LENGTH);
    expect(first.entries[0]?.id).toBe('e50');
    expect(first.entries[0]?.at).toBe((BASE + 50) * 1000);
    expect(first.entries.at(-1)?.id).toBe('e01');
    expect(first.next).not.toBeNull();

    const second = await port.auditLog(first.next ?? undefined);
    expect(second.entries.map(({ id }) => id)).toEqual(['e00']);
    expect(second.next).toBeNull();
  });

  it('returns every field of an entry', async () => {
    const { actorUid: _actorUid, ...byBudget } = entry(1, { actor: 'budget', result: { failed: 'internal' } });
    const { subjectUid: _subjectUid, ...withoutSubject } = entry(2, { result: 'pending' });
    await seed('a1', byBudget);
    await seed('a2', withoutSubject);
    const { entries, next } = await portOf(adminDb()).auditLog();

    expect(next).toBeNull();
    expect(entries).toEqual([
      {
        id: 'a2',
        at: (BASE + 2) * 1000,
        action: 'setBudget',
        actor: 'admin',
        actorUid: 'admin1',
        details: { limit: 2, mode: 'hardStop' },
        result: 'pending',
      },
      {
        id: 'a1',
        at: (BASE + 1) * 1000,
        action: 'setBudget',
        actor: 'budget',
        subjectUid: 'u1',
        details: { limit: 1, mode: 'hardStop' },
        result: { failed: 'internal' },
      },
    ]);
  });

  it('reads an admin entry whose actorUid was cleared as a row', async () => {
    const { actorUid: _actorUid, ...cleared } = entry(1);
    await seed('c1', cleared);
    const { entries } = await portOf(adminDb()).auditLog();

    expect(entries).toEqual([
      {
        id: 'c1',
        at: (BASE + 1) * 1000,
        action: 'setBudget',
        actor: 'admin',
        subjectUid: 'u1',
        details: { limit: 1, mode: 'hardStop' },
        result: 'ok',
      },
    ]);
  });

  it('returns an empty list for an empty log', async () => {
    expect(await portOf(adminDb()).auditLog()).toEqual({ entries: [], next: null });
  });

  it('rejects an entry that does not match the schema', async () => {
    await seed('bad', entry(1, { extra: 'x' }));
    await expect(portOf(adminDb()).auditLog()).rejects.toThrow();
  });

  it('is refused without the admin claim', async () => {
    const learner = env.authenticatedContext('u1').firestore() as unknown as Firestore;
    await assertFails(portOf(learner).auditLog());
  });
});

describe('firestoreAdminPort registration', () => {
  const now = Date.now();
  const config = { serviceState: 'normal', switches: { registration: 'open' }, limits: { registrationClose: 32, accountCap: 5 } };
  const usage = (current: Record<string, unknown>) => ({ current: { month: utcMonth(now), cost: 0, reservations: {}, ...current } });
  const seedPlatform = (path: string, data: DocumentData) => env.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), path), data));
  const read = () => portOf(adminDb()).registration();

  it('reads an open switch with no refusal', async () => {
    await seedPlatform(platformConfigPath(), config);
    await seedPlatform(platformUsagePath(), usage({ cost: 31.99 }));
    expect(await read()).toEqual({ state: 'open', refusal: undefined });
  });

  it('reads an open switch without a usage document', async () => {
    await seedPlatform(platformConfigPath(), config);
    expect(await read()).toEqual({ state: 'open', refusal: undefined });
  });

  it('reads an absent config as closed', async () => {
    expect(await read()).toEqual({ state: 'closed', refusal: 'switch' });
  });

  it('reads a closed switch as closed', async () => {
    await seedPlatform(platformConfigPath(), { ...config, switches: { registration: 'closed' } });
    expect(await read()).toEqual({ state: 'closed', refusal: 'switch' });
  });

  it('names the registration close when the spent cost has reached it', async () => {
    await seedPlatform(platformConfigPath(), config);
    await seedPlatform(platformUsagePath(), usage({ cost: 32 }));
    expect(await read()).toEqual({ state: 'open', refusal: 'close' });
  });

  it('names the account cap when the day has reached it', async () => {
    await seedPlatform(platformConfigPath(), config);
    await seedPlatform(platformUsagePath(), usage({ signUps: { [utcDay(now)]: 5 } }));
    expect(await read()).toEqual({ state: 'open', refusal: 'cap' });
  });

  it('names the service state when it is not normal', async () => {
    await seedPlatform(platformConfigPath(), { ...config, serviceState: 'hardStop' });
    expect(await read()).toEqual({ state: 'open', refusal: 'serviceState' });
  });

  it('is refused without the admin claim', async () => {
    const learner = env.authenticatedContext('u1').firestore() as unknown as Firestore;
    await assertFails(portOf(learner).registration());
  });

  it('sends the change through the callable', async () => {
    const call = vi.fn(noCall);
    await firestoreAdminPort(adminDb(), call).setRegistration('closed');
    expect(call).toHaveBeenCalledWith('setRegistration', { state: 'closed' });
  });
});

describe('firestoreAdminPort service state', () => {
  const seedConfig = (data: DocumentData) => env.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), platformConfigPath()), data));
  const read = () => firestoreAdminPort(adminDb(), noCall).serviceState();

  it('reads the state and the newest setServiceState entry', async () => {
    await seedConfig({ serviceState: 'maintenance' });
    await seed('old', entry(1, { action: 'setServiceState', details: { state: 'hardStop', from: 'normal' } }));
    await seed('mid', entry(3, { action: 'setBudget' }));
    const { actorUid: _actorUid, ...byBudget } = entry(2, {
      action: 'setServiceState',
      actor: 'budget',
      details: { state: 'maintenance', from: 'hardStop' },
    });
    await seed('new', byBudget);
    expect(await read()).toEqual({ state: 'maintenance', setBy: { actor: 'budget', at: (BASE + 2) * 1000 } });
  });

  it('reads a state that nobody set', async () => {
    await seedConfig({ serviceState: 'hardStop' });
    expect(await read()).toEqual({ state: 'hardStop', setBy: undefined });
  });

  it('reads an absent config as normal', async () => {
    expect(await read()).toEqual({ state: 'normal', setBy: undefined });
  });

  it('still reads the state when the entry query fails', async () => {
    await seedConfig({ serviceState: 'hardStop' });
    await seed('new', entry(2, { action: 'setServiceState' }));
    const learner = env.authenticatedContext('u1').firestore() as unknown as Firestore;
    expect(await firestoreAdminPort(learner, noCall).serviceState()).toEqual({ state: 'hardStop', setBy: undefined });
  });

  it('sends the change through the callable', async () => {
    const call = vi.fn(noCall);
    await firestoreAdminPort(adminDb(), call).setServiceState('hardStop');
    expect(call).toHaveBeenCalledWith('setServiceState', { state: 'hardStop' });
  });
});

describe('firestoreAdminPort platformDays', () => {
  const seedDay = (day: string, data: DocumentData) =>
    env.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), platformDayPath(day)), data));

  const telemetry = {
    sessions: { quick: 2, hard: 1 },
    answers: { vocab: { correct: 5, skip: 1 }, cloze: { typo: 2 } },
    hints: { l1: 3, l2: 1 },
    ask: 2,
    reports: 1,
  };
  const full = {
    active: 4,
    telemetry,
    weekActive: 7,
    modelLearners: 2,
    funnel: { created: 5, onboarded: 4, answered: 3, finished: 2 },
  };
  const minimal = { active: 6, telemetry: {} };

  it('returns the existing days in the given order with every field', async () => {
    await seedDay('2026-12-12', minimal);
    await seedDay('2026-12-10', full);
    const rows = await firestoreAdminPort(adminDb(), noCall).platformDays(['2026-12-10', '2026-12-11', '2026-12-12']);

    expect(rows).toEqual([
      { day: '2026-12-10', ...full },
      { day: '2026-12-12', ...minimal },
    ]);
  });

  it('rejects a day that does not match the schema', async () => {
    await seedDay('2026-12-10', { ...full, uid: 'u1' });
    await expect(firestoreAdminPort(adminDb(), noCall).platformDays(['2026-12-10'])).rejects.toThrow();
  });

  it('is refused without the admin claim', async () => {
    const learner = env.authenticatedContext('u1').firestore() as unknown as Firestore;
    await assertFails(firestoreAdminPort(learner, noCall).platformDays(['2026-12-10']));
  });
});

const UID = 'u1';

const learnerDb = () => env.authenticatedContext(UID).firestore() as unknown as Firestore;

const seedAt = (path: string, data: DocumentData) => env.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), path), data));

const reportData = (extra: DocumentData = {}) => ({
  key: 'L01:a1',
  lessonId: 'L01',
  kind: 'item',
  targetId: 'a1',
  reason: 'wrong-answer',
  comment: 'The answer is wrong.',
  userAnswer: 'cat',
  verdict: 'wrong',
  snapshot: null,
  createdAt: new Timestamp(BASE, 0),
  status: 'open',
  ...extra,
});

const seedMirror = (reportId: string, extra: DocumentData = {}, uid = UID) => seedAt(adminReportPath(uid, reportId), { ...reportData(extra), uid });

const row = (extra: Partial<AdminReport> = {}): AdminReport => ({
  uid: UID,
  id: 'r1',
  key: 'L01:a1',
  reason: 'wrong-answer',
  status: 'open',
  createdAt: BASE * 1000,
  comment: 'The answer is wrong.',
  userAnswer: 'cat',
  verdict: 'wrong',
  ...extra,
});

describe('reportQueue', () => {
  const seedPage = async (broken?: number) => {
    for (let n = 1; n <= PAGE_LENGTH + 1; n++)
      await seedMirror(`r${n}`, { createdAt: new Timestamp(BASE + n, 0), ...(n === broken ? { extra: 'x' } : {}) });
  };

  it('returns every mirror with uid and id, newest first', async () => {
    await seedMirror('r1', { createdAt: new Timestamp(BASE + 1, 0) });
    await seedMirror('r2', { createdAt: new Timestamp(BASE + 3, 0), status: 'needs-code' }, 'u2');
    await seedMirror('r3', { createdAt: new Timestamp(BASE + 2, 0) });

    const { entries, next } = await portOf(adminDb()).reportQueue();

    expect(entries.map(({ uid, id }) => `${uid}/${id}`)).toEqual(['u2/r2', 'u1/r3', 'u1/r1']);
    expect(entries[0]).toEqual(row({ uid: 'u2', id: 'r2', status: 'needs-code', createdAt: (BASE + 3) * 1000 }));
    expect(next).toBeNull();
  });

  it('gives each entry the native language of its own account', async () => {
    await seedAt(learnerPath(UID), { nativeLanguage: 'pl' });
    await seedAt(learnerPath('u2'), { nativeLanguage: 'de' });
    await seedMirror('r1', { createdAt: new Timestamp(BASE + 1, 0) });
    await seedMirror('r2', { createdAt: new Timestamp(BASE + 2, 0) }, 'u2');

    const { entries } = await portOf(adminDb()).reportQueue();

    expect(entries.map(({ uid, nativeLanguage }) => [uid, nativeLanguage])).toEqual([
      ['u2', 'de'],
      ['u1', 'pl'],
    ]);
  });

  it('gives no native language to a mirror without a learner document', async () => {
    await seedMirror('r1');

    const { entries } = await portOf(adminDb()).reportQueue();

    expect(entries).toEqual([row()]);
    expect(entries[0]).not.toHaveProperty('nativeLanguage');
  });

  it('returns the newest 50 mirrors first and the rest on the next page', async () => {
    await seedPage();
    const port = portOf(adminDb());

    const first = await port.reportQueue();
    expect(first.entries.map(({ id }) => id)).toEqual(Array.from({ length: PAGE_LENGTH }, (_, index) => `r${PAGE_LENGTH + 1 - index}`));
    expect(first.next).not.toBeNull();

    const second = await port.reportQueue(first.next ?? undefined);
    expect(second.entries.map(({ id }) => id)).toEqual(['r1']);
    expect(second.next).toBeNull();
  });

  it('returns no cursor when the mirrors fill exactly one page', async () => {
    for (let n = 1; n <= PAGE_LENGTH; n++) await seedMirror(`r${n}`, { createdAt: new Timestamp(BASE + n, 0) });

    const { entries, next } = await portOf(adminDb()).reportQueue();

    expect(entries).toHaveLength(PAGE_LENGTH);
    expect(next).toBeNull();
  });

  it('keeps the cursor when a mirror of a full page does not match the schema', async () => {
    await seedPage(10);
    const { entries, next } = await portOf(adminDb()).reportQueue();

    expect(entries).toHaveLength(PAGE_LENGTH - 1);
    expect(next).not.toBeNull();
  });

  it('returns the diagnosis and the resolution of a mirror', async () => {
    await seedMirror('r1', {
      claudeVerdict: { outcome: 'needs-code', diagnosis: 'The checker ignores case.' },
      resolution: { at: 5, by: 'code', code: 'missing', note: 'Needs a code fix.', issue: 12 },
    });

    expect((await portOf(adminDb()).reportQueue()).entries[0]).toEqual(
      row({ diagnosis: 'The checker ignores case.', resolution: { at: 5, code: 'missing', issue: 12, note: 'Needs a code fix.' } }),
    );
  });

  it('returns an empty page for an empty queue', async () => {
    expect(await portOf(adminDb()).reportQueue()).toEqual({ entries: [], next: null });
  });

  it('skips a mirror that does not match the schema', async () => {
    await seedMirror('r1', { extra: 'x' });
    await seedMirror('r2', { createdAt: new Timestamp(BASE + 1, 0) });
    expect((await portOf(adminDb()).reportQueue()).entries.map(({ id }) => id)).toEqual(['r2']);
  });

  it('is refused without the admin claim', async () => {
    await assertFails(portOf(learnerDb()).reportQueue());
  });
});

describe('accountReports', () => {
  it('reads r42 down to r3 of a learner with reportSeq 42', async () => {
    await seedAt(learnerPath(UID), { reportSeq: 42 });
    for (let n = 1; n <= 42; n++) await seedAt(reportPath(UID, n), reportData({ createdAt: new Timestamp(BASE + n, 0) }));

    const reports = await portOf(adminDb()).accountReports(UID);

    expect(reports).toHaveLength(REPORT_LIST_LENGTH);
    expect(reports.map(({ id }) => id)).toEqual(Array.from({ length: REPORT_LIST_LENGTH }, (_, index) => `r${42 - index}`));
    expect(reports[0]).toEqual(row({ id: 'r42', createdAt: (BASE + 42) * 1000, uid: UID }));
    expect(reports.at(-1)?.id).toBe('r3');
  });

  it('gives a report the native language of the learner', async () => {
    await seedAt(learnerPath(UID), { reportSeq: 1, nativeLanguage: 'pl' });
    await seedAt(reportPath(UID, 1), reportData());

    expect(await portOf(adminDb()).accountReports(UID)).toEqual([row({ nativeLanguage: 'pl' })]);
  });

  it('returns only the reports that exist', async () => {
    await seedAt(learnerPath(UID), { reportSeq: 3 });
    await seedAt(reportPath(UID, 3), reportData());
    await seedAt(reportPath(UID, 1), reportData());

    expect((await portOf(adminDb()).accountReports(UID)).map(({ id }) => id)).toEqual(['r3', 'r1']);
  });

  it('skips a report that does not match the schema', async () => {
    await seedAt(learnerPath(UID), { reportSeq: 2 });
    await seedAt(reportPath(UID, 2), reportData({ extra: 'x' }));
    await seedAt(reportPath(UID, 1), reportData());

    expect((await portOf(adminDb()).accountReports(UID)).map(({ id }) => id)).toEqual(['r1']);
  });

  it('returns an empty list with reportSeq 0', async () => {
    await seedAt(learnerPath(UID), { reportSeq: 0 });
    expect(await portOf(adminDb()).accountReports(UID)).toEqual([]);
  });

  it('returns an empty list for a missing learner', async () => {
    expect(await portOf(adminDb()).accountReports('nobody')).toEqual([]);
  });

  it('is refused without the admin claim', async () => {
    await seedAt(learnerPath('u2'), { reportSeq: 1 });
    await assertFails(portOf(learnerDb()).accountReports('u2'));
  });
});

describe('accountSources', () => {
  const FIRST = 'a'.repeat(64);
  const SECOND = 'b'.repeat(64);
  const MISSING = 'c'.repeat(64);

  it('reads each source of the account by path and skips a missing one', async () => {
    await seedAt(sourcePath(UID, FIRST), { docId: 'doc-1', sync: { title: 'Notes', result: 'ok', failedRuns: 0 } });
    await seedAt(sourcePath(UID, SECOND), { docId: 'doc-2', sync: { paused: true } });

    const sources = await portOf(adminDb()).accountSources(UID, [FIRST, MISSING, SECOND]);

    expect(sources.map(({ id }) => id)).toEqual([FIRST, SECOND]);
    expect(sources[0]).toMatchObject({ title: 'Notes', result: 'ok' });
    expect(sources[1]).toMatchObject({ paused: true });
  });

  it('is refused for a learner who reads the source of another account', async () => {
    await seedAt(sourcePath('u2', FIRST), { docId: 'doc-1', sync: {} });
    await assertFails(portOf(learnerDb()).accountSources('u2', [FIRST]));
  });
});

describe('issueText', () => {
  it('reads the lesson by path and returns the core issue text', async () => {
    const lesson = { items: [{ id: 'a1', kind: 'vocab' }] };
    await seedAt(lessonPath(UID, 'L01'), lesson);

    const text = await portOf(adminDb()).issueText(row());

    expect(text).toEqual(issueText({ key: 'L01:a1', reason: 'wrong-answer' }, lesson));
    expect(text.body).toContain('Item kind: `vocab`');
  });

  it('returns the text without a kind when the lesson is missing', async () => {
    expect(await portOf(adminDb()).issueText(row())).toEqual(issueText({ key: 'L01:a1', reason: 'wrong-answer' }, undefined));
  });

  it('reads no lesson for an own word', async () => {
    const own = row({ key: 'own:w1' });
    expect(await portOf(learnerDb()).issueText(own)).toEqual(issueText({ key: 'own:w1', reason: 'wrong-answer' }, undefined));
  });

  it('is refused without the admin claim', async () => {
    await seedAt(lessonPath(UID, 'L01'), { items: [] });
    await assertFails(portOf(env.authenticatedContext('u2').firestore() as unknown as Firestore).issueText(row()));
  });
});

describe('firestoreAdminPort limits', () => {
  const limits = { dailyRequests: 200, monthCost: 4, burstPerMinute: 10, weekOneCost: 1, weekOneDays: 7, learnerShare: 0.5, callTimeoutMs: 60_000 };
  const seedConfig = (data: DocumentData) => env.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), platformConfigPath()), data));

  it('reads the limits of the config', async () => {
    await seedConfig({ serviceState: 'normal', limits });
    expect(await portOf(adminDb()).limits()).toEqual(limits);
  });

  it('reads an absent config as undefined', async () => {
    expect(await portOf(adminDb()).limits()).toBeUndefined();
  });

  it('reads a config without valid limits as undefined', async () => {
    await seedConfig({ limits: { dailyRequests: 'many' } });
    expect(await portOf(adminDb()).limits()).toBeUndefined();
  });
});

describe('firestoreAdminPort models', () => {
  const price = { input: 1, output: 5, cacheWrite5m: 1.25, cacheRead: 0.1 };
  const taskClass = { model: 'model-b', effort: 'medium', maxTokens: 1000 };
  const taskClasses = Object.fromEntries(TASK_CLASSES.map((name) => [name, taskClass]));
  const seedConfig = (data: DocumentData) => env.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), platformConfigPath()), data));

  it('reads the switch, the sorted priced models and the task classes', async () => {
    await seedConfig({ switches: { modelFeatures: 'off' }, prices: { 'model-b': price, 'model-a': price }, taskClasses });
    expect(await portOf(adminDb()).models()).toEqual({ features: 'off', models: ['model-a', 'model-b'], taskClasses });
  });

  it('reads an absent switch as on', async () => {
    await seedConfig({ prices: { 'model-a': price }, taskClasses });
    expect((await portOf(adminDb()).models()).features).toBe('on');
  });

  it('rejects a config without task classes', async () => {
    await seedConfig({ prices: { 'model-a': price } });
    await expect(portOf(adminDb()).models()).rejects.toThrow();
  });
});

describe('firestoreAdminPort statistics', () => {
  const window = statisticsWindow(Date.parse('2026-12-14T12:00:00Z'));
  const seedPlatform = (path: string, data: DocumentData) => env.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), path), data));
  const dayDocument = (active: number, extra: DocumentData = {}) => ({ active, telemetry: {}, ...extra });
  const read = () => firestoreAdminPort(adminDb(), noCall).statistics(window);

  it('reads the usage, the closed month and the days of the window', async () => {
    await seedPlatform(platformUsagePath(), { current: { month: '2026-12', cost: 3.5, adminCost: 0.5, reservations: {} } });
    await seedPlatform(platformUsageMonthPath('2026-11'), {
      cost: 12,
      hours: { '2026-11-20T10': { cost: 1, adminCost: 0, requests: 4, failed: {} } },
    });
    await seedPlatform(platformDayPath('2026-11-15'), dayDocument(2));
    await seedPlatform(platformDayPath('2026-12-13'), dayDocument(7, { weekActive: 9, modelLearners: 5 }));
    const { usage, closed, days } = await read();

    expect(usage?.current).toMatchObject({ month: '2026-12', cost: 3.5, adminCost: 0.5 });
    expect(closed).toEqual({ cost: 12, hours: { '2026-11-20T10': { cost: 1, adminCost: 0, requests: 4, failed: {} } } });
    expect(days).toEqual({
      '2026-11-15': dayDocument(2),
      '2026-12-13': dayDocument(7, { weekActive: 9, modelLearners: 5 }),
    });
  });

  it('returns no days outside the window', async () => {
    await seedPlatform(platformDayPath('2026-11-14'), dayDocument(1));
    await seedPlatform(platformDayPath('2026-11-15'), dayDocument(2));
    await seedPlatform(platformDayPath('2026-12-14'), dayDocument(3));
    await seedPlatform(platformDayPath('2026-12-15'), dayDocument(4));
    expect(Object.keys((await read()).days)).toEqual(['2026-11-15', '2026-12-14']);
  });

  it('reads absent documents as undefined and no days', async () => {
    expect(await read()).toEqual({ usage: undefined, closed: undefined, days: {} });
  });

  it('rejects a day document that does not match the schema', async () => {
    await seedPlatform(platformDayPath('2026-12-13'), { active: -1, telemetry: {} });
    await expect(read()).rejects.toThrow();
  });

  it('is refused without the admin claim', async () => {
    const learner = env.authenticatedContext('u1').firestore() as unknown as Firestore;
    await assertFails(firestoreAdminPort(learner, noCall).statistics(window));
  });
});

describe('firestoreAdminPort health', () => {
  const AT = Date.parse('2026-12-14T10:30:00Z');
  const seedPlatform = (path: string, data: DocumentData) => env.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), path), data));
  const read = () => firestoreAdminPort(adminDb(), noCall).health(AT);

  it('reads the config, the counters, the usage hours of both months and the failed syncs', async () => {
    await seedPlatform(platformConfigPath(), { serviceState: 'maintenance', switches: { registration: 'open', modelFeatures: 'off' } });
    await seedPlatform(platformHealthPath(), {
      dailySumAt: 1_000,
      imports: { oldestDeferredAt: 2_000 },
      budget: { ratio: 0.8, at: 3_000, costIntervalStart: 4_000 },
    });
    await seedPlatform(platformUsagePath(), {
      current: {
        month: '2026-12',
        cost: 1,
        importPool: { day: '2026-12-14', cost: 0, waiting: 3 },
        hours: { '2026-12-14T09': { cost: 0, adminCost: 0, requests: 2, failed: {} } },
        reservations: {},
      },
    });
    await seedPlatform(platformHealthHourPath('2026-12-14T09'), { sync: { ok: 2 } });
    await seedPlatform(syncFailurePath('u1'), {
      sources: { 'doc-1': { cause: 'emptyBody', failedRuns: 2, paused: true, at: new Timestamp(BASE, 0), held: { s1: null } } },
    });
    const input = await read();

    expect(input).toEqual({
      project: 'demo-repentitor',
      serviceState: 'maintenance',
      modelFeatures: 'off',
      registration: 'open',
      dailySumAt: 1_000,
      budget: { ratio: 0.8, at: 3_000 },
      waiting: 3,
      oldestDeferredAt: 2_000,
      hours: { '2026-12-14T09': { sync: { ok: 2 } } },
      usageHours: { '2026-12-14T09': { cost: 0, adminCost: 0, requests: 2, failed: {} } },
      failedSyncs: [{ uid: 'u1', sourceId: 'doc-1', cause: 'emptyBody', failedRuns: 2, paused: true, at: BASE * 1000, held: 1 }],
    });
  });

  it('returns the hours inside the window only', async () => {
    await seedPlatform(platformHealthHourPath('2026-12-13T10'), { sync: { ok: 1 } });
    await seedPlatform(platformHealthHourPath('2026-12-13T11'), { sync: { ok: 2 } });
    await seedPlatform(platformHealthHourPath('2026-12-14T10'), { sync: { ok: 3 } });
    expect(Object.keys((await read()).hours)).toEqual(['2026-12-13T11', '2026-12-14T10']);
  });

  it('reads the previous month when the window crosses a month', async () => {
    await seedPlatform(platformUsagePath(), { current: { month: '2027-01', cost: 0, reservations: {} } });
    await seedPlatform(platformUsageMonthPath('2026-12'), {
      cost: 5,
      hours: { '2026-12-31T23': { cost: 0, adminCost: 0, requests: 6, failed: { api: 1 } } },
    });
    const input = await firestoreAdminPort(adminDb(), noCall).health(Date.parse('2027-01-01T05:00:00Z'));
    expect(Object.keys(input.usageHours)).toEqual(['2026-12-31T23']);
  });

  it('reads absent documents as an empty input', async () => {
    expect(await read()).toEqual({
      project: 'demo-repentitor',
      serviceState: 'normal',
      modelFeatures: 'on',
      registration: 'closed',
      dailySumAt: undefined,
      budget: undefined,
      waiting: 0,
      oldestDeferredAt: undefined,
      hours: {},
      usageHours: {},
      failedSyncs: [],
    });
  });

  it('is refused without the admin claim', async () => {
    const learner = env.authenticatedContext('u1').firestore() as unknown as Firestore;
    await assertFails(firestoreAdminPort(learner, noCall).health(AT));
  });
});
