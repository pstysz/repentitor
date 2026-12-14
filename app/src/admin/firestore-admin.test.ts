import type { Firestore } from 'firebase/firestore';
import { beforeEach, expect, it, vi } from 'vitest';
import { firestoreAdminPort } from './firestore-admin.ts';

const call = vi.fn(async (_name: string, _data: unknown): Promise<unknown> => undefined);
const port = () => firestoreAdminPort({} as Firestore, call);

beforeEach(() => {
  call.mockReset();
  call.mockResolvedValue(undefined);
});

it('setRegistration calls the setRegistration action with the state', async () => {
  await port().setRegistration('closed');

  expect(call).toHaveBeenCalledWith('setRegistration', { state: 'closed' });
});

it('recordIssue calls the recordIssue action with the exact input', async () => {
  await port().recordIssue({ uid: 'u1', reportId: 'r3', issue: 77 });

  expect(call).toHaveBeenCalledWith('recordIssue', { uid: 'u1', reportId: 'r3', issue: 77 });
});

it('rejectReport calls the rejectReport action with the exact input', async () => {
  await port().rejectReport({ uid: 'u1', reportId: 'r3', note: 'Not a bug.' });

  expect(call).toHaveBeenCalledWith('rejectReport', { uid: 'u1', reportId: 'r3', note: 'Not a bug.' });
});

it('rejectReport passes no note when none is given', async () => {
  await port().rejectReport({ uid: 'u1', reportId: 'r3' });

  expect(call).toHaveBeenCalledWith('rejectReport', { uid: 'u1', reportId: 'r3' });
});

it('a failed action rejects', async () => {
  call.mockRejectedValueOnce(new Error('permission-denied'));

  await expect(port().recordIssue({ uid: 'u1', reportId: 'r3', issue: 77 })).rejects.toThrow('permission-denied');
});
