import { error } from 'firebase-functions/logger';
import { HttpsError } from 'firebase-functions/v2/identity';
import { beforeEach, expect, test, vi } from 'vitest';
import { guardSignUp } from './before-user-created.ts';

vi.mock('firebase-functions/logger', () => ({ error: vi.fn() }));

const refusal = expect.objectContaining({ code: 'permission-denied', message: 'REGISTRATION_CLOSED' });

beforeEach(() => {
  vi.clearAllMocks();
});

test('guardSignUp resolves when registration is open', async () => {
  await expect(guardSignUp(async () => ({ switches: { registration: 'open' } }))).resolves.toBeUndefined();
  expect(error).not.toHaveBeenCalled();
});

test('guardSignUp refuses when the config document is missing', async () => {
  const result = guardSignUp(async () => undefined);
  await expect(result).rejects.toBeInstanceOf(HttpsError);
  await expect(result).rejects.toEqual(refusal);
  expect(error).not.toHaveBeenCalled();
});

test('guardSignUp refuses when registration is closed', async () => {
  await expect(guardSignUp(async () => ({ switches: { registration: 'closed' } }))).rejects.toEqual(refusal);
  expect(error).not.toHaveBeenCalled();
});

test('guardSignUp refuses when the read fails', async () => {
  await expect(
    guardSignUp(async () => {
      throw new Error('unavailable');
    }),
  ).rejects.toEqual(refusal);
  expect(error).toHaveBeenCalledOnce();
  expect(error).toHaveBeenCalledWith('platform config read failed', { code: 'unknown' });
});

test('guardSignUp logs the error code when the read fails', async () => {
  await expect(
    guardSignUp(async () => {
      throw Object.assign(new Error('7 PERMISSION_DENIED: learners/x'), { code: 7 });
    }),
  ).rejects.toEqual(refusal);
  expect(error).toHaveBeenCalledOnce();
  expect(error).toHaveBeenCalledWith('platform config read failed', { code: 7 });
});

test('guardSignUp logs an unknown code when the read throws a non-error', async () => {
  await expect(guardSignUp(() => Promise.reject('boom'))).rejects.toEqual(refusal);
  expect(error).toHaveBeenCalledOnce();
  expect(error).toHaveBeenCalledWith('platform config read failed', { code: 'unknown' });
});

test('guardSignUp logs an unknown code when the error code is not a number or a string', async () => {
  await expect(
    guardSignUp(async () => {
      throw Object.assign(new Error('x'), { code: { secret: 'a@b.c' } });
    }),
  ).rejects.toEqual(refusal);
  expect(error).toHaveBeenCalledOnce();
  expect(error).toHaveBeenCalledWith('platform config read failed', { code: 'unknown' });
});
