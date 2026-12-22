import { nextReminderAt } from '@repentitor/core/reminders/next';
import {
  accountPath,
  learnerPath,
  platformConfigPath,
  platformHealthHoursPath,
  statsMonthPath,
  statsSummaryPath,
} from '@repentitor/core/store/paths';
import { SCHEMA_VERSION } from '@repentitor/core/store/version';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore, Transaction } from 'firebase-admin/firestore';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { createReminders } from './reminders.ts';

type Send = Parameters<typeof createReminders>[0]['send'];
type Reminders = { on: boolean; time: string; days: number[]; language?: string; nextAt?: number };

const TZ = 'Europe/Berlin';
const HOUR = 3_600_000;
const DUE_AT = Date.parse('2026-12-09T18:00:00+01:00');
const T = DUE_AT + 20_000;
const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];
const NOT_REGISTERED_FID = 'messaging/installation-id-not-registered';
const NOT_REGISTERED_TOKEN = 'messaging/registration-token-not-registered';

let app: App;
let db: Firestore;

const remindersOf = (overrides: Partial<Reminders> = {}): Reminders => ({ on: true, time: '18:00', days: ALL_DAYS, nextAt: DUE_AT, ...overrides });

const nextOf = (reminders: Reminders, at = T): number | undefined => nextReminderAt(reminders, TZ, at);

const accountOf = async (uid: string) => (await db.doc(accountPath(uid)).get()).data();

const seed = async (
  uid: string,
  {
    reminders = remindersOf(),
    pushTokens = [`fid-${uid}`],
    learner = true,
    months = {},
    summary,
  }: {
    reminders?: Reminders;
    pushTokens?: string[];
    learner?: boolean;
    months?: Record<string, Record<string, { n: number }>>;
    summary?: Record<string, unknown>;
  } = {},
): Promise<void> => {
  const batch = db.batch();
  batch.set(db.doc(accountPath(uid)), { timezone: TZ, reminders, pushTokens });
  if (learner) batch.set(db.doc(learnerPath(uid)), {});
  for (const [month, days] of Object.entries(months)) batch.set(db.doc(statsMonthPath(uid, month)), { schemaVersion: SCHEMA_VERSION, days });
  if (summary) batch.set(db.doc(statsSummaryPath(uid)), { schemaVersion: SCHEMA_VERSION, streak: 0, lastDay: null, ...summary });
  await batch.commit();
};

const delivered: Send = async (fids) => ({ responses: fids.map(() => ({ success: true })) });

const rejecting =
  (codes: Record<string, string>, before: () => Promise<unknown> = async () => undefined): Send =>
  async (fids) => {
    await before();
    return { responses: fids.map((fid) => (codes[fid] ? { success: false, error: { code: codes[fid] } } : { success: true })) };
  };

const runWith = ({ send = vi.fn<Send>(delivered), now = T, log = vi.fn() }: { send?: Send; now?: number; log?: () => void } = {}) =>
  createReminders({ db, send, now: () => now, log })();

const hours = async () => (await db.collection(platformHealthHoursPath()).get()).docs.map((doc) => ({ id: doc.id, data: doc.data() }));

const daysOf = (from: number, to: number): Record<string, { n: number }> =>
  Object.fromEntries(Array.from({ length: to - from + 1 }, (_, index) => [String(from + index).padStart(2, '0'), { n: 1 }]));

const reset = async (): Promise<void> => {
  await Promise.all(['accounts', 'learners'].map((name) => db.recursiveDelete(db.collection(name))));
  await db.doc(platformConfigPath()).delete();
  await db.recursiveDelete(db.collection(platformHealthHoursPath()));
};

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'reminders-schedule');
  db = getFirestore(app);
});

beforeEach(reset);

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await reset();
  await deleteApp(app);
});

