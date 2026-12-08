import type { FirebaseApp } from 'firebase/app';
import {
  collection,
  type DocumentData,
  deleteField,
  getDoc,
  getDocsFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { beforeEach, expect, test, vi } from 'vitest';
import parameters from '../../../docs/parameters.md?raw';
import { DEFAULT_REMINDERS, newAccount, newLearner } from './fields.ts';
import { firestoreProfilePort, profileState, REPORT_LIST_LENGTH } from './firestore-profile.ts';
import type { ProfileFields, ProfileState } from './port.ts';

const batch = vi.hoisted(() => ({ set: vi.fn(), commit: vi.fn(async () => undefined) }));

vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(() => ({ kind: 'db' })),
  doc: vi.fn((_db: unknown, path: string) => ({ path })),
  writeBatch: vi.fn(() => batch),
  updateDoc: vi.fn(async () => undefined),
  setDoc: vi.fn(),
  getDoc: vi.fn(),
  collection: vi.fn((_db: unknown, path: string) => ({ path })),
  query: vi.fn((source: unknown, ...constraints: unknown[]) => ({ source, constraints })),
  orderBy: vi.fn((field: string, direction: string) => ({ orderBy: [field, direction] })),
  limit: vi.fn((count: number) => ({ limit: count })),
  getDocsFromServer: vi.fn(),
  deleteField: vi.fn(() => 'DELETE_FIELD'),
  onSnapshot: vi.fn(() => () => undefined),
  Timestamp: class {
    readonly ms: number;
    constructor(seconds: number, nanoseconds: number) {
      this.ms = seconds * 1000 + nanoseconds / 1_000_000;
    }
    toMillis(): number {
      return this.ms;
    }
  },
}));

const app = {} as FirebaseApp;
const BERLIN = 'Europe/Berlin';
const fields: ProfileFields = { displayName: 'Ada', nativeLanguage: 'pl', level: 'B1', interests: ['travel'] };
const counters = { openReports: 0, reportSeq: 0, answeredReports: 0 };
const learnerData = { ...fields, ...counters };
const present = (data?: DocumentData) => (data === undefined ? {} : { data });
const server = (data?: DocumentData) => ({ exists: data !== undefined, fromCache: false, ...present(data) });
const cache = (data?: DocumentData) => ({ exists: data !== undefined, fromCache: true, ...present(data) });
const snapshot = (data?: DocumentData, fromCache = false) => ({ exists: () => data !== undefined, data: () => data, metadata: { fromCache } });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(onSnapshot).mockReset();
  vi.mocked(onSnapshot).mockReturnValue(() => undefined);
});

type SnapshotCall = [unknown, unknown, (snap: unknown) => void, (error: Error) => void];

function watchCalls(): { states: ProfileState[]; account: SnapshotCall; learner: SnapshotCall } {
  const states: ProfileState[] = [];
  firestoreProfilePort(app).watch('learner-1', (state) => states.push(state));
  const [account, learner] = vi.mocked(onSnapshot).mock.calls as unknown as SnapshotCall[];
  if (account === undefined || learner === undefined) throw new Error('listeners missing');
  return { states, account, learner };
}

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

test('a cached learner is present with the account language and timezone', () => {
  expect(profileState(cache({ uiLanguage: 'pl', timezone: BERLIN }), cache(learnerData))).toEqual({
    status: 'present',
    data: { ...fields, ...counters, timezone: BERLIN, uiLanguage: 'pl', reminders: DEFAULT_REMINDERS },
  });
});

test('profileState carries the report counters of the learner', () => {
  const state = profileState(server({ timezone: BERLIN }), server({ ...learnerData, openReports: 2, reportSeq: 4 }));
  expect(state.status === 'present' && [state.data.openReports, state.data.reportSeq]).toEqual([2, 4]);
});

test.each([
  ['a stored count', { answeredReports: 3 }, 3],
  ['no stored field', {}, 0],
])('profileState gives answeredReports from %s', (_name, stored, expected) => {
  const state = profileState(server({ timezone: BERLIN }), server({ ...fields, openReports: 0, reportSeq: 0, ...stored }));
  expect(state.status === 'present' && state.data.answeredReports).toBe(expected);
});

test('an account without a language has no uiLanguage', () => {
  expect(profileState(server({ timezone: BERLIN }), server(learnerData))).toEqual({
    status: 'present',
    data: { ...fields, ...counters, timezone: BERLIN, reminders: DEFAULT_REMINDERS },
  });
});

