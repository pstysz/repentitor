import { platformConfigPath, platformUsagePath } from '@repentitor/core/store/paths';
import { type PlatformUsage, platformUsageSchema } from '@repentitor/core/store/usage';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { guardSignUp } from './before-user-created.ts';

const CLOSE = 32;
const CAP = 5;
const NOW = Date.parse('2026-12-01T00:30:00+01:00');
const DAY = '2026-11-30';
const MONTH = '2026-11';
const LIMITS = { registrationClose: CLOSE, accountCap: CAP };

let app: App;
let db: Firestore;
let clock: number;

const open = { switches: { registration: 'open' }, limits: LIMITS };
const refusal = expect.objectContaining({ code: 'permission-denied', message: 'REGISTRATION_CLOSED' });

const usageDoc = (current: Partial<PlatformUsage['current']> = {}): PlatformUsage => ({
  current: { month: MONTH, cost: 0, reservations: {}, ...current },
});

const signUp = () => guardSignUp({ read: async () => (await db.doc(platformConfigPath()).get()).data(), db, now: () => clock });
const usage = async () => (await db.doc(platformUsagePath()).get()).data();

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' });
  db = getFirestore(app);
});

afterAll(async () => {
  await db.doc(platformUsagePath()).delete();
  await deleteApp(app);
});

beforeEach(async () => {
  clock = NOW;
  await db.doc(platformConfigPath()).set(open);
  await db.doc(platformUsagePath()).delete();
});

describe('guardSignUp on the emulator', () => {
  test('refuses the sign-up over the daily account cap and admits the one before it', async () => {
    await db.doc(platformUsagePath()).set(usageDoc({ signUps: { [DAY]: CAP - 1 } }));
    await expect(signUp()).resolves.toBeUndefined();
    expect(((await usage()) as PlatformUsage).current.signUps).toEqual({ [DAY]: CAP });
    await expect(signUp()).rejects.toEqual(refusal);
    expect(((await usage()) as PlatformUsage).current.signUps).toEqual({ [DAY]: CAP });
  });

  test('counts the sign-ups of the next UTC day apart', async () => {
    await db.doc(platformUsagePath()).set(usageDoc({ signUps: { [DAY]: CAP } }));
    clock = Date.parse('2026-12-01T01:00:00+01:00');
    await expect(signUp()).resolves.toBeUndefined();
    expect(((await usage()) as PlatformUsage).current.signUps).toEqual({ [DAY]: CAP, '2026-12-01': 1 });
  });

  test('a closed switch refuses and leaves platform/usage unwritten', async () => {
    await db.doc(platformConfigPath()).set({ ...open, switches: { registration: 'closed' } });
    await expect(signUp()).rejects.toEqual(refusal);
    expect((await db.doc(platformUsagePath()).get()).exists).toBe(false);
  });

  test('a service state other than normal refuses', async () => {
    await db.doc(platformConfigPath()).set({ ...open, serviceState: 'maintenance' });
    await expect(signUp()).rejects.toEqual(refusal);
    expect((await db.doc(platformUsagePath()).get()).exists).toBe(false);
  });

  test('missing limits refuse', async () => {
    await db.doc(platformConfigPath()).set({ switches: { registration: 'open' } });
    await expect(signUp()).rejects.toEqual(refusal);
    expect((await db.doc(platformUsagePath()).get()).exists).toBe(false);
  });

  test('passes with cost below the close and open reservations above it, and refuses at the close', async () => {
    const reservations = { first: { maxCost: 40, at: NOW, batch: true } };
    await db.doc(platformUsagePath()).set(usageDoc({ cost: CLOSE - 0.25, reservations }));
    await expect(signUp()).resolves.toBeUndefined();
    await db.doc(platformUsagePath()).set(usageDoc({ cost: CLOSE, reservations }));
    await expect(signUp()).rejects.toEqual(refusal);
  });

  test('a cost of another month counts as 0', async () => {
    await db.doc(platformUsagePath()).set(usageDoc({ month: '2026-10', cost: CLOSE + 10 }));
    await expect(signUp()).resolves.toBeUndefined();
  });

  test('the first sign-up creates platform/usage with the full shape', async () => {
    await expect(signUp()).resolves.toBeUndefined();
    const stored = await usage();
    expect(platformUsageSchema.parse(stored)).toEqual({ current: { month: MONTH, cost: 0, reservations: {}, signUps: { [DAY]: 1 } } });
  });

  test('an admitted sign-up leaves cost, hours and reservations unchanged', async () => {
    const hours = { '2026-11-30T09': { cost: 1.5, adminCost: 0, requests: 3, failed: {} } };
    const doc = usageDoc({ cost: 4, adminCost: 1, hours, reservations: { first: { maxCost: 2, at: NOW, batch: false } } });
    await db.doc(platformUsagePath()).set(doc);
    await expect(signUp()).resolves.toBeUndefined();
    expect(await usage()).toEqual({ current: { ...doc.current, signUps: { [DAY]: 1 } } });
  });

  test('a platform/usage that fails the schema refuses', async () => {
    await db.doc(platformUsagePath()).set({ current: { month: MONTH } });
    await expect(signUp()).rejects.toEqual(refusal);
    expect(await usage()).toEqual({ current: { month: MONTH } });
  });
});