describe('Study reminder job: a daily push', () => {
  test('sends to an account whose nextAt has passed and advances nextAt to nextReminderAt', async () => {
    await seed('due');
    const send = vi.fn<Send>(delivered);
    const counts = await runWith({ send });
    expect(send).toHaveBeenCalledExactlyOnceWith(['fid-due'], { title: 'Time to study', body: 'No cards due.' });
    expect((await accountOf('due'))?.reminders.nextAt).toBe(nextOf(remindersOf()));
    expect(counts).toStrictEqual({ sent: 1, skipped: 0, failed: 0 });
  });

  test('a sending run raises fcm.sent and fcm.failed on the hour document', async () => {
    await seed('sent');
    await seed('failed');
    const send: Send = async (fids) => ({ responses: fids.map(() => ({ success: fids[0] === 'fid-sent' })) });
    await runWith({ send });
    expect(await hours()).toStrictEqual([{ id: '2026-12-09T17', data: { fcm: { sent: 1, failed: 1 } } }]);
  });

  test('a run with nothing to send writes no hour document', async () => {
    await runWith();
    await seed('quiet', { pushTokens: [] });
    await runWith();
    expect(await hours()).toStrictEqual([]);
  });

  test.each([
    ['a day with answers', () => seed('quiet', { months: { '2026-12': { '09': { n: 4 } } } })],
    ['a stale nextAt', () => seed('quiet', { reminders: remindersOf({ nextAt: T - HOUR - 1 }) })],
    ['maintenance', () => Promise.all([seed('quiet'), db.doc(platformConfigPath()).set({ serviceState: 'maintenance' })])],
  ])('sends nothing and still advances for %s', async (_name, setUp) => {
    await setUp();
    const send = vi.fn<Send>(delivered);
    const counts = await runWith({ send });
    expect({ calls: send.mock.calls.length, nextAt: (await accountOf('quiet'))?.reminders.nextAt, counts }).toStrictEqual({
      calls: 0,
      nextAt: nextOf(remindersOf()),
      counts: { sent: 0, skipped: 1, failed: 0 },
    });
  });

  test('an account with no push ids is skipped and still advances', async () => {
    await seed('silent', { pushTokens: [] });
    const send = vi.fn<Send>(delivered);
    expect(await runWith({ send })).toStrictEqual({ sent: 0, skipped: 1, failed: 0 });
    expect(send).not.toHaveBeenCalled();
    expect((await accountOf('silent'))?.reminders.nextAt).toBe(nextOf(remindersOf()));
  });

  test('writes nothing for an account without learners/{uid}', async () => {
    await seed('gone', { learner: false });
    const before = await db.doc(accountPath('gone')).get();
    const send = vi.fn<Send>(delivered);
    expect(await runWith({ send })).toStrictEqual({ sent: 0, skipped: 1, failed: 0 });
    const after = await db.doc(accountPath('gone')).get();
    expect(send).not.toHaveBeenCalled();
    expect(after.updateTime?.toMillis()).toBe(before.updateTime?.toMillis());
    expect(after.data()).toStrictEqual(before.data());
  });

  test('removes ids rejected as not registered in the same write that advances nextAt, an id with another error stays', async () => {
    await seed('stale-ids', { pushTokens: ['fid-gone', 'token-gone', 'fid-busy', 'fid-ok'] });
    const send = rejecting({ 'fid-gone': NOT_REGISTERED_FID, 'token-gone': NOT_REGISTERED_TOKEN, 'fid-busy': 'messaging/internal-error' });
    const update = vi.spyOn(Transaction.prototype, 'update');
    expect(await runWith({ send })).toStrictEqual({ sent: 1, skipped: 0, failed: 0 });
    expect(update).toHaveBeenCalledTimes(1);
    expect(Object.keys(update.mock.calls[0]?.[1] ?? {}).sort()).toStrictEqual(['pushTokens', 'reminders.nextAt']);
    expect(await accountOf('stale-ids')).toStrictEqual({
      timezone: TZ,
      reminders: { ...remindersOf(), nextAt: nextOf(remindersOf()) },
      pushTokens: ['fid-busy', 'fid-ok'],
    });
  });

  test('a learner write of time between the query and the transaction wins and only the removal is written', async () => {
    await seed('moved', { pushTokens: ['fid-gone', 'fid-ok'] });
    const moved = remindersOf({ time: '19:00', nextAt: Date.parse('2026-12-09T19:00:00+01:00') });
    const send = rejecting({ 'fid-gone': NOT_REGISTERED_FID }, () => db.doc(accountPath('moved')).update({ reminders: moved }));
    const update = vi.spyOn(Transaction.prototype, 'update');
    await runWith({ send });
    expect(update.mock.calls.map((call) => Object.keys(call[1] ?? {}))).toStrictEqual([['pushTokens']]);
    expect(await accountOf('moved')).toStrictEqual({ timezone: TZ, reminders: moved, pushTokens: ['fid-ok'] });
  });

  test('a learner write of on false with no nextAt removes the rejected id and leaves nextAt absent', async () => {
    await seed('off', { pushTokens: ['fid-gone', 'fid-ok'] });
    const off = { on: false, time: '18:00', days: ALL_DAYS };
    const send = rejecting({ 'fid-gone': NOT_REGISTERED_FID }, () => db.doc(accountPath('off')).update({ reminders: off }));
    await runWith({ send });
    expect(await accountOf('off')).toStrictEqual({ timezone: TZ, reminders: off, pushTokens: ['fid-ok'] });
  });

  test('a write of uiLanguage between the query and the transaction does not stop the advance', async () => {
    await seed('lang');
    const send = rejecting({}, () => db.doc(accountPath('lang')).update({ uiLanguage: 'pl' }));
    await runWith({ send });
    expect(await accountOf('lang')).toStrictEqual({
      timezone: TZ,
      uiLanguage: 'pl',
      reminders: { ...remindersOf(), nextAt: nextOf(remindersOf()) },
      pushTokens: ['fid-lang'],
    });
  });

  test('a thrown send counts failed, removes nothing and still advances', async () => {
    await seed('down', { pushTokens: ['fid-a', 'fid-b'] });
    const send: Send = async () => {
      throw new Error('fcm unavailable');
    };
    expect(await runWith({ send })).toStrictEqual({ sent: 0, skipped: 0, failed: 1 });
    expect(await accountOf('down')).toStrictEqual({
      timezone: TZ,
      reminders: { ...remindersOf(), nextAt: nextOf(remindersOf()) },
      pushTokens: ['fid-a', 'fid-b'],
    });
  });

  test('a push where every id fails counts failed', async () => {
    await seed('all-fail', { pushTokens: ['fid-a'] });
    expect(await runWith({ send: rejecting({ 'fid-a': 'messaging/internal-error' }) })).toStrictEqual({ sent: 0, skipped: 0, failed: 1 });
  });

  test('exits with no write, no query and no send call in hardStop', async () => {
    await seed('stopped');
    await db.doc(platformConfigPath()).set({ serviceState: 'hardStop' });
    const before = await db.doc(accountPath('stopped')).get();
    const collection = vi.spyOn(db, 'collection');
    const send = vi.fn<Send>(delivered);
    const log = vi.fn();
    expect(await runWith({ send, log })).toStrictEqual({ sent: 0, skipped: 0, failed: 0 });
    expect(collection).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledExactlyOnceWith({ severity: 'INFO', message: 'reminders', sent: 0, skipped: 0, failed: 0 });
    vi.restoreAllMocks();
    const after = await db.doc(accountPath('stopped')).get();
    expect(after.updateTime?.toMillis()).toBe(before.updateTime?.toMillis());
  });

  test('pages through 101 due accounts and advances all of them', { timeout: 60_000 }, async () => {
    const stale = remindersOf({ nextAt: T - 2 * HOUR });
    const uids = Array.from({ length: 101 }, (_, index) => `page-${String(index).padStart(3, '0')}`);
    const batch = db.batch();
    for (const uid of uids) {
      batch.set(db.doc(accountPath(uid)), { timezone: TZ, reminders: stale, pushTokens: [] });
      batch.set(db.doc(learnerPath(uid)), {});
    }
    await batch.commit();
    expect(await runWith()).toStrictEqual({ sent: 0, skipped: 101, failed: 0 });
    const next = nextOf(stale);
    const advanced = await db.getAll(...uids.map((uid) => db.doc(accountPath(uid))));
    expect(advanced.filter((snapshot) => snapshot.data()?.reminders.nextAt === next)).toHaveLength(101);
  });

  test('writes one log line per run with the sent, skipped and failed counts and no other field', async () => {
    await seed('sent');
    await seed('skipped', { learner: false });
    await seed('failed');
    const send: Send = async (fids) => {
      if (fids.includes('fid-failed')) throw new Error('fcm unavailable');
      return delivered(fids, { title: '', body: '' });
    };
    const log = vi.fn();
    await runWith({ send, log });
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]?.[0]).toStrictEqual({ severity: 'INFO', message: 'reminders', sent: 1, skipped: 1, failed: 1 });
  });

  test('never creates accounts/{uid}: an account deleted before the transaction stays absent', async () => {
    await seed('deleted');
    const send = rejecting({}, () => db.doc(accountPath('deleted')).delete());
    expect(await runWith({ send })).toStrictEqual({ sent: 1, skipped: 0, failed: 0 });
    expect((await db.doc(accountPath('deleted')).get()).exists).toBe(false);
  });

  test('a transaction error counts failed for that account and the run goes on', async () => {
    await seed('first');
    await seed('second');
    vi.spyOn(db, 'runTransaction').mockRejectedValueOnce(new Error('aborted'));
    expect(await runWith()).toStrictEqual({ sent: 1, skipped: 0, failed: 1 });
    const nextAts = [(await accountOf('first'))?.reminders.nextAt, (await accountOf('second'))?.reminders.nextAt].sort();
    expect(nextAts).toStrictEqual([DUE_AT, nextOf(remindersOf())]);
  });

  test('a learner write that breaks the schedule after a fresh nextAt sends once and removes nextAt', async () => {
    await seed('broken');
    await db.doc(accountPath('broken')).update({ 'reminders.time': 'xx' });
    const send = vi.fn<Send>(delivered);
    expect(await runWith({ send })).toStrictEqual({ sent: 1, skipped: 0, failed: 0 });
    expect(await runWith({ send })).toStrictEqual({ sent: 0, skipped: 0, failed: 0 });
    expect(send).toHaveBeenCalledOnce();
    expect((await accountOf('broken'))?.reminders.nextAt).toBeUndefined();
  });

  test.each([
    ['an invalid timezone', { timezone: 'Not/AZone' }],
    ['a non-list days', { 'reminders.days': 'x' }],
  ])('a stale nextAt with %s is skipped once and nextAt is removed', async (_name, change) => {
    await seed('broken', { reminders: remindersOf({ nextAt: T - HOUR - 1 }) });
    await db.doc(accountPath('broken')).update(change);
    const send = vi.fn<Send>(delivered);
    expect(await runWith({ send })).toStrictEqual({ sent: 0, skipped: 1, failed: 0 });
    expect(await runWith({ send })).toStrictEqual({ sent: 0, skipped: 0, failed: 0 });
    expect(send).not.toHaveBeenCalled();
    expect((await accountOf('broken'))?.reminders.nextAt).toBeUndefined();
  });

  test('a fresh nextAt with an invalid timezone sends nothing, counts no failure and removes nextAt in one run', async () => {
    await seed('broken');
    await db.doc(accountPath('broken')).update({ timezone: 'Not/AZone' });
    const send = vi.fn<Send>(delivered);
    expect(await runWith({ send })).toStrictEqual({ sent: 0, skipped: 1, failed: 0 });
    expect(send).not.toHaveBeenCalled();
    expect((await accountOf('broken'))?.reminders.nextAt).toBeUndefined();
    expect(await hours()).toStrictEqual([]);
  });
});