test('profileState carries the stored reminders', () => {
  const reminders = { on: true, time: '18:30', days: [1, 3], language: 'pl', nextAt: 1 };
  expect(profileState(server({ timezone: BERLIN, reminders }), server(learnerData))).toEqual({
    status: 'present',
    data: { ...fields, ...counters, timezone: BERLIN, reminders },
  });
});

test.each([[undefined], ['x']])('profileState falls back to the onboarding reminders for %s', (reminders) => {
  const account = reminders === undefined ? { timezone: BERLIN } : { timezone: BERLIN, reminders };
  expect(profileState(server(account), server(learnerData))).toEqual({
    status: 'present',
    data: { ...fields, ...counters, timezone: BERLIN, reminders: DEFAULT_REMINDERS },
  });
});

test('profileState carries a stored level suggestion with at in milliseconds', () => {
  const levelSuggestion = { level: 'B2', reason: 'r', at: new Timestamp(1_764_000_000, 500_000_000) };
  expect(profileState(server({ timezone: BERLIN }), server({ ...learnerData, levelSuggestion }))).toEqual({
    status: 'present',
    data: {
      ...fields,
      ...counters,
      timezone: BERLIN,
      reminders: DEFAULT_REMINDERS,
      levelSuggestion: { level: 'B2', reason: 'r', at: 1_764_000_000_500 },
    },
  });
});

test.each([
  ['a level outside the scale', { level: 'B3', reason: 'r', at: new Timestamp(1, 0) }],
  ['an at that is not a timestamp', { level: 'B2', reason: 'r', at: null }],
  ['a missing reason', { level: 'B2', at: new Timestamp(1, 0) }],
  ['a value that is not a map', 'B2'],
])('profileState leaves out a level suggestion with %s', (_name, levelSuggestion) => {
  const state = profileState(server({ timezone: BERLIN }), server({ ...learnerData, levelSuggestion }));
  expect(state).toEqual({ status: 'present', data: { ...fields, ...counters, timezone: BERLIN, reminders: DEFAULT_REMINDERS } });
  expect(state.status === 'present' && 'levelSuggestion' in state.data).toBe(false);
});

test('profileState carries the consent keys of the account', () => {
  const consents = { a_b: { acceptedAt: new Timestamp(1, 0) } };
  expect(profileState(server({ timezone: BERLIN, consents }), server(learnerData))).toEqual({
    status: 'present',
    data: { ...fields, ...counters, timezone: BERLIN, reminders: DEFAULT_REMINDERS, consents: ['a_b'] },
  });
});

test('profileState has no consents field for an account without consents', () => {
  const state = profileState(server({ timezone: BERLIN }), server(learnerData));
  expect(state.status === 'present' && 'consents' in state.data).toBe(false);
});

test('a learner without an account document from the cache is loading', () => {
  expect(profileState(cache(), cache(learnerData))).toEqual({ status: 'loading' });
});

test('a learner without an account document from the server is an error', () => {
  expect(profileState(server(), server(learnerData))).toEqual({ status: 'error' });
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
  const learner = { ...newLearner(fields), levelSuggestion: { level: 'B2' as const, reason: 'r', at: 1 } };
  await expect(firestoreProfilePort(app).onboard('learner-1', newAccount('en', 'en', BERLIN), learner)).rejects.toThrow();
  expect(writeBatch).not.toHaveBeenCalled();
});

test('legalVersions reads both versions from the platform config', async () => {
  vi.mocked(getDoc).mockResolvedValueOnce(snapshot({ policyVersion: '2026-12-07', termsVersion: '2026-12-08' }) as never);
  await expect(firestoreProfilePort(app).legalVersions()).resolves.toEqual({ policyVersion: '2026-12-07', termsVersion: '2026-12-08' });
  expect(getDoc).toHaveBeenCalledWith({ path: 'platform/config' });
});

test.each([
  ['a missing document', undefined],
  ['a missing terms version', { policyVersion: '2026-12-07' }],
])('legalVersions is undefined for %s', async (_name, data) => {
  vi.mocked(getDoc).mockResolvedValueOnce(snapshot(data) as never);
  await expect(firestoreProfilePort(app).legalVersions()).resolves.toBeUndefined();
});

test('legalVersions is undefined when the read fails', async () => {
  vi.mocked(getDoc).mockRejectedValueOnce(new Error('unavailable'));
  await expect(firestoreProfilePort(app).legalVersions()).resolves.toBeUndefined();
});

test('updateProfile writes only the given keys', async () => {
  await firestoreProfilePort(app).updateProfile('learner-1', { level: 'B2' });
  expect(updateDoc).toHaveBeenCalledWith({ path: 'learners/learner-1' }, { level: 'B2' });
});

