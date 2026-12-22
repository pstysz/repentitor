import { platformConfigPath, platformHealthHourPath, platformHealthHoursPath, platformHealthPath } from '@repentitor/core/store/paths';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore } from 'firebase-admin/firestore';
import type { LogEntry } from 'firebase-functions/logger';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { createBudgetHandler } from './budget.ts';
import { type CloudScheduler, SchedulerFailure } from './service-state.ts';

const NOW = 1_797_292_800_000;
const PERIOD = '2026-12-01T08:00:00Z';
const PERIOD_MS = Date.parse(PERIOD);
const LIMITS = { budgetMaintenance: 0.8, budgetHardStop: 1 };

let app: App;
let db: Firestore;

const configRef = () => db.doc(platformConfigPath());
const healthRef = () => db.doc(platformHealthPath());
const configOf = async () => (await configRef().get()).data();
const errorsOf = async () => (await db.doc(platformHealthHourPath('2026-12-15T00')).get()).data();
const healthOf = async () => (await healthRef().get()).data();
const entries = async (): Promise<Record<string, unknown>[]> => (await db.collection('auditLog').get()).docs.map((doc) => doc.data());
const setConfig = (serviceState: string, limits: Record<string, unknown> = LIMITS): Promise<unknown> =>
  configRef().set({ serviceState, limits, switches: { registration: 'open' } });

const messageOf = (ratio: number, costIntervalStart = PERIOD) => ({
  budgetDisplayName: 'RepENtitor',
  alertThresholdExceeded: 0.8,
  costAmount: ratio * 20,
  costIntervalStart,
  budgetAmount: 20,
  budgetAmountType: 'SPECIFIED_AMOUNT',
  currencyCode: 'USD',
});

const setup = (pause: () => Promise<void> = async () => {}) => {
  const lines: LogEntry[] = [];
  const seen: unknown[] = [];
  const scheduler: CloudScheduler = {
    pause: vi.fn(async () => {
      seen.push((await configOf())?.serviceState);
      await pause();
    }),
    resume: vi.fn(async () => {}),
  };
  const handler = createBudgetHandler({ db, scheduler, now: () => NOW, write: (entry) => lines.push(entry) });
  return { lines, seen, scheduler, run: (data: unknown) => handler(() => data) };
};

const budgetLine = (ratio: number, state: string) => ({ severity: 'INFO', message: 'budgetMessage', ratio, state });

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'budget');
  db = getFirestore(app);
});

beforeEach(async () => {
  await db.recursiveDelete(db.collection('auditLog'));
  await configRef().delete();
  await healthRef().delete();
  await db.recursiveDelete(db.collection(platformHealthHoursPath()));
});

afterAll(async () => {
  await db.recursiveDelete(db.collection('auditLog'));
  await configRef().delete();
  await healthRef().delete();
  await deleteApp(app);
});

