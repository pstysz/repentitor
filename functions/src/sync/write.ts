import type { Lesson } from '@repentitor/core/lesson/schema';
import type { SyncTask } from '@repentitor/core/platform/sync-task';
import type { LessonDoc } from '@repentitor/core/store/lesson';
import { learnerPath, lessonPath, platformUsagePath, sourcePath, syncFailurePath } from '@repentitor/core/store/paths';
import { type BatchRecord, markMissing, type SectionState, type SourceState, type StoredLesson } from '@repentitor/pipeline/run';
import {
  type DocumentData,
  type DocumentReference,
  type DocumentSnapshot,
  FieldValue,
  type Firestore,
  type QuerySnapshot,
  Timestamp,
  type Transaction,
} from 'firebase-admin/firestore';
import type { DocCase } from './doc-read.ts';
import { entryOf, heldOf, nextCount, setEntry, type Tally, tallyOf } from './mirror.ts';

type Sections = Record<string, SectionState>;
type Explanations = NonNullable<LessonDoc['explanations']>;

export type RunKey = Pick<SyncTask, 'uid' | 'sourceId' | 'trigger'> & { runId: string };
export type Lease =
  | { kind: 'taken'; docId: string | undefined; state: SourceState }
  | { kind: 'paused'; batch?: BatchRecord }
  | { kind: 'noSource' | 'leased' | 'deferred' };
type FailCause = DocCase | 'error';
export type Outcome = { result: 'ok' | 'noChanges' | 'waiting' | 'limited' | 'deferred' } | { result: 'failed'; cause: 'pipeline' };
type Finish = {
  state: SourceState;
  leased: Sections;
  lessons: readonly { sectionId: string; stored: StoredLesson }[];
  title: string | undefined;
  docIds: readonly string[];
  outcome: Outcome;
  regenerationDropped?: number;
};
export type Store = {
  takeLease: (at: number, timeoutMs: number) => Promise<Lease>;
  otherSources: () => Promise<Sections[]>;
  storedLessons: (ids: readonly string[]) => Promise<ReadonlyMap<string, { lesson: Lesson; hash?: string }>>;
  save: (state: SourceState) => Promise<void>;
  finish: (input: Finish) => Promise<false | { result: Outcome['result']; taken: string[] }>;
  fail: (cause: FailCause, status?: number) => Promise<false | { failedRuns: number; pausedNow: boolean }>;
};

export const holds = (state: SectionState | undefined): boolean => state !== undefined && state.missing !== true && state.inOtherSource !== true;

type HashOf = (id: string) => string | undefined;

const freeOf = (id: string, own: SectionState | undefined, others: readonly Sections[]): SectionState | undefined => {
  if (holds(own) || others.some((sections) => holds(sections[id]))) return undefined;
  const copied = others.map((sections) => sections[id]).find((state) => state?.missing === true);
  if (copied !== undefined) {
    const { missing: _returned, ...state } = copied;
    return state;
  }
  return own?.missing === true ? own : undefined;
};

const withLessonHash = (state: SectionState, hash: string | undefined): SectionState => {
  const next = state.notImported === true ? undefined : (hash ?? state.hash);
  return next === undefined ? state : { ...state, hash: next };
};

const stateOf = (
  id: string,
  own: SectionState | undefined,
  inDoc: boolean,
  others: readonly Sections[],
  hashOf: HashOf,
): SectionState | undefined => {
  const heldElsewhere = others.some((sections) => holds(sections[id]));
  if (!inDoc) return own?.inOtherSource === true || (own?.missing === true && heldElsewhere) ? undefined : own;
  if (holds(own)) return own;
  if (heldElsewhere) return { inOtherSource: true };
  const free = freeOf(id, own, others);
  if (free !== undefined) return withLessonHash(free, hashOf(id));
  return own?.inOtherSource === true ? undefined : own;
};

export const freeIds = (own: Sections, others: readonly Sections[], docIds: readonly string[]): string[] =>
  docIds.filter((id) => freeOf(id, own[id], others) !== undefined);

export const freeHeld = (sections: Sections): Sections => {
  const next = { ...sections };
  markMissing(next, sections, []);
  return next;
};

export const docGone = (cause: FailCause, status: number | undefined): boolean =>
  cause === 'emptyBody' || cause === 'noSections' || (cause === 'readError' && (status === 401 || status === 403 || status === 404));

