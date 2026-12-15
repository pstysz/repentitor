import { platformConfigPath, platformHealthHoursPath } from '@repentitor/core/store/paths';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore } from 'firebase-admin/firestore';
import type { LogEntry } from 'firebase-functions/logger';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { type AdminRequest, createAdminHandler } from '../admin/action.ts';
import { type CloudScheduler, createSetServiceStateAction, SCHEDULED_FUNCTIONS, SchedulerFailure } from './service-state.ts';

const ADMIN_UID = 'service-state-admin';

let app: App;
let db: Firestore;

const asAdmin = (data: unknown): AdminRequest => ({ auth: { uid: ADMIN_UID, token: { admin: true } }, data });
const configOf = async () => (await db.doc(platformConfigPath()).get()).data();
const hours = async () => (await db.collection(platformHealthHoursPath()).get()).docs.map((doc) => doc.data());
const entries = async (): Promise<Record<string, unknown>[]> => (await db.collection('auditLog').get()).docs.map((doc) => doc.data());
const setConfig = (serviceState: string): Promise<unknown> => db.doc(platformConfigPath()).set({ serviceState, switches: { registration: 'open' } });

type Seen = { pause: unknown[]; resume: unknown[] };

const setup = (failing?: 'pause' | 'resume' | 'unexpected') => {
  const seen: Seen = { pause: [], resume: [] };
  const lines: LogEntry[] = [];
  const step = (name: keyof Seen) => async (): Promise<void> => {
    seen[name].push(((await db.doc(platformConfigPath()).get()).data() as { serviceState?: string }).serviceState);
    if (failing === name) throw new SchedulerFailure(name, 2);
    if (failing === 'unexpected') throw new Error('no project');
  };
  const scheduler: CloudScheduler = { pause: vi.fn(step('pause')), resume: vi.fn(step('resume')) };
  const handler = createAdminHandler(createSetServiceStateAction({ scheduler, write: (entry) => lines.push(entry) }), { db });
  return { seen, lines, scheduler, handler };
};

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'service-state');
  db = getFirestore(app);
});

beforeEach(async () => {
  await db.recursiveDelete(db.collection('auditLog'));
  await db.recursiveDelete(db.collection(platformHealthHoursPath()));
  await db.doc(platformConfigPath()).delete();
});

afterAll(async () => {
  await db.recursiveDelete(db.collection('auditLog'));
  await db.recursiveDelete(db.collection(platformHealthHoursPath()));
  await db.doc(platformConfigPath()).delete();
  await deleteApp(app);
});