describe('budgetHandler', () => {
  test('normal at 0.85 raises to maintenance with one ok entry and no Scheduler call', async () => {
    await setConfig('normal');
    const { lines, scheduler, run } = setup();
    await run(messageOf(0.85));
    expect((await configOf())?.serviceState).toBe('maintenance');
    const written = await entries();
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({
      action: 'setServiceState',
      actor: 'budget',
      details: { state: 'maintenance', from: 'normal' },
      result: 'ok',
    });
    expect(written[0]).not.toHaveProperty('actorUid');
    expect(await healthOf()).toStrictEqual({ budget: { ratio: 0.85, at: NOW, costIntervalStart: PERIOD_MS } });
    expect(scheduler.pause).not.toHaveBeenCalled();
    expect(scheduler.resume).not.toHaveBeenCalled();
    expect(lines).toStrictEqual([budgetLine(0.85, 'maintenance')]);
  });

  test('maintenance at 1.0 writes hardStop before one pause and ends the entry ok', async () => {
    await setConfig('maintenance');
    const { lines, seen, scheduler, run } = setup();
    await run(messageOf(1));
    expect(scheduler.pause).toHaveBeenCalledTimes(1);
    expect(scheduler.resume).not.toHaveBeenCalled();
    expect(seen).toStrictEqual(['hardStop']);
    expect((await configOf())?.serviceState).toBe('hardStop');
    const written = await entries();
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ actor: 'budget', details: { state: 'hardStop', from: 'maintenance' }, result: 'ok' });
    expect(lines).toStrictEqual([budgetLine(1, 'hardStop')]);
  });

  test('the entry is pending while the pause runs', async () => {
    await setConfig('normal');
    const results: unknown[] = [];
    const { run } = setup(async () => {
      results.push(...(await entries()).map((entry) => entry.result));
    });
    await run(messageOf(1));
    expect(results).toStrictEqual(['pending']);
    expect((await entries())[0]).toMatchObject({ result: 'ok' });
  });

  test('a state lowered to normal during the pause is followed by a resume', async () => {
    await setConfig('normal');
    const { scheduler, run } = setup(async () => {
      await configRef().set({ serviceState: 'normal' }, { merge: true });
    });
    await run(messageOf(1));
    const pause = vi.mocked(scheduler.pause);
    const resume = vi.mocked(scheduler.resume);
    expect(pause).toHaveBeenCalledTimes(1);
    expect(resume).toHaveBeenCalledTimes(1);
    expect(resume.mock.invocationCallOrder[0]).toBeGreaterThan(pause.mock.invocationCallOrder[0] as number);
    expect((await entries())[0]).toMatchObject({ result: 'ok' });
  });

  test('a failed pause keeps hardStop, ends the entry failed, writes one ERROR line and resolves', async () => {
    await setConfig('normal');
    const { lines, run } = setup(async () => {
      throw new SchedulerFailure('pause', 1, [401]);
    });
    await expect(run(messageOf(1))).resolves.toBeUndefined();
    expect((await configOf())?.serviceState).toBe('hardStop');
    const written = await entries();
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ details: { state: 'hardStop', from: 'normal' }, result: { failed: 'unavailable' } });
    expect(lines).toStrictEqual([
      budgetLine(1, 'hardStop'),
      { severity: 'ERROR', message: 'budgetSchedulerFailed', state: 'hardStop', failed: 1, statuses: [401] },
    ]);
    expect(await errorsOf()).toStrictEqual({ errors: { budgetHandler: 1 } });
  });

  test('an unexpected pause error counts every job as failed with no statuses', async () => {
    await setConfig('normal');
    const { lines, run } = setup(async () => {
      throw new Error('no project');
    });
    await run(messageOf(1));
    expect(lines).toStrictEqual([
      budgetLine(1, 'hardStop'),
      { severity: 'ERROR', message: 'budgetSchedulerFailed', state: 'hardStop', failed: 4, statuses: [] },
    ]);
    expect(await errorsOf()).toStrictEqual({ errors: { budgetHandler: 1 } });
    expect((await entries())[0]).toMatchObject({ result: { failed: 'unavailable' } });
  });

  test('hardStop at 0.5 never lowers the state and only updates the health', async () => {
    await setConfig('hardStop');
    await healthRef().set({ dailySumAt: NOW - 1000 });
    const { lines, scheduler, run } = setup();
    await run(messageOf(0.5));
    expect(await configOf()).toStrictEqual({ serviceState: 'hardStop', limits: LIMITS, switches: { registration: 'open' } });
    expect(await entries()).toStrictEqual([]);
    expect(await healthOf()).toStrictEqual({ dailySumAt: NOW - 1000, budget: { ratio: 0.5, at: NOW, costIntervalStart: PERIOD_MS } });
    expect(scheduler.pause).not.toHaveBeenCalled();
    expect(lines).toStrictEqual([budgetLine(0.5, 'hardStop')]);
    expect(await errorsOf()).toBeUndefined();
  });

  test('a message of an older period changes nothing', async () => {
    await setConfig('normal');
    const stored = { budget: { ratio: 0.1, at: NOW - 1000, costIntervalStart: PERIOD_MS } };
    await healthRef().set(stored);
    const { lines, scheduler, run } = setup();
    await run(messageOf(1, '2026-11-01T08:00:00Z'));
    expect(await configOf()).toStrictEqual({ serviceState: 'normal', limits: LIMITS, switches: { registration: 'open' } });
    expect(await healthOf()).toStrictEqual(stored);
    expect(await entries()).toStrictEqual([]);
    expect(scheduler.pause).not.toHaveBeenCalled();
    expect(lines).toStrictEqual([budgetLine(1, 'normal')]);
  });

  test.each([
    ['an invalid message', { ...messageOf(1), costAmount: 'many' }, ['costAmount']],
    ['a non-JSON payload', undefined, ['$']],
  ])('%s writes one budgetMessageInvalid line and changes nothing', async (_name, data, paths) => {
    await setConfig('normal');
    const { lines, scheduler, run } = setup();
    await run(data);
    expect(lines).toStrictEqual([{ severity: 'ERROR', message: 'budgetMessageInvalid', paths }]);
    expect(await errorsOf()).toStrictEqual({ errors: { budgetHandler: 1 } });
    expect(await configOf()).toStrictEqual({ serviceState: 'normal', limits: LIMITS, switches: { registration: 'open' } });
    expect(await healthOf()).toBeUndefined();
    expect(await entries()).toStrictEqual([]);
    expect(scheduler.pause).not.toHaveBeenCalled();
  });

  test('a payload whose JSON read throws counts as invalid', async () => {
    await setConfig('normal');
    const lines: LogEntry[] = [];
    const scheduler: CloudScheduler = { pause: vi.fn(async () => {}), resume: vi.fn(async () => {}) };
    const handler = createBudgetHandler({ db, scheduler, now: () => NOW, write: (entry) => lines.push(entry) });
    await handler(() => {
      throw new SyntaxError('Unexpected token');
    });
    expect(lines).toStrictEqual([{ severity: 'ERROR', message: 'budgetMessageInvalid', paths: ['$'] }]);
    expect(await errorsOf()).toStrictEqual({ errors: { budgetHandler: 1 } });
    expect(await healthOf()).toBeUndefined();
    expect(await entries()).toStrictEqual([]);
  });

  test('no thresholds in limits writes budgetThresholdsMissing and changes nothing', async () => {
    await setConfig('maintenance', {});
    const { lines, scheduler, run } = setup();
    await run(messageOf(1));
    expect(lines).toStrictEqual([budgetLine(1, 'maintenance'), { severity: 'ERROR', message: 'budgetThresholdsMissing' }]);
    expect(await errorsOf()).toStrictEqual({ errors: { budgetHandler: 1 } });
    expect(await configOf()).toStrictEqual({ serviceState: 'maintenance', limits: {}, switches: { registration: 'open' } });
    expect(await healthOf()).toBeUndefined();
    expect(await entries()).toStrictEqual([]);
    expect(scheduler.pause).not.toHaveBeenCalled();
  });

  test('two messages at 1.0 at once raise once and pause once', { timeout: 30_000 }, async () => {
    await setConfig('normal');
    const { lines, scheduler, run } = setup();
    await Promise.all([run(messageOf(1)), run(messageOf(1))]);
    expect(scheduler.pause).toHaveBeenCalledTimes(1);
    const written = await entries();
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ details: { state: 'hardStop', from: 'normal' }, result: 'ok' });
    expect(lines).toStrictEqual([budgetLine(1, 'hardStop'), budgetLine(1, 'hardStop')]);
  });
});