export const prepareState = (own: Sections, others: readonly Sections[], docIds: readonly string[], hashOf: HashOf): Sections => {
  const inDoc = new Set(docIds);
  const next: Sections = {};
  for (const id of new Set([...Object.keys(own), ...docIds])) {
    const state = stateOf(id, own[id], inDoc.has(id), others, hashOf);
    if (state !== undefined) next[id] = state;
  }
  return next;
};

export const keepMarks = (next: Sections, leased: Sections, current: Sections, written: readonly string[]): Sections =>
  Object.fromEntries(
    Object.entries(next).map(([id, state]) => {
      const marked = current[id]?.regenerate === true && leased[id]?.regenerate !== true && !written.includes(id) && holds(state);
      return [id, marked ? { ...state, regenerate: true as const } : state];
    }),
  );

const kept = (stored: Explanations['items'], entries: readonly { id: string }[]): Explanations['items'] => {
  const ids = new Set(entries.map(({ id }) => id));
  const entriesKept = Object.entries(stored ?? {}).filter(([id]) => ids.has(id));
  return entriesKept.length === 0 ? undefined : Object.fromEntries(entriesKept);
};

export const keepExplanations = (
  stored: Explanations | undefined,
  lesson: { items: readonly { id: string }[]; exercises: readonly { id: string }[] },
): Explanations | undefined => {
  const items = kept(stored?.items, lesson.items);
  const exercises = kept(stored?.exercises, lesson.exercises);
  if (items === undefined && exercises === undefined) return undefined;
  return { ...(items === undefined ? {} : { items }), ...(exercises === undefined ? {} : { exercises }) };
};

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const sectionsOf = (data: DocumentData | undefined): Sections => (isRecord(data?.sections) ? (data.sections as Sections) : {});

const sourceStateOf = (data: DocumentData): SourceState => ({
  sections: sectionsOf(data),
  ...(data.firstImport === true ? { firstImport: true } : {}),
  ...(isRecord(data.batch) ? { batch: data.batch as BatchRecord } : {}),
});

const stateFields = ({ sections, firstImport, batch }: SourceState): DocumentData => ({
  sections,
  firstImport: firstImport ?? FieldValue.delete(),
  batch: batch ?? FieldValue.delete(),
});

const leaseHeld = (data: DocumentData | undefined, runId: string): data is DocumentData => isRecord(data?.lease) && data.lease.runId === runId;

const othersOf = (snapshot: QuerySnapshot, sourceId: string): Sections[] =>
  snapshot.docs.filter(({ id }) => id !== sourceId).map((other) => sectionsOf(other.data()));

const contentOf = (data: DocumentData): Lesson => {
  const { promptVersion: _version, hash: _hash, explanations: _explanations, updatedAt: _updated, deletedAt: _deleted, ...lesson } = data;
  return lesson as Lesson;
};

const markTaken = (next: Sections, stored: Sections, others: readonly Sections[]): { sections: Sections; taken: Set<string> } => {
  const taken = new Set(Object.keys(next).filter((id) => holds(next[id]) && !holds(stored[id]) && others.some((other) => holds(other[id]))));
  const sections = Object.fromEntries(Object.entries(next).map(([id, state]) => [id, taken.has(id) ? { inOtherSource: true as const } : state]));
  return { sections, taken };
};

const withLesson = (sections: Sections, docIds: readonly string[]): number =>
  docIds.filter((id) => {
    const state = sections[id];
    return state?.hash !== undefined && state.missing !== true && state.inOtherSource !== true;
  }).length;

const lessonDocOf = ({ lesson, promptVersion, hash }: StoredLesson, stored: DocumentData | undefined): DocumentData => {
  const explanations = keepExplanations(isRecord(stored?.explanations) ? (stored.explanations as Explanations) : undefined, lesson);
  return {
    ...lesson,
    promptVersion,
    hash,
    updatedAt: FieldValue.serverTimestamp(),
    ...(explanations === undefined ? {} : { explanations }),
    ...(stored?.deletedAt === undefined ? {} : { deletedAt: stored.deletedAt }),
  };
};

const runCountOf = (data: DocumentData): { failedRuns: number; paused: boolean } => {
  const sync = isRecord(data.sync) ? data.sync : {};
  return { failedRuns: typeof sync.failedRuns === 'number' ? sync.failedRuns : 0, paused: sync.paused === true };
};

const statusOf = (title: string | undefined, outcome: Outcome | { result: 'failed'; cause: FailCause }): DocumentData => ({
  ...(title === undefined ? {} : { 'sync.title': title }),
  'sync.lastRunAt': FieldValue.serverTimestamp(),
  'sync.result': outcome.result,
  'sync.cause': outcome.result === 'failed' ? outcome.cause : FieldValue.delete(),
});

