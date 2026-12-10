import type { AdminAction } from '@repentitor/core/platform/admin-actions';
import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import { auditDetailsSchema } from '@repentitor/core/store/audit-log';
import { getFirestore } from 'firebase-admin/firestore';
import { onCall } from 'firebase-functions/v2/https';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { RUNTIME_ACCOUNT } from '../service-accounts.ts';
import { ADMIN_CALLABLE_OPTIONS, adminAction, createAdminHandler } from './action.ts';

vi.mock('firebase-functions/v2/https', async (importOriginal) => {
  const original = await importOriginal<typeof import('firebase-functions/v2/https')>();
  return { ...original, onCall: vi.fn(original.onCall) };
});

vi.mock('firebase-admin/firestore', async (importOriginal) => {
  const original = await importOriginal<typeof import('firebase-admin/firestore')>();
  return { ...original, getFirestore: vi.fn(() => untouchedDb) };
});

const untouchedDb = new Proxy(
  {},
  {
    get: (_target, property) => {
      throw new Error(`the database was read: ${String(property)}`);
    },
  },
) as never;

const ADMIN = { auth: { uid: 'admin-1', token: { admin: true } }, data: { subject: 'learner-1' } };
const NAME = 'fixtureAction' as AdminAction;

const fixture = (run = vi.fn(async () => 'done')) => ({ name: NAME, input: auditDetailsSchema, run });

beforeEach(() => {
  vi.mocked(getFirestore).mockClear();
});

describe('ADMIN_CALLABLE_OPTIONS', () => {
  test('enforces App Check and holds the limits of one operator account', () => {
    expect(ADMIN_CALLABLE_OPTIONS).toStrictEqual({
      region: FUNCTIONS_REGION,
      timeoutSeconds: 60,
      maxInstances: 2,
      serviceAccount: RUNTIME_ACCOUNT,
      enforceAppCheck: true,
    });
  });
});

describe('adminAction', () => {
  test('wraps onCall with the admin callable options', () => {
    adminAction(fixture());
    expect(vi.mocked(onCall).mock.calls.at(-1)?.[0]).toStrictEqual(ADMIN_CALLABLE_OPTIONS);
  });

  test('takes the database once, on the first call', async () => {
    const callable = adminAction(fixture());
    expect(getFirestore).not.toHaveBeenCalled();
    const request = { auth: { uid: 'u', token: { admin: false } }, data: {} } as never;
    await expect(callable.run(request)).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(callable.run(request)).rejects.toMatchObject({ code: 'permission-denied' });
    expect(getFirestore).toHaveBeenCalledTimes(1);
  });
});

describe('createAdminHandler before the action runs', () => {
  test.each([
    ['no auth', { data: {} }],
    ['no admin claim', { auth: { uid: 'u', token: {} }, data: {} }],
    ['a false claim', { auth: { uid: 'u', token: { admin: false } }, data: {} }],
    ['a truthy string claim', { auth: { uid: 'u', token: { admin: 'true' } }, data: {} }],
  ])('refuses %s with permission-denied and reads nothing', async (_name, request) => {
    const run = vi.fn();
    const handler = createAdminHandler(fixture(run), { db: untouchedDb });
    await expect(handler(request)).rejects.toMatchObject({ code: 'permission-denied', message: 'PERMISSION_DENIED' });
    expect(run).not.toHaveBeenCalled();
  });

  test.each([
    ['no data', undefined],
    ['a string', 'x'],
    ['a nested value', { a: { b: 1 } }],
    ['a long string', { a: 'x'.repeat(129) }],
  ])('refuses %s with invalid-argument and reads nothing', async (_name, data) => {
    const run = vi.fn();
    const handler = createAdminHandler(fixture(run), { db: untouchedDb });
    await expect(handler({ ...ADMIN, data })).rejects.toMatchObject({ code: 'invalid-argument', message: 'INVALID_PAYLOAD' });
    expect(run).not.toHaveBeenCalled();
  });

  test('hands the parsed input, the admin uid and the database to the action', async () => {
    const run = vi.fn(async () => 'done');
    const handler = createAdminHandler(fixture(run), { db: untouchedDb });
    await expect(handler(ADMIN)).resolves.toBe('done');
    const context = (run.mock.calls as unknown as [{ db: unknown; input: unknown; actorUid: unknown }][])[0]?.[0];
    expect(context?.db === untouchedDb).toBe(true);
    expect(context?.input).toStrictEqual(ADMIN.data);
    expect(context?.actorUid).toBe('admin-1');
  });
});
