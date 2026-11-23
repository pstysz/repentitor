import { HttpsError } from 'firebase-functions/v2/identity';
import { expect, test } from 'vitest';
import { guardSignUp } from './before-user-created.ts';

const refusal = expect.objectContaining({ code: 'permission-denied', message: 'REGISTRATION_CLOSED' });

test('guardSignUp resolves when registration is open', async () => {
  await expect(guardSignUp(async () => ({ switches: { registration: 'open' } }))).resolves.toBeUndefined();
});

test('guardSignUp refuses when the config document is missing', async () => {
  const result = guardSignUp(async () => undefined);
  await expect(result).rejects.toBeInstanceOf(HttpsError);
  await expect(result).rejects.toEqual(refusal);
});

test('guardSignUp refuses when registration is closed', async () => {
  await expect(guardSignUp(async () => ({ switches: { registration: 'closed' } }))).rejects.toEqual(refusal);
});

test('guardSignUp refuses when the read fails', async () => {
  await expect(
    guardSignUp(async () => {
      throw new Error('unavailable');
    }),
  ).rejects.toEqual(refusal);
});