const storedOutcome = (outcome: Outcome, anyTaken: boolean): Outcome => (outcome.result === 'noChanges' && anyTaken ? { result: 'ok' } : outcome);

const isQueued = (data: DocumentData | undefined): boolean => isRecord(data?.sync) && data.sync.deferredAt !== undefined;

const probeDue = (data: DocumentData, at: number, holdMs: number): boolean => {
  const pausedAt = isRecord(data.sync) ? data.sync.pausedAt : undefined;
  const pastHold = !(pausedAt instanceof Timestamp) || at - pausedAt.toMillis() >= holdMs;
  return pastHold && Object.values(sectionsOf(data)).some(holds);
};

const exitOf = (
  data: DocumentData,
  trigger: RunKey['trigger'],
  at: number,
  timeoutMs: number,
  holdMs: number,
): 'leased' | 'paused' | 'deferred' | undefined => {
  const { lease } = data;
  if (isRecord(lease) && typeof lease.at === 'number' && at - lease.at < timeoutMs) return 'leased';
  if (trigger !== 'schedule') return undefined;
  if (runCountOf(data).paused && !probeDue(data, at, holdMs)) return 'paused';
  return isQueued(data) ? 'deferred' : undefined;
};

const probeFailure = (
  data: DocumentData,
  probe: boolean,
  cause: FailCause,
  status: number | undefined,
): { sections: Sections; fields: DocumentData } => {
  const stored = sectionsOf(data);
  if (!probe) return { sections: stored, fields: {} };
  if (!docGone(cause, status)) return { sections: stored, fields: { 'sync.pausedAt': FieldValue.serverTimestamp() } };
  const sections = freeHeld(stored);
  return { sections, fields: { sections } };
};

type QueueChange = { fields: DocumentData; waiting: -1 | 0 | 1 };

const queueChangeOf = (data: DocumentData, trigger: RunKey['trigger'], result: Outcome['result']): QueueChange => {
  const queued = isQueued(data);
  if (result === 'deferred') return queued ? { fields: {}, waiting: 0 } : { fields: { 'sync.deferredAt': FieldValue.serverTimestamp() }, waiting: 1 };
  if (trigger === 'deferred' && queued) return { fields: { 'sync.deferredAt': FieldValue.delete() }, waiting: -1 };
  return { fields: {}, waiting: 0 };
};

const takenOf = (data: DocumentData): Lease => ({
  kind: 'taken',
  docId: typeof data.docId === 'string' ? data.docId : undefined,
  state: sourceStateOf(data),
});

const exitLeaseOf = (exit: 'leased' | 'paused' | 'deferred', data: DocumentData): Lease =>
  exit === 'paused' && isRecord(data.batch) ? { kind: exit, batch: data.batch as BatchRecord } : { kind: exit };

const mirrorToRead = (tx: Transaction, mirror: DocumentReference, outcome: Outcome): Promise<DocumentSnapshot> | undefined =>
  tallyOf(outcome) === 'keep' ? undefined : tx.get(mirror);

const mirrorOnFinish = (tx: Transaction, snapshot: DocumentSnapshot | undefined, sourceId: string, sections: Sections): void => {
  if (snapshot === undefined) return;
  setEntry(tx, snapshot, sourceId, entryOf({ failedRuns: 0, paused: false, held: heldOf(sections), at: FieldValue.serverTimestamp() }));
};

const countFields = (tally: Tally): DocumentData =>
  tally === 'reset' ? { 'sync.failedRuns': 0, 'sync.paused': FieldValue.delete(), 'sync.pausedAt': FieldValue.delete() } : {};

const finishFields = ({ state, title, docIds, regenerationDropped = 0 }: Finish, sections: Sections, outcome: Outcome): DocumentData => ({
  ...stateFields({ ...state, sections }),
  ...statusOf(title, outcome),
  ...(regenerationDropped > 0 ? { 'sync.regenerationDropped': regenerationDropped } : {}),
  ...countFields(tallyOf(outcome)),
  'sync.sections': { inDoc: docIds.length, withLesson: withLesson(sections, docIds) },
  lease: FieldValue.delete(),
});

