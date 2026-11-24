import type { FirebaseApp } from 'firebase/app';
import { type DocumentData, deleteField, onSnapshot, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { beforeEach, expect, test, vi } from 'vitest';
import { newAccount, newLearner } from './fields.ts';
import { firestoreProfilePort, profileState } from './firestore-profile.ts';
import type { ProfileFields, ProfileState } from './port.ts';

const batch = vi.hoisted(() => ({ set: vi.fn(), commit: vi.fn(async () => undefined) }));

vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(() => ({ kind: 'db' })),
  doc: vi.fn((_db: unknown, path: string) => ({ path })),
  writeBatch: vi.fn(() => batch),
  updateDoc: vi.fn(async () => undefined),
  setDoc: vi.fn(),
  deleteField: vi.fn(() => 'DELETE_FIELD'),
  onSnapshot: vi.fn(() => () => undefined),
}));

const app = {} as FirebaseApp;
const BERLIN = 'Europe/Berlin';
const fields: ProfileFields = { displayName: 'Ada', nativeLanguage: 'pl', level: 'B1', interests: ['travel'] };
const learnerData = { ...fields, openReports: 0, reportSeq: 0 };
const present = (data?: DocumentData) => (data === undefined ? {} : { data });
const server = (data?: DocumentData) => ({ exists: data !== undefined, fromCache: false, ...present(data) });
const cache = (data?: DocumentData) => ({ exists: data !== undefined, fromCache: true, ...present(data) });
const snapshot = (data?: DocumentData) => ({ exists: () => data !== undefined, data: () => data, metadata: { fromCache: false } });

beforeEach(() => {
  vi.clearAllMocks();
});

test('an undefined snapshot is loading', () => {
  expect(profileState(undefined, server())).toEqual({ status: 'loading' });
  expect(profileState(server(), undefined)).toEqual({ status: 'loading' });
});

test('an absent learner from the cache is loading', () => {
  expect(profileState(cache(), cache())).toEqual({ status: 'loading' });
});

test('an absent learner from the server is absent', () => {
  expect(profileState(server(), server())).toEqual({ status: 'absent' });
});

test('a cached learner is present with the account language', () => {
  expect(profileState(cache({ uiLanguage: 'pl' }), cache(learnerData))).toEqual({
    status: 'present',
    data: { ...fields, uiLanguage: 'pl' },
  });
});

test('a learner without an account document has no uiLanguage', () => {
  expect(profileState(server(), server(learnerData))).toEqual({ status: 'present', data: fields });
});

test('onboard writes both documents in one batch', async () => {
  await firestoreProfilePort(app).onboard('learner-1', newAccount('pl', 'en', BERLIN), newLearner(fields));
  expect(writeBatch).toHaveBeenCalledTimes(1);
  expect(batch.set).toHaveBeenCalledTimes(2);
  expect(batch.set).toHaveBeenCalledWith({ path: 'accounts/learner-1' }, expect.objectContaining({ pushTokens: [] }));
  expect(batch.set).toHaveBeenCalledWith({ path: 'learners/learner-1' }, expect.objectContaining({ openReports: 0 }));
  expect(batch.commit).toHaveBeenCalledTimes(1);
  expect(setDoc).not.toHaveBeenCalled();
});

test('onboard rejects an account with consents before any write', async () => {
  const account = { ...newAccount('en', 'en', BERLIN), consents: { a_b: { acceptedAt: 1 } } };
  await expect(firestoreProfilePort(app).onboard('learner-1', account, newLearner(fields))).rejects.toThrow();
  expect(writeBatch).not.toHaveBeenCalled();
});

test('onboard rejects a learner with a level suggestion before any write', async () => {
  const learner = { ...newLearner(fields), levelSuggestion: 'B2' };
  await expect(firestoreProfilePort(app).onboard('learner-1', newAccount('en', 'en', BERLIN), learner)).rejects.toThrow();
  expect(writeBatch).not.toHaveBeenCalled();
});

test('updateProfile writes only the given keys', async () => {
  await firestoreProfilePort(app).updateProfile('learner-1', { level: 'B2' });
  expect(updateDoc).toHaveBeenCalledWith({ path: 'learners/learner-1' }, { level: 'B2' });
});

test('updateProfile with no fields writes nothing', async () => {
  await firestoreProfilePort(app).updateProfile('learner-1', {});
  expect(updateDoc).not.toHaveBeenCalled();
});

test('setUiLanguage with null deletes the field', async () => {
  await firestoreProfilePort(app).setUiLanguage('learner-1', null);
  expect(updateDoc).toHaveBeenCalledWith({ path: 'accounts/learner-1' }, { uiLanguage: deleteField() });
});

test('setUiLanguage writes the language', async () => {
  await firestoreProfilePort(app).setUiLanguage('learner-1', 'pl');
  expect(updateDoc).toHaveBeenCalledWith({ path: 'accounts/learner-1' }, { uiLanguage: 'pl' });
});

test('watch listens to both documents with metadata changes and reports an error', () => {
  const states: ProfileState[] = [];
  const unsubscribe = vi.fn();
  vi.mocked(onSnapshot).mockReturnValue(unsubscribe);
  const stop = firestoreProfilePort(app).watch('learner-1', (state) => states.push(state));
  expect(onSnapshot).toHaveBeenCalledTimes(2);
  for (const call of vi.mocked(onSnapshot).mock.calls) expect(call[1]).toEqual({ includeMetadataChanges: true });
  const onError = vi.mocked(onSnapshot).mock.calls[1]?.[3] as (error: Error) => void;
  onError(new Error('denied'));
  expect(states).toEqual([{ status: 'error' }]);
  stop();
  expect(unsubscribe).toHaveBeenCalledTimes(2);
});

test('watch emits the combined state once both snapshots arrived', () => {
  const states: ProfileState[] = [];
  firestoreProfilePort(app).watch('learner-1', (state) => states.push(state));
  const [accountCall, learnerCall] = vi.mocked(onSnapshot).mock.calls as unknown as [unknown, unknown, (snap: unknown) => void][];
  accountCall?.[2](snapshot({ uiLanguage: 'pl' }));
  learnerCall?.[2](snapshot(learnerData));
  expect(states.at(-1)).toEqual({ status: 'present', data: { ...fields, uiLanguage: 'pl' } });
});