describe('platform/config left in the emulator by an earlier test file', () => {
  beforeAll(async () => {
    await db.doc(platformConfigPath()).set({ serviceState: 'maintenance' });
  });

  test('is removed before a test, so a due account gets the push', async () => {
    await seed('due');
    expect(await runWith()).toStrictEqual({ sent: 1, skipped: 0, failed: 0 });
  });
});

describe('Reminder status', () => {
  const STATUS_MONTHS = { '2026-12': { '06': { n: 2 }, '07': { n: 1 }, '08': { n: 5 } } };
  const STATUS_SUMMARY = { at: Date.parse('2026-12-07T09:00:00+01:00'), due: 40, hard: 1, forecast: [1, 2, 4, 8, 16, 32, 64] };

  const bodyFor = async (now = T): Promise<{ title: string; body: string } | undefined> => {
    const send = vi.fn<Send>(delivered);
    await runWith({ send, now });
    return send.mock.calls[0]?.[1];
  };

  test('pl with streak 3, due from forecast at offset 2 and hard 1 gives the Polish text', async () => {
    await seed('pl', { reminders: remindersOf({ language: 'pl' }), months: STATUS_MONTHS, summary: STATUS_SUMMARY });
    expect(await bodyFor()).toStrictEqual({ title: 'Czas na naukę', body: 'Seria: 3 dni. 7 kart do powtórki. 1 trudne zadanie.' });
  });

  test('an unknown language gives the English text', async () => {
    await seed('de', { reminders: remindersOf({ language: 'de' }), months: STATUS_MONTHS, summary: STATUS_SUMMARY });
    expect(await bodyFor()).toStrictEqual({ title: 'Time to study', body: '3 day streak. 7 cards due. 1 tricky task.' });
  });

  test.each([
    ['without forecast', { at: Date.parse('2026-12-07T09:00:00+01:00'), due: 5, hard: 0 }],
    ['with at 8 days old', { at: Date.parse('2026-12-01T09:00:00+01:00'), due: 5, hard: 0, forecast: [1, 1, 1, 1, 1, 1, 1] }],
  ])('due is summary.due %s, and empty streak and hard parts leave no extra spaces', async (_name, summary) => {
    await seed('fallback', { summary });
    expect((await bodyFor())?.body).toBe('5 cards due.');
  });

  test('on the 1st with answers through the whole last month, the streak counts the previous months', async () => {
    const first = Date.parse('2026-12-01T18:00:20+01:00');
    await seed('across', {
      reminders: remindersOf({ nextAt: Date.parse('2026-12-01T18:00:00+01:00') }),
      months: { '2026-11': daysOf(1, 30), '2026-10': daysOf(31, 31) },
    });
    expect((await bodyFor(first))?.body).toBe('31 day streak. No cards due.');
  });
});