test('updateProfile sends only the profile keys', async () => {
  const fieldsWithCounters = { ...fields, openReports: 3, reportSeq: 4, levelSuggestion: 'C1' } as unknown as ProfileFields;
  await firestoreProfilePort(app).updateProfile('learner-1', fieldsWithCounters);
  expect(updateDoc).toHaveBeenCalledWith({ path: 'learners/learner-1' }, fields);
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

test('setUiLanguage rewrites the reminder language when given', async () => {
  await firestoreProfilePort(app).setUiLanguage('learner-1', 'pl', 'pl');
  expect(updateDoc).toHaveBeenCalledTimes(1);
  expect(updateDoc).toHaveBeenCalledWith({ path: 'accounts/learner-1' }, { uiLanguage: 'pl', 'reminders.language': 'pl' });
});

test('setReminders replaces the whole map', async () => {
  const reminders = { on: true, time: '18:30', days: [1, 3], language: 'pl' };
  await firestoreProfilePort(app).setReminders('learner-1', reminders);
  expect(updateDoc).toHaveBeenCalledWith({ path: 'accounts/learner-1' }, { reminders });
});

test('setReminders refuses a map the schema rejects', async () => {
  await expect(firestoreProfilePort(app).setReminders('learner-1', { ...DEFAULT_REMINDERS, days: [0] })).rejects.toThrow();
  expect(updateDoc).not.toHaveBeenCalled();
});

test('watch listens to both documents with metadata changes and reports an error', () => {
  const states: ProfileState[] = [];
  const unsubscribe = vi.fn();
  vi.mocked(onSnapshot).mockReturnValueOnce(unsubscribe).mockReturnValueOnce(unsubscribe);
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
  accountCall?.[2](snapshot({ uiLanguage: 'pl', timezone: BERLIN }));
  learnerCall?.[2](snapshot(learnerData));
  expect(states.at(-1)).toEqual({
    status: 'present',
    data: { ...fields, ...counters, timezone: BERLIN, uiLanguage: 'pl', reminders: DEFAULT_REMINDERS },
  });
});

test('watch shows absent only after the server confirms both documents are missing', () => {
  const { states, account, learner } = watchCalls();
  account[2](snapshot(undefined, true));
  learner[2](snapshot(undefined, true));
  expect(states.at(-1)).toEqual({ status: 'loading' });
  account[2](snapshot(undefined, false));
  learner[2](snapshot(undefined, false));
  expect(states.at(-1)).toEqual({ status: 'absent' });
});

test('watch reports an account listener error and a later learner snapshot keeps it', () => {
  const { states, account, learner } = watchCalls();
  account[2](snapshot({ uiLanguage: 'pl' }));
  account[3](new Error('denied'));
  expect(states.at(-1)).toEqual({ status: 'error' });
  learner[2](snapshot(learnerData));
  expect(states.at(-1)).toEqual({ status: 'error' });
});

const storedReport = (overrides: DocumentData = {}) => ({
  key: 'L01:ex:L01-e01',
  lessonId: 'L01',
  kind: 'exercise',
  targetId: 'L01-e01',
  reason: 'wrong-answer',
  comment: 'c',
  userAnswer: null,
  verdict: null,
  snapshot: null,
  createdAt: new Timestamp(1_764_000_000, 500_000_000),
  status: 'open',
  ...overrides,
});

const reportDocs = (...docs: [string, DocumentData][]) => ({ docs: docs.map(([id, data]) => ({ id, data: () => data })) }) as never;

test('reports queries the newest reports from the server', async () => {
  vi.mocked(getDocsFromServer).mockResolvedValueOnce(reportDocs(['r2', storedReport()]));
  const rows = await firestoreProfilePort(app).reports('learner-1');
  expect(collection).toHaveBeenCalledWith({ kind: 'db' }, 'learners/learner-1/reports');
  expect(orderBy).toHaveBeenCalledWith('createdAt', 'desc');
  expect(limit).toHaveBeenCalledWith(REPORT_LIST_LENGTH);
  expect(query).toHaveBeenCalledWith({ path: 'learners/learner-1/reports' }, { orderBy: ['createdAt', 'desc'] }, { limit: REPORT_LIST_LENGTH });
  expect(getDocsFromServer).toHaveBeenCalledTimes(1);
  expect(rows).toEqual([{ id: 'r2', key: 'L01:ex:L01-e01', status: 'open', createdAt: 1_764_000_000_500, snapshot: null }]);
});

test('reports keeps the server order and carries the resolution', async () => {
  const resolution = { at: 1_764_000_100_000, by: 'model', note: 'ok', code: 'rejected' };
  vi.mocked(getDocsFromServer).mockResolvedValueOnce(
    reportDocs(['r10', storedReport({ status: 'rejected', resolution })], ['r9', storedReport({ snapshot: { en: 'dog' } })]),
  );
  const rows = await firestoreProfilePort(app).reports('learner-1');
  expect(rows.map((row) => row.id)).toEqual(['r10', 'r9']);
  expect(rows[0]?.resolution).toEqual({ at: 1_764_000_100_000, note: 'ok', code: 'rejected' });
  expect(rows[1]?.snapshot).toEqual({ en: 'dog' });
});

test.each([
  ['a document that fails the report schema', storedReport({ status: 'bogus' })],
  ['a createdAt that is not a timestamp', storedReport({ createdAt: 5 })],
])('reports drops %s', async (_name, bad) => {
  vi.mocked(getDocsFromServer).mockResolvedValueOnce(reportDocs(['r3', bad], ['r2', storedReport()]));
  const rows = await firestoreProfilePort(app).reports('learner-1');
  expect(rows.map((row) => row.id)).toEqual(['r2']);
});

test('reports rejects when the server read fails', async () => {
  vi.mocked(getDocsFromServer).mockRejectedValueOnce(new Error('unavailable'));
  await expect(firestoreProfilePort(app).reports('learner-1')).rejects.toThrow('unavailable');
});

type SourcesCall = [{ path: string }, (snap: unknown) => void, (error: Error) => void];

const sourceDocs = (...docs: [string, DocumentData][]) => ({ docs: docs.map(([id, data]) => ({ id, data: () => data })) });

function watchLinkedCalls(): { emitted: unknown[][]; call: SourcesCall; stop: ReturnType<typeof vi.fn>; unsubscribe: () => void } {
  const emitted: unknown[][] = [];
  const stop = vi.fn();
  vi.mocked(onSnapshot).mockReturnValueOnce(stop);
  const unsubscribe = firestoreProfilePort(app).watchLinkedDocs('learner-1', (docs) => emitted.push(docs));
  const call = vi.mocked(onSnapshot).mock.calls[0] as unknown as SourcesCall;
  return { emitted, call, stop, unsubscribe };
}

test('watchLinkedDocs listens to the sources collection and returns the unsubscribe', () => {
  const { call, stop, unsubscribe } = watchLinkedCalls();
  expect(collection).toHaveBeenCalledWith({ kind: 'db' }, 'learners/learner-1/sources');
  expect(call[0]).toEqual({ path: 'learners/learner-1/sources' });
  expect(stop).not.toHaveBeenCalled();
  unsubscribe();
  expect(stop).toHaveBeenCalledTimes(1);
});

test('watchLinkedDocs emits only sources with a docId, titled from sync.title, in snapshot order', () => {
  const { emitted, call } = watchLinkedCalls();
  call[1](
    sourceDocs(
      ['s2', { docId: 'doc-2', sync: { title: 'Lesson notes' } }],
      ['seed', { sections: {} }],
      ['s1', { docId: 'doc-1', sync: { title: 'Phrasal verbs' } }],
    ),
  );
  expect(emitted).toEqual([
    [
      { id: 's2', title: 'Lesson notes' },
      { id: 's1', title: 'Phrasal verbs' },
    ],
  ]);
});

test.each([
  ['no sync map', { docId: 'doc-1' }],
  ['a sync map without a title', { docId: 'doc-1', sync: { lastRunAt: 1 } }],
  ['a title that is not a string', { docId: 'doc-1', sync: { title: 5 } }],
])('watchLinkedDocs gives a linked source with %s no title', (_name, data) => {
  const { emitted, call } = watchLinkedCalls();
  call[1](sourceDocs(['s1', data]));
  expect(emitted).toEqual([[{ id: 's1' }]]);
});

test('watchLinkedDocs emits an empty list for a source that has no docId', () => {
  const { emitted, call } = watchLinkedCalls();
  call[1](sourceDocs(['seed', { sections: {} }], ['bad', { docId: 7 }]));
  expect(emitted).toEqual([[]]);
});

test('watchLinkedDocs emits an empty list and does not throw on a listener error', () => {
  const { emitted, call } = watchLinkedCalls();
  expect(() => call[2](new Error('denied'))).not.toThrow();
  expect(emitted).toEqual([[]]);
});

test('REPORT_LIST_LENGTH is the report list length of the parameters', () => {
  expect(parameters).toContain(`| Report list length | the ${REPORT_LIST_LENGTH} newest reports`);
});
