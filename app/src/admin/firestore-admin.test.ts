import { type Firestore, getDocFromServer, getDocsFromServer, Timestamp } from 'firebase/firestore';
import { beforeEach, expect, it, vi } from 'vitest';
import { firestoreAdminPort } from './firestore-admin.ts';

vi.mock('firebase/firestore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/firestore')>()),
  collection: vi.fn(),
  doc: vi.fn((_db: unknown, path: string) => ({ path })),
  query: vi.fn(),
  getDocsFromServer: vi.fn(),
  getDocFromServer: vi.fn(),
}));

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

it('setModelFeatures calls the setModelFeatures action with the state', async () => {
  await port().setModelFeatures('off');

  expect(call).toHaveBeenCalledWith('setModelFeatures', { state: 'off' });
});

it('setTaskModel calls the setTaskModel action with the exact input', async () => {
  await port().setTaskModel({ taskClass: 'hint', model: 'model-b' });

  expect(call).toHaveBeenCalledWith('setTaskModel', { taskClass: 'hint', model: 'model-b' });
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

const SOURCE = 'a'.repeat(64);

it('listAccounts calls listAccounts and returns the parsed rows', async () => {
  const account = { uid: 'u1', email: 'a@example.com', createdAt: 1, blocked: false, monthCost: 0.5, dayRequests: 2, sourceIds: [SOURCE] };
  call.mockResolvedValueOnce({ data: { accounts: [account] } });

  expect(await port().listAccounts()).toEqual([account]);
  expect(call).toHaveBeenCalledWith('listAccounts', {});
});

it('listAccounts rejects a result of the wrong shape', async () => {
  call.mockResolvedValueOnce({ data: { accounts: [{ uid: 'u1' }] } });

  await expect(port().listAccounts()).rejects.toThrow();
});

it('listAccounts rejects a result without data', async () => {
  call.mockResolvedValueOnce(undefined);

  await expect(port().listAccounts()).rejects.toThrow();
});

it('blockAccount and unblockAccount call their actions with the uid', async () => {
  await port().blockAccount('u1');
  await port().unblockAccount('u2');

  expect(call).toHaveBeenNthCalledWith(1, 'blockAccount', { uid: 'u1' });
  expect(call).toHaveBeenNthCalledWith(2, 'unblockAccount', { uid: 'u2' });
});

it('deleteAccount calls the deleteAccount action with the uid', async () => {
  await port().deleteAccount('u1');

  expect(call).toHaveBeenCalledWith('deleteAccount', { uid: 'u1' });
});

it('unlinkSource calls the unlinkSource action with the exact input', async () => {
  await port().unlinkSource({ uid: 'u1', sourceId: SOURCE });

  expect(call).toHaveBeenCalledWith('unlinkSource', { uid: 'u1', sourceId: SOURCE });
});

it('setLimitOverride calls the setLimitOverride action with the exact input', async () => {
  await port().setLimitOverride({ uid: 'u1', override: { dailyRequests: 300, monthCost: 5.5 } });
  await port().setLimitOverride({ uid: 'u2', override: null });

  expect(call).toHaveBeenNthCalledWith(1, 'setLimitOverride', { uid: 'u1', override: { dailyRequests: 300, monthCost: 5.5 } });
  expect(call).toHaveBeenNthCalledWith(2, 'setLimitOverride', { uid: 'u2', override: null });
});

it('retrySync calls the retrySync action with the exact input', async () => {
  await port().retrySync({ uid: 'u1', sourceId: SOURCE });

  expect(call).toHaveBeenCalledWith('retrySync', { uid: 'u1', sourceId: SOURCE });
});

it('regenerateLessons calls the action with the exact input and returns the parsed result', async () => {
  const result = { below: 12, marked: 10, reservation: 1.76 };
  call.mockResolvedValueOnce({ data: result });

  expect(await port().regenerateLessons({ uid: 'u1', dryRun: true })).toEqual(result);
  expect(call).toHaveBeenCalledWith('regenerateLessons', { uid: 'u1', dryRun: true });
});

it('regenerateLessons rejects a result of the wrong shape', async () => {
  call.mockResolvedValueOnce({ data: { below: -1, marked: 0, reservation: 0 } });

  await expect(port().regenerateLessons({ uid: 'u1', dryRun: false })).rejects.toThrow();
});

it('a failed action rejects', async () => {
  call.mockRejectedValueOnce(new Error('permission-denied'));

  await expect(port().recordIssue({ uid: 'u1', reportId: 'r3', issue: 77 })).rejects.toThrow('permission-denied');
});

const mirror = (uid: string, reportId: string) => ({
  id: `${uid}_${reportId}`,
  data: () => ({
    uid,
    key: 'L01:a1',
    lessonId: 'L01',
    kind: 'item',
    targetId: 'a1',
    reason: 'wrong-answer',
    comment: '',
    userAnswer: null,
    verdict: null,
    snapshot: null,
    createdAt: new Timestamp(1, 0),
    status: 'open',
  }),
});

function serveQueue(mirrors: ReturnType<typeof mirror>[], languages: Record<string, string>): void {
  vi.mocked(getDocsFromServer).mockResolvedValue({ docs: mirrors, size: mirrors.length } as never);
  vi.mocked(getDocFromServer).mockReset();
  vi.mocked(getDocFromServer).mockImplementation(async (ref) => {
    const language = languages[ref.path];
    if (language === undefined) throw new Error('unavailable');
    return { get: (field: string) => (field === 'nativeLanguage' ? language : undefined) } as never;
  });
}

const THREE_OF_TWO = [mirror('u1', 'r1'), mirror('u2', 'r1'), mirror('u1', 'r2')];

it('reportQueue reads the learner of each account of a page once', async () => {
  serveQueue(THREE_OF_TWO, { 'learners/u1': 'pl', 'learners/u2': 'de' });

  const { entries } = await port().reportQueue();

  expect(vi.mocked(getDocFromServer).mock.calls.map(([ref]) => ref.path)).toEqual(['learners/u1', 'learners/u2']);
  expect(entries.map(({ nativeLanguage }) => nativeLanguage)).toEqual(['pl', 'de', 'pl']);
});

it('reportQueue returns every entry when one learner read fails', async () => {
  serveQueue(THREE_OF_TWO, { 'learners/u2': 'de' });

  const { entries } = await port().reportQueue();

  expect(entries.map(({ uid, id }) => `${uid}/${id}`)).toEqual(['u1/r1', 'u2/r1', 'u1/r2']);
  expect(entries[0]).not.toHaveProperty('nativeLanguage');
  expect(entries[1]).toHaveProperty('nativeLanguage', 'de');
  expect(entries[2]).not.toHaveProperty('nativeLanguage');
});

it('reportQueue drops a native language that is no language tag', async () => {
  serveQueue([mirror('u1', 'r1')], { 'learners/u1': 'not a tag' });

  const { entries } = await port().reportQueue();

  expect(entries[0]).not.toHaveProperty('nativeLanguage');
});

it('reportQueue returns an entry whose uid is no document id', async () => {
  serveQueue([mirror('a/b', 'r1')], {});

  const { entries } = await port().reportQueue();

  expect(entries.map(({ uid }) => uid)).toEqual(['a/b']);
  expect(entries[0]).not.toHaveProperty('nativeLanguage');
});
