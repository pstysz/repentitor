import { assertFails, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { auditLogPath, platformConfigPath, platformUsagePath } from '@repentitor/core/store/paths';
import { utcDay, utcMonth } from '@repentitor/core/store/usage';
import { type DocumentData, doc, type Firestore, setDoc, Timestamp } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUDIT_PAGE_LENGTH, firestoreAdminPort } from './firestore-admin.ts';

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
    for (let n = 0; n <= AUDIT_PAGE_LENGTH; n++) await seed(`e${String(n).padStart(2, '0')}`, entry(n));
    const port = firestoreAdminPort(adminDb(), noCall);

    const first = await port.auditLog();
    expect(first.entries).toHaveLength(AUDIT_PAGE_LENGTH);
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
    const { entries, next } = await firestoreAdminPort(adminDb(), noCall).auditLog();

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

  it('returns an empty list for an empty log', async () => {
    expect(await firestoreAdminPort(adminDb(), noCall).auditLog()).toEqual({ entries: [], next: null });
  });

  it('rejects an entry that does not match the schema', async () => {
    await seed('bad', entry(1, { extra: 'x' }));
    await expect(firestoreAdminPort(adminDb(), noCall).auditLog()).rejects.toThrow();
  });

  it('is refused without the admin claim', async () => {
    const learner = env.authenticatedContext('u1').firestore() as unknown as Firestore;
    await assertFails(firestoreAdminPort(learner, noCall).auditLog());
  });
});

describe('firestoreAdminPort registration', () => {
  const now = Date.now();
  const config = { serviceState: 'normal', switches: { registration: 'open' }, limits: { registrationClose: 32, accountCap: 5 } };
  const usage = (current: Record<string, unknown>) => ({ current: { month: utcMonth(now), cost: 0, reservations: {}, ...current } });
  const seedPlatform = (path: string, data: DocumentData) => env.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), path), data));
  const read = () => firestoreAdminPort(adminDb(), noCall).registration();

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
    await assertFails(firestoreAdminPort(learner, noCall).registration());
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
