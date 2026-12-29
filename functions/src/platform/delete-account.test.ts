import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import type { HttpsError } from 'firebase-functions/v2/https';
import { describe, expect, test, vi } from 'vitest';
import { createDeleteAccount, createDeletionPass, DELETION_RATE_LIMIT, deletionMarkerOf } from './delete-account.ts';

type StoredUser = { disabled: boolean; customClaims?: Record<string, unknown> };

const COUNTS = { accounts: 1, progress: 2 };
const GONE = { code: 'auth/user-not-found' };
const SELF_MARKER = { actor: 'self' };
const ADMIN_MARKER = { actor: 'admin', actorUid: 'admin-1' };
const REFUSED = { severity: 'ERROR', message: 'accountDeletionRefused', uid: 'u1', pass: 'second' };
const FAILED = { severity: 'ERROR', message: 'accountDeletionFailed', uid: 'u1', pass: 'second' };

const inDeletion = (marker: Record<string, unknown> = SELF_MARKER): StoredUser => ({ disabled: true, customClaims: { deletion: marker } });

const setup = (user?: StoredUser) => {
  const cleanup = vi.fn(async (): Promise<Record<string, number>> => COUNTS);
  const log = vi.fn();
  const create = vi.fn(async () => undefined);
  const getUser = vi.fn<() => Promise<StoredUser>>();
  if (user === undefined) getUser.mockRejectedValue(GONE);
  else getUser.mockResolvedValue(user);
  const auth = { getUser, deleteUser: vi.fn(async () => undefined) };
  const db = { collection: () => ({ doc: () => ({ create }) }) } as unknown as Firestore;
  return { cleanup, log, create, auth, handler: createDeletionPass({ db, auth: auth as unknown as Auth, cleanup, log }) };
};

