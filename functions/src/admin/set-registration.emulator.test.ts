import { platformConfigPath } from '@repentitor/core/store/paths';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { type AdminRequest, createAdminHandler } from './action.ts';
import { setRegistrationAction } from './set-registration.ts';

const ADMIN_UID = 'registration-admin';
const asAdmin = (data: unknown): AdminRequest => ({ auth: { uid: ADMIN_UID, token: { admin: true } }, data });
const CONFIG = {
  serviceState: 'maintenance',
  limits: { registrationClose: 32, accountCap: 5 },
  switches: { registration: 'closed', modelFeatures: 'on' },
};

let app: App;
let db: Firestore;

const entries = async (): Promise<Record<string, unknown>[]> => (await db.collection('auditLog').get()).docs.map((doc) => doc.data());
const run = (data: unknown) => createAdminHandler(setRegistrationAction, { db })(asAdmin(data));

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-repentitor' }, 'set-registration');
  db = getFirestore(app);
});

beforeEach(async () => {
  await db.recursiveDelete(db.collection('auditLog'));
  await db.doc(platformConfigPath()).set(CONFIG);
});

afterAll(async () => {
  await db.recursiveDelete(db.collection('auditLog'));
  await db.doc(platformConfigPath()).delete();
  await deleteApp(app);
});

describe('setRegistration', () => {
  test.each(['open', 'closed'])('sets switches.registration to %s', async (state) => {
    await run({ state });
    expect((await db.doc(platformConfigPath()).get()).get('switches.registration')).toBe(state);
  });

  test('keeps the service state, the limits and the other switches', async () => {
    await run({ state: 'open' });
    expect((await db.doc(platformConfigPath()).get()).data()).toStrictEqual({ ...CONFIG, switches: { ...CONFIG.switches, registration: 'open' } });
  });

  test('creates the switch on an absent config', async () => {
    await db.doc(platformConfigPath()).delete();
    await run({ state: 'open' });
    expect((await db.doc(platformConfigPath()).get()).data()).toStrictEqual({ switches: { registration: 'open' } });
  });

  test.each(['open', 'closed'])('writes one audit entry with the state %s', async (state) => {
    await run({ state });
    const written = await entries();
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ action: 'setRegistration', actor: 'admin', actorUid: ADMIN_UID, details: { state }, result: 'ok' });
  });

  test.each([{ state: 'ajar' }, { state: 'open', extra: 1 }, {}, 'open'])('returns invalid-argument for %j and changes nothing', async (data) => {
    await expect(run(data)).rejects.toMatchObject({ code: 'invalid-argument' });
    expect(await entries()).toStrictEqual([]);
    expect((await db.doc(platformConfigPath()).get()).data()).toStrictEqual(CONFIG);
  });
});