describe('setServiceState', () => {
  test('normal to hardStop writes the state, pauses once after it and ends the entry ok', async () => {
    await setConfig('normal');
    const { seen, lines, scheduler, handler } = setup();
    await handler(asAdmin({ state: 'hardStop' }));
    expect(scheduler.pause).toHaveBeenCalledTimes(1);
    expect(scheduler.resume).not.toHaveBeenCalled();
    expect(seen.pause).toStrictEqual(['hardStop']);
    expect(await configOf()).toStrictEqual({ serviceState: 'hardStop', switches: { registration: 'open' } });
    const written = await entries();
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({
      action: 'setServiceState',
      actor: 'admin',
      actorUid: ADMIN_UID,
      details: { state: 'hardStop', from: 'normal' },
      result: 'ok',
    });
    expect(lines).toStrictEqual([]);
  });

  test('a call with no config document counts as a move from normal', async () => {
    const { scheduler, handler } = setup();
    await handler(asAdmin({ state: 'hardStop' }));
    expect(scheduler.pause).toHaveBeenCalledTimes(1);
    expect((await entries())[0]).toMatchObject({ details: { state: 'hardStop', from: 'normal' }, result: 'ok' });
  });

  test('hardStop to normal writes the state before it resumes', async () => {
    await setConfig('hardStop');
    const { seen, scheduler, handler } = setup();
    await handler(asAdmin({ state: 'normal' }));
    expect(scheduler.resume).toHaveBeenCalledTimes(1);
    expect(scheduler.pause).not.toHaveBeenCalled();
    expect(seen.resume).toStrictEqual(['normal']);
    expect((await entries())[0]).toMatchObject({ details: { state: 'normal', from: 'hardStop' }, result: 'ok' });
  });

  test('hardStop to maintenance resumes', async () => {
    await setConfig('hardStop');
    const { seen, handler } = setup();
    await handler(asAdmin({ state: 'maintenance' }));
    expect(seen.resume).toStrictEqual(['maintenance']);
  });

  test('hardStop to hardStop pauses again to repair a failed pause', async () => {
    await setConfig('hardStop');
    const { scheduler, handler } = setup();
    await handler(asAdmin({ state: 'hardStop' }));
    expect(scheduler.pause).toHaveBeenCalledTimes(1);
    expect(scheduler.resume).not.toHaveBeenCalled();
    expect((await entries())[0]).toMatchObject({ details: { state: 'hardStop', from: 'hardStop' }, result: 'ok' });
  });

  test.each([
    ['normal', 'maintenance'],
    ['maintenance', 'normal'],
    ['maintenance', 'maintenance'],
  ])('%s to %s calls no Scheduler method and writes ok', async (from, to) => {
    await setConfig(from);
    const { scheduler, handler } = setup();
    await handler(asAdmin({ state: to }));
    expect(scheduler.pause).not.toHaveBeenCalled();
    expect(scheduler.resume).not.toHaveBeenCalled();
    expect((await configOf())?.serviceState).toBe(to);
    const written = await entries();
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ details: { state: to, from }, result: 'ok' });
    expect(await hours()).toStrictEqual([]);
  });

  test.each([
    ['pause', 'normal', 'hardStop'],
    ['resume', 'hardStop', 'normal'],
  ] as const)('a failed %s keeps the state, ends the entry failed, writes one ERROR line and rejects', async (failing, from, to) => {
    await setConfig(from);
    const { lines, handler } = setup(failing);
    await expect(handler(asAdmin({ state: to }))).rejects.toMatchObject({ code: 'unavailable', message: 'SCHEDULER_FAILED' });
    expect(await configOf()).toStrictEqual({ serviceState: to, switches: { registration: 'open' } });
    const written = await entries();
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ details: { state: to, from }, result: { failed: 'unavailable' } });
    expect(lines).toStrictEqual([{ severity: 'ERROR', message: 'serviceStateSchedulerFailed', state: to, failed: 2 }]);
    expect(await hours()).toStrictEqual([{ errors: { setServiceState: 1 } }]);
  });

  test('a state that changes during the pause is followed by a resume', async () => {
    await setConfig('normal');
    const pause = vi.fn(async (): Promise<void> => {
      await db.doc(platformConfigPath()).set({ serviceState: 'normal' }, { merge: true });
    });
    const resume = vi.fn(async (): Promise<void> => {});
    const handler = createAdminHandler(createSetServiceStateAction({ scheduler: { pause, resume }, write: () => {} }), { db });
    await handler(asAdmin({ state: 'hardStop' }));
    expect(pause).toHaveBeenCalledTimes(1);
    expect(resume).toHaveBeenCalledTimes(1);
    expect(resume.mock.invocationCallOrder[0]).toBeGreaterThan(pause.mock.invocationCallOrder[0] as number);
    expect((await entries())[0]).toMatchObject({ result: 'ok' });
  });

  test('a failed follow-up step ends the entry failed with one ERROR line', async () => {
    await setConfig('normal');
    const pause = vi.fn(async (): Promise<void> => {
      await db.doc(platformConfigPath()).set({ serviceState: 'normal' }, { merge: true });
    });
    const resume = vi.fn(async (): Promise<void> => {
      throw new SchedulerFailure('resume', 1);
    });
    const lines: LogEntry[] = [];
    const handler = createAdminHandler(createSetServiceStateAction({ scheduler: { pause, resume }, write: (entry) => lines.push(entry) }), { db });
    await expect(handler(asAdmin({ state: 'hardStop' }))).rejects.toMatchObject({ code: 'unavailable', message: 'SCHEDULER_FAILED' });
    expect(lines).toStrictEqual([{ severity: 'ERROR', message: 'serviceStateSchedulerFailed', state: 'hardStop', failed: 1 }]);
    expect(await hours()).toStrictEqual([{ errors: { setServiceState: 1 } }]);
    expect((await entries())[0]).toMatchObject({ result: { failed: 'unavailable' } });
  });

  test('an unexpected Scheduler error counts every job as failed', async () => {
    await setConfig('normal');
    const { lines, handler } = setup('unexpected');
    await expect(handler(asAdmin({ state: 'hardStop' }))).rejects.toMatchObject({ code: 'unavailable' });
    expect(lines).toStrictEqual([
      { severity: 'ERROR', message: 'serviceStateSchedulerFailed', state: 'hardStop', failed: SCHEDULED_FUNCTIONS.length },
    ]);
    expect(await hours()).toStrictEqual([{ errors: { setServiceState: 1 } }]);
    expect((await entries())[0]).toMatchObject({ result: { failed: 'unavailable' } });
  });

  test.each([{ state: 'broken' }, { state: 'normal', extra: 1 }, {}, 'normal'])('input %j changes nothing', async (data) => {
    await setConfig('normal');
    const { scheduler, handler } = setup();
    await expect(handler(asAdmin(data))).rejects.toMatchObject({ code: 'invalid-argument' });
    expect(await configOf()).toStrictEqual({ serviceState: 'normal', switches: { registration: 'open' } });
    expect(await entries()).toStrictEqual([]);
    expect(scheduler.pause).not.toHaveBeenCalled();
    expect(scheduler.resume).not.toHaveBeenCalled();
  });
});