describe('the deletionPass handler', () => {
  test('a missing Auth user runs the cleanup for the uid and writes no entry', async () => {
    const { cleanup, log, create, auth, handler } = setup();
    await handler({ uid: 'u1' });
    expect(auth.getUser).toHaveBeenCalledExactlyOnceWith('u1');
    expect(cleanup).toHaveBeenCalledExactlyOnceWith('u1');
    expect(auth.deleteUser).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  test.each([[undefined], [null], [{}], [{ uid: '' }], [{ uid: 5 }], ['u1']])(
    'an invalid payload %j logs one ERROR line and ends',
    async (payload) => {
      const { cleanup, log, auth, handler } = setup();
      await expect(handler(payload)).resolves.toBeUndefined();
      expect(auth.getUser).not.toHaveBeenCalled();
      expect(cleanup).not.toHaveBeenCalled();
      expect(log).toHaveBeenCalledExactlyOnceWith({ severity: 'ERROR', message: 'accountDeletionTaskInvalid' });
    },
  );

  test('a throwing cleanup logs accountDeletionFailed with the uid and the pass, then rethrows', async () => {
    const failure = new Error('boom');
    const { cleanup, log, handler } = setup();
    cleanup.mockRejectedValue(failure);
    await expect(handler({ uid: 'u1' })).rejects.toBe(failure);
    expect(log).toHaveBeenCalledExactlyOnceWith(FAILED);
  });

  test.each([[SELF_MARKER], [ADMIN_MARKER]])(
    'an account in deletion with the marker %j gets the cleanup, the Auth delete and the entry in that order',
    async (marker) => {
      const { cleanup, log, create, auth, handler } = setup(inDeletion(marker));
      await handler({ uid: 'u1' });
      expect(cleanup).toHaveBeenCalledExactlyOnceWith('u1');
      expect(auth.deleteUser).toHaveBeenCalledExactlyOnceWith('u1');
      expect(create).toHaveBeenCalledExactlyOnceWith({ at: expect.anything(), action: 'deleteAccount', ...marker, details: COUNTS, result: 'ok' });
      const order = [cleanup, auth.deleteUser, create].flatMap((step) => step.mock.invocationCallOrder);
      expect(order).toStrictEqual(order.toSorted((a, b) => a - b));
      expect(log).not.toHaveBeenCalled();
    },
  );

  test.each<[string, StoredUser]>([
    ['an enabled Auth user without the marker', { disabled: false }],
    ['an enabled Auth user with the marker', { ...inDeletion(), disabled: false }],
    ['a disabled Auth user without claims', { disabled: true }],
    ['a disabled Auth user with other claims only', { disabled: true, customClaims: { admin: true } }],
    ['a disabled Auth user with a marker without a valid actor', inDeletion({ actor: 'trigger' })],
    ['a disabled Auth user with an admin marker without the admin uid', inDeletion({ actor: 'admin' })],
  ])('%s is left unchanged and logs accountDeletionRefused', async (_name, user) => {
    const { cleanup, log, create, auth, handler } = setup(user);
    await expect(handler({ uid: 'u1' })).resolves.toBeUndefined();
    expect(cleanup).not.toHaveBeenCalled();
    expect(auth.deleteUser).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledExactlyOnceWith(REFUSED);
  });

  test('an Auth user that is gone at the Auth delete gets no entry', async () => {
    const { cleanup, log, create, auth, handler } = setup(inDeletion());
    auth.deleteUser.mockRejectedValue(GONE);
    await expect(handler({ uid: 'u1' })).resolves.toBeUndefined();
    expect(cleanup).toHaveBeenCalledExactlyOnceWith('u1');
    expect(create).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  test('a failing lookup logs accountDeletionFailed with the uid and the pass, then rethrows', async () => {
    const failure = new Error('boom');
    const { cleanup, log, auth, handler } = setup();
    auth.getUser.mockRejectedValue(failure);
    await expect(handler({ uid: 'u1' })).rejects.toBe(failure);
    expect(cleanup).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledExactlyOnceWith(FAILED);
  });

  test('a failing Auth delete logs accountDeletionFailed, rethrows and writes no entry', async () => {
    const failure = new Error('boom');
    const { log, create, auth, handler } = setup(inDeletion());
    auth.deleteUser.mockRejectedValue(failure);
    await expect(handler({ uid: 'u1' })).rejects.toBe(failure);
    expect(create).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledExactlyOnceWith(FAILED);
  });

  test('a failing entry write logs accountDeletionFailed and rethrows', async () => {
    const failure = new Error('boom');
    const { log, create, handler } = setup(inDeletion());
    create.mockRejectedValue(failure);
    await expect(handler({ uid: 'u1' })).rejects.toBe(failure);
    expect(log).toHaveBeenCalledExactlyOnceWith(FAILED);
  });
});

const NOW = Date.parse('2026-12-15T10:00:00+01:00');
const FRESH = NOW / 1000 - 60;
const STALE = NOW / 1000 - 6 * 60;
const SELF = { auth: { uid: 'u1', token: { auth_time: FRESH } }, data: {} };

const deleteSetup = () => {
  const touched = new Proxy({}, { get: () => assertUntouched() }) as unknown as Firestore;
  const auth = {
    updateUser: vi.fn(async (): Promise<{ customClaims?: Record<string, unknown> }> => ({})),
    revokeRefreshTokens: vi.fn(async () => undefined),
    setCustomUserClaims: vi.fn(async () => undefined),
    deleteUser: vi.fn(async () => undefined),
  };
  const enqueue = vi.fn(async () => undefined);
  const log = vi.fn();
  const handler = createDeleteAccount({ db: touched, auth: auth as unknown as Auth, enqueue, now: () => NOW, log });
  return { auth, enqueue, log, handler };
};

const assertUntouched = (): never => {
  throw new Error('the database was touched');
};

const codeOf = async (promise: Promise<unknown>): Promise<unknown> =>
  promise.then(
    () => undefined,
    (error: unknown) => (error as HttpsError).code,
  );

const nothingChanged = ({ auth, enqueue }: ReturnType<typeof deleteSetup>) => {
  expect(auth.updateUser).not.toHaveBeenCalled();
  expect(auth.revokeRefreshTokens).not.toHaveBeenCalled();
  expect(auth.setCustomUserClaims).not.toHaveBeenCalled();
  expect(auth.deleteUser).not.toHaveBeenCalled();
  expect(enqueue).not.toHaveBeenCalled();
};

describe('the deleteAccount handler', () => {
  test('a request without auth is unauthenticated', async () => {
    const setup = deleteSetup();
    expect(await codeOf(setup.handler({ data: {} }))).toBe('unauthenticated');
    nothingChanged(setup);
  });

  test.each([[undefined], [null], ['u1'], [{ uid: '' }], [{ uid: 5 }], [{ uid: 'u2', extra: 1 }], [{ uid: 'x'.repeat(129) }]])(
    'a payload %j is invalid-argument',
    async (data) => {
      const setup = deleteSetup();
      expect(await codeOf(setup.handler({ auth: { uid: 'u1', token: { auth_time: FRESH } }, data }))).toBe('invalid-argument');
      nothingChanged(setup);
    },
  );

  test('a uid of another account without the admin claim is permission-denied and changes nothing', async () => {
    const setup = deleteSetup();
    expect(await codeOf(setup.handler({ auth: { uid: 'u1', token: { auth_time: FRESH } }, data: { uid: 'u2' } }))).toBe('permission-denied');
    nothingChanged(setup);
  });

  test.each([[{}], [{ uid: 'u1' }]])('the self path %j with an old auth_time is failed-precondition RECENT_SIGN_IN', async (data) => {
    const setup = deleteSetup();
    const request = { auth: { uid: 'u1', token: { auth_time: STALE } }, data };
    await expect(setup.handler(request)).rejects.toMatchObject({ code: 'failed-precondition', message: 'RECENT_SIGN_IN' });
    nothingChanged(setup);
  });

  test('the self path without an auth_time is failed-precondition', async () => {
    const setup = deleteSetup();
    expect(await codeOf(setup.handler({ auth: { uid: 'u1', token: {} }, data: {} }))).toBe('failed-precondition');
    nothingChanged(setup);
  });

  test('the admin path needs no recent sign-in', async () => {
    const setup = deleteSetup();
    const request = { auth: { uid: 'admin-1', token: { admin: true, auth_time: STALE } }, data: { uid: 'u2' } };
    await expect(setup.handler(request)).rejects.toThrow('the database was touched');
    expect(setup.auth.updateUser).toHaveBeenCalledExactlyOnceWith('u2', { disabled: true });
    expect(setup.enqueue).toHaveBeenCalledExactlyOnceWith({ uid: 'u2' }, { scheduleDelaySeconds: 3600 });
  });

  test.each([[{}], [{ uid: 'u1' }]])(
    'the self path %j past the rate limit is resource-exhausted DELETION_RATE and changes nothing more',
    async (data) => {
      const setup = deleteSetup();
      const request = { auth: { uid: 'u1', token: { auth_time: FRESH } }, data };
      for (let call = 0; call < DELETION_RATE_LIMIT; call += 1) {
        await expect(setup.handler(request)).rejects.toThrow('the database was touched');
      }
      await expect(setup.handler(request)).rejects.toMatchObject({ code: 'resource-exhausted', message: 'DELETION_RATE' });
      expect(setup.auth.updateUser).toHaveBeenCalledTimes(DELETION_RATE_LIMIT);
      expect(setup.enqueue).toHaveBeenCalledTimes(DELETION_RATE_LIMIT);
      expect(setup.log).toHaveBeenCalledTimes(DELETION_RATE_LIMIT);
    },
  );

  test('a self call with an old auth_time does not count toward the rate limit', async () => {
    const setup = deleteSetup();
    const stale = { auth: { uid: 'u1', token: { auth_time: STALE } }, data: {} };
    for (let call = 0; call < DELETION_RATE_LIMIT; call += 1) {
      expect(await codeOf(setup.handler(stale))).toBe('failed-precondition');
    }
    await expect(setup.handler(SELF)).rejects.toThrow('the database was touched');
    expect(setup.auth.updateUser).toHaveBeenCalledExactlyOnceWith('u1', { disabled: true });
  });

  test('the admin path has no rate limit', async () => {
    const setup = deleteSetup();
    const request = { auth: { uid: 'admin-1', token: { admin: true, auth_time: STALE } }, data: { uid: 'u2' } };
    for (let call = 0; call <= DELETION_RATE_LIMIT; call += 1) {
      expect(await codeOf(setup.handler(request))).not.toBe('resource-exhausted');
    }
    expect(setup.auth.updateUser).toHaveBeenCalledTimes(DELETION_RATE_LIMIT + 1);
  });

  test('a failing first pass logs accountDeletionFailed with the uid and the pass, then rethrows', async () => {
    const setup = deleteSetup();
    const failure = new Error('boom');
    setup.auth.updateUser.mockRejectedValue(failure);
    const request = { auth: { uid: 'u1', token: { auth_time: FRESH } }, data: {} };
    await expect(setup.handler(request)).rejects.toBe(failure);
    expect(setup.log).toHaveBeenCalledExactlyOnceWith({ severity: 'ERROR', message: 'accountDeletionFailed', uid: 'u1', pass: 'first' });
    expect(setup.enqueue).not.toHaveBeenCalled();
  });

  test('the first pass disables, revokes, writes the marker and enqueues in that order', async () => {
    const setup = deleteSetup();
    await expect(setup.handler(SELF)).rejects.toThrow('the database was touched');
    const order = [setup.auth.updateUser, setup.auth.revokeRefreshTokens, setup.auth.setCustomUserClaims, setup.enqueue].map(
      (step) => step.mock.invocationCallOrder,
    );
    expect(order.map((calls) => calls.length)).toStrictEqual([1, 1, 1, 1]);
    expect(order.flat()).toStrictEqual(order.flat().toSorted((a, b) => a - b));
  });

  test('the self path writes the claims of the disabled user plus the marker with the actor self', async () => {
    const setup = deleteSetup();
    setup.auth.updateUser.mockResolvedValue({ customClaims: { admin: true, plan: 'p1' } });
    await expect(setup.handler(SELF)).rejects.toThrow('the database was touched');
    expect(setup.auth.setCustomUserClaims).toHaveBeenCalledExactlyOnceWith('u1', { admin: true, plan: 'p1', deletion: { actor: 'self' } });
  });

  test('the admin path writes the marker with the actor admin and the admin uid', async () => {
    const setup = deleteSetup();
    const request = { auth: { uid: 'admin-1', token: { admin: true, auth_time: STALE } }, data: { uid: 'u2' } };
    await expect(setup.handler(request)).rejects.toThrow('the database was touched');
    expect(setup.auth.setCustomUserClaims).toHaveBeenCalledExactlyOnceWith('u2', { deletion: { actor: 'admin', actorUid: 'admin-1' } });
  });

  test('a missing Auth user gets no marker write and the pass goes on', async () => {
    const setup = deleteSetup();
    setup.auth.updateUser.mockRejectedValue({ code: 'auth/user-not-found' });
    await expect(setup.handler(SELF)).rejects.toThrow('the database was touched');
    expect(setup.auth.setCustomUserClaims).not.toHaveBeenCalled();
    expect(setup.enqueue).toHaveBeenCalledExactlyOnceWith({ uid: 'u1' }, { scheduleDelaySeconds: 3600 });
  });

  test('an Auth user that is gone at the marker write lets the pass go on', async () => {
    const setup = deleteSetup();
    setup.auth.setCustomUserClaims.mockRejectedValue({ code: 'auth/user-not-found' });
    await expect(setup.handler(SELF)).rejects.toThrow('the database was touched');
    expect(setup.enqueue).toHaveBeenCalledExactlyOnceWith({ uid: 'u1' }, { scheduleDelaySeconds: 3600 });
  });

  test('a failing marker write logs accountDeletionFailed with the pass and enqueues nothing', async () => {
    const setup = deleteSetup();
    const failure = new Error('boom');
    setup.auth.setCustomUserClaims.mockRejectedValue(failure);
    await expect(setup.handler(SELF)).rejects.toBe(failure);
    expect(setup.log).toHaveBeenCalledExactlyOnceWith({ severity: 'ERROR', message: 'accountDeletionFailed', uid: 'u1', pass: 'first' });
    expect(setup.enqueue).not.toHaveBeenCalled();
  });
});

describe('deletionMarkerOf', () => {
  test.each([[{ actor: 'self' }], [{ actor: 'admin', actorUid: 'admin-1' }], [{ actor: 'admin', actorUid: 'x'.repeat(128) }]])(
    'returns the marker %j of a user record',
    (marker) => {
      expect(deletionMarkerOf({ customClaims: { admin: true, deletion: marker } })).toStrictEqual(marker);
    },
  );

  test('returns nothing for a user record without claims', () => {
    expect(deletionMarkerOf({})).toBeUndefined();
  });

  test.each([
    [{}],
    [{ admin: true }],
    [{ deletion: true }],
    [{ deletion: 'self' }],
    [{ deletion: null }],
    [{ deletion: {} }],
    [{ deletion: { actor: 'trigger' } }],
    [{ deletion: { actor: 'self', actorUid: 'u1' } }],
    [{ deletion: { actor: 'self', extra: 1 } }],
    [{ deletion: { actor: 'admin' } }],
    [{ deletion: { actor: 'admin', actorUid: '' } }],
    [{ deletion: { actor: 'admin', actorUid: 5 } }],
    [{ deletion: { actor: 'admin', actorUid: 'x'.repeat(129) } }],
    [{ deletion: { actor: 'admin', actorUid: 'admin-1', extra: 1 } }],
  ])('returns nothing for the claims %j', (customClaims) => {
    expect(deletionMarkerOf({ customClaims })).toBeUndefined();
  });
});
