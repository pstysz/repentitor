import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import type { HttpsError } from 'firebase-functions/v2/https';
import { describe, expect, test, vi } from 'vitest';
import { createDeleteAccount, createDeletionPass } from './delete-account.ts';

const setup = (cleanup = vi.fn(async () => ({}))) => {
  const log = vi.fn();
  return { cleanup, log, handler: createDeletionPass({ cleanup, log }) };
};

describe('the deletionPass handler', () => {
  test('a valid payload runs the cleanup for the uid', async () => {
    const { cleanup, log, handler } = setup();
    await handler({ uid: 'u1' });
    expect(cleanup).toHaveBeenCalledExactlyOnceWith('u1');
    expect(log).not.toHaveBeenCalled();
  });

  test.each([[undefined], [null], [{}], [{ uid: '' }], [{ uid: 5 }], ['u1']])(
    'an invalid payload %j logs one ERROR line and ends',
    async (payload) => {
      const { cleanup, log, handler } = setup();
      await expect(handler(payload)).resolves.toBeUndefined();
      expect(cleanup).not.toHaveBeenCalled();
      expect(log).toHaveBeenCalledExactlyOnceWith({ severity: 'ERROR', message: 'accountDeletionTaskInvalid' });
    },
  );

  test('a throwing cleanup logs accountDeletionFailed with the uid and the pass, then rethrows', async () => {
    const failure = new Error('boom');
    const { log, handler } = setup(vi.fn().mockRejectedValue(failure));
    await expect(handler({ uid: 'u1' })).rejects.toBe(failure);
    expect(log).toHaveBeenCalledExactlyOnceWith({ severity: 'ERROR', message: 'accountDeletionFailed', uid: 'u1', pass: 'second' });
  });
});

const NOW = Date.parse('2026-12-15T10:00:00+01:00');
const FRESH = NOW / 1000 - 60;
const STALE = NOW / 1000 - 6 * 60;

const deleteSetup = () => {
  const touched = new Proxy({}, { get: () => assertUntouched() }) as unknown as Firestore;
  const auth = {
    updateUser: vi.fn(async () => ({})),
    revokeRefreshTokens: vi.fn(async () => undefined),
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

  test('a failing first pass logs accountDeletionFailed with the uid and the pass, then rethrows', async () => {
    const setup = deleteSetup();
    const failure = new Error('boom');
    setup.auth.updateUser.mockRejectedValue(failure);
    const request = { auth: { uid: 'u1', token: { auth_time: FRESH } }, data: {} };
    await expect(setup.handler(request)).rejects.toBe(failure);
    expect(setup.log).toHaveBeenCalledExactlyOnceWith({ severity: 'ERROR', message: 'accountDeletionFailed', uid: 'u1', pass: 'first' });
    expect(setup.enqueue).not.toHaveBeenCalled();
  });
});