export const firestoreStore =
  (db: Firestore, failureLimit: number, holdMs: number) =>
  ({ uid, sourceId, runId, trigger }: RunKey): Store => {
    const source = db.doc(sourcePath(uid, sourceId));
    const mirror = db.doc(syncFailurePath(uid));
    const sources = db.collection(`${learnerPath(uid)}/sources`);
    const addWaiting = (tx: Transaction, waiting: QueueChange['waiting']): void => {
      if (waiting !== 0) tx.update(db.doc(platformUsagePath()), 'current.importPool.waiting', FieldValue.increment(waiting));
    };
    let leasedSections: Sections = {};
    return {
      takeLease: (at, timeoutMs) =>
        db.runTransaction(async (tx): Promise<Lease> => {
          const data = (await tx.get(source)).data();
          if (data === undefined) return { kind: 'noSource' };
          const exit = exitOf(data, trigger, at, timeoutMs, holdMs);
          if ((exit === 'paused' || exit === 'deferred') && data.lease !== undefined) tx.update(source, { lease: FieldValue.delete() });
          if (exit !== undefined) return exitLeaseOf(exit, data);
          tx.update(source, { lease: { runId, at } });
          leasedSections = sectionsOf(data);
          return takenOf(data);
        }),
      otherSources: async () => othersOf(await sources.get(), sourceId),
      storedLessons: async (ids) => {
        if (ids.length === 0) return new Map();
        const snapshots = await db.getAll(...ids.map((id) => db.doc(lessonPath(uid, id))));
        return new Map(
          snapshots.flatMap((snapshot) => {
            const data = snapshot.data();
            if (data === undefined) return [];
            return [[snapshot.id, { lesson: contentOf(data), ...(typeof data.hash === 'string' ? { hash: data.hash } : {}) }] as const];
          }),
        );
      },
      save: (state) =>
        db.runTransaction(async (tx) => {
          const data = (await tx.get(source)).data();
          if (!leaseHeld(data, runId)) throw new Error(`the source "${sourceId}" holds no lease of the run "${runId}"`);
          tx.update(source, stateFields({ ...state, sections: keepMarks(state.sections, leasedSections, sectionsOf(data), []) }));
        }),
      finish: (input) =>
        db.runTransaction(async (tx) => {
          const data = (await tx.get(source)).data();
          if (!leaseHeld(data, runId)) return false;
          const marked = markTaken(input.state.sections, input.leased, othersOf(await tx.get(sources), sourceId));
          const { taken } = marked;
          const sections = keepMarks(
            marked.sections,
            input.leased,
            sectionsOf(data),
            input.lessons.map(({ sectionId }) => sectionId),
          );
          const writes = input.lessons
            .filter(({ sectionId }) => !taken.has(sectionId))
            .map(({ sectionId, stored }) => ({ ref: db.doc(lessonPath(uid, sectionId)), stored }));
          const current = writes.length === 0 ? [] : await tx.getAll(...writes.map(({ ref }) => ref));
          const snapshot = await mirrorToRead(tx, mirror, input.outcome);
          for (const [index, { ref, stored }] of writes.entries()) tx.set(ref, lessonDocOf(stored, current[index]?.data()));
          const outcome = storedOutcome(input.outcome, taken.size > 0);
          const queue = queueChangeOf(data, trigger, outcome.result);
          tx.update(source, { ...finishFields(input, sections, outcome), ...queue.fields });
          addWaiting(tx, queue.waiting);
          mirrorOnFinish(tx, snapshot, sourceId, sections);
          return { result: outcome.result, taken: [...taken] };
        }),
      fail: (cause, status) =>
        db.runTransaction(async (tx) => {
          const data = (await tx.get(source)).data();
          const snapshot = await tx.get(mirror);
          if (!leaseHeld(data, runId)) return false;
          const run = runCountOf(data);
          const next = nextCount(run, 'count', failureLimit);
          const queue = queueChangeOf(data, trigger, 'failed');
          const probed = probeFailure(data, trigger === 'schedule' && run.paused, cause, status);
          const { sections } = probed;
          tx.update(source, {
            ...statusOf(undefined, { result: 'failed', cause }),
            'sync.failedRuns': next.failedRuns,
            ...(next.paused ? { 'sync.paused': true } : {}),
            ...(next.pausedNow ? { 'sync.pausedAt': FieldValue.serverTimestamp() } : {}),
            ...probed.fields,
            ...queue.fields,
            lease: FieldValue.delete(),
          });
          addWaiting(tx, queue.waiting);
          const entry = entryOf({ ...next, cause, held: heldOf(sections), at: FieldValue.serverTimestamp() });
          setEntry(tx, snapshot, sourceId, entry);
          return { failedRuns: next.failedRuns, pausedNow: next.pausedNow };
        }),
    };
  };
