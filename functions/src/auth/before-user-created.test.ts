import type { Firestore } from 'firebase-admin/firestore';
import { write } from 'firebase-functions/logger';
import { HttpsError } from 'firebase-functions/v2/identity';
import { beforeEach, expect, test, vi } from 'vitest';
import { guardSignUp } from './before-user-created.ts';

vi.mock('firebase-functions/logger', () => ({ write: vi.fn() }));
vi.mock('firebase-admin/firestore', async (original) => ({
  ...(await original<typeof import('firebase-admin/firestore')>()),
  FieldValue: { increment: (n: number) => n },
}));

const refusal = expect.objectContaining({ code: 'permission-denied', message: 'REGISTRATION_CLOSED' });

const NOW = Date.parse('2026-12-01T10:00:00+01:00');
const LIMITS = { registrationClose: 32, accountCap: 5 };
const open = { switches: { registration: 'open' }, limits: LIMITS };

const runTransaction = vi.fn();
const set = vi.fn().mockResolvedValue(undefined);
const db = { doc: vi.fn(() => ({ set })), runTransaction } as unknown as Firestore;
const guard = (read: () => Promise<unknown>) => guardSignUp({ read, db, now: () => NOW });

beforeEach(() => {
  vi.clearAllMocks();
});

test('guardSignUp refuses when the config document is missing', async () => {
  const result = guard(async () => undefined);
  await expect(result).rejects.toBeInstanceOf(HttpsError);
  await expect(result).rejects.toEqual(refusal);
  expect(write).not.toHaveBeenCalled();
  expect(set).not.toHaveBeenCalled();
  expect(runTransaction).not.toHaveBeenCalled();
});

test('guardSignUp refuses when registration is closed', async () => {
  await expect(guard(async () => ({ ...open, switches: { registration: 'closed' } }))).rejects.toEqual(refusal);
  expect(write).not.toHaveBeenCalled();
  expect(set).not.toHaveBeenCalled();
  expect(runTransaction).not.toHaveBeenCalled();
});

test('guardSignUp refuses when the service is not normal', async () => {
  await expect(guard(async () => ({ ...open, serviceState: 'degraded' }))).rejects.toEqual(refusal);
  expect(runTransaction).not.toHaveBeenCalled();
});

test('guardSignUp refuses when the limits are missing', async () => {
  await expect(guard(async () => ({ switches: { registration: 'open' } }))).rejects.toEqual(refusal);
  expect(runTransaction).not.toHaveBeenCalled();
});

test('guardSignUp refuses when the read fails', async () => {
  await expect(
    guard(async () => {
      throw new Error('unavailable');
    }),
  ).rejects.toEqual(refusal);
  expect(write).toHaveBeenCalledExactlyOnceWith({ severity: 'ERROR', message: 'platform config read failed', code: 'unknown' });
  expect(set).toHaveBeenCalledExactlyOnceWith({ errors: { beforeUserCreated: 1 } }, { merge: true });
  expect(runTransaction).not.toHaveBeenCalled();
});

test('guardSignUp logs the error code when the read fails', async () => {
  await expect(
    guard(async () => {
      throw Object.assign(new Error('7 PERMISSION_DENIED: learners/x'), { code: 7 });
    }),
  ).rejects.toEqual(refusal);
  expect(write).toHaveBeenCalledExactlyOnceWith({ severity: 'ERROR', message: 'platform config read failed', code: 7 });
  expect(set).toHaveBeenCalledExactlyOnceWith({ errors: { beforeUserCreated: 1 } }, { merge: true });
});

test('guardSignUp logs an unknown code when the read throws a non-error', async () => {
  await expect(guard(() => Promise.reject('boom'))).rejects.toEqual(refusal);
  expect(write).toHaveBeenCalledExactlyOnceWith({ severity: 'ERROR', message: 'platform config read failed', code: 'unknown' });
  expect(set).toHaveBeenCalledExactlyOnceWith({ errors: { beforeUserCreated: 1 } }, { merge: true });
});

test('guardSignUp logs an unknown code when the error code is not a number or a string', async () => {
  await expect(
    guard(async () => {
      throw Object.assign(new Error('x'), { code: { secret: 'a@b.c' } });
    }),
  ).rejects.toEqual(refusal);
  expect(write).toHaveBeenCalledExactlyOnceWith({ severity: 'ERROR', message: 'platform config read failed', code: 'unknown' });
  expect(set).toHaveBeenCalledExactlyOnceWith({ errors: { beforeUserCreated: 1 } }, { merge: true });
});

test('guardSignUp refuses and logs the code when the transaction fails', async () => {
  runTransaction.mockRejectedValue(Object.assign(new Error('10 ABORTED'), { code: 10 }));
  await expect(guard(async () => open)).rejects.toEqual(refusal);
  expect(write).toHaveBeenCalledExactlyOnceWith({ severity: 'ERROR', message: 'sign-up transaction failed', code: 10 });
  expect(set).toHaveBeenCalledExactlyOnceWith({ errors: { beforeUserCreated: 1 } }, { merge: true });
});

test('guardSignUp refuses and logs an unknown code when the usage document fails the schema', async () => {
  const tx = { get: vi.fn().mockResolvedValue({ exists: true, data: () => ({ current: { month: 'x' } }) }) };
  runTransaction.mockImplementation((update: (tx: unknown) => Promise<unknown>) => update(tx));
  await expect(guard(async () => open)).rejects.toEqual(refusal);
  expect(write).toHaveBeenCalledExactlyOnceWith({ severity: 'ERROR', message: 'sign-up transaction failed', code: 'unknown' });
  expect(set).toHaveBeenCalledExactlyOnceWith({ errors: { beforeUserCreated: 1 } }, { merge: true });
});
