import { learnerPath, lessonPath, progressPath, sourcePath, usagePath } from '@repentitor/core/store/paths';
import { learnerUsageSchema, usageFigures } from '@repentitor/core/store/usage';
import type { SectionState } from '@repentitor/pipeline/run';
import { FieldPath, type Firestore, type QuerySnapshot } from 'firebase-admin/firestore';
import { seedStates } from './seed.ts';

type Ids = { items: string[]; exercises: string[] };
export type Copy = { monthCost: number; lessons: Record<string, Ids>; progress: Record<string, Ids> };
export type Plan = {
  refusal: string | null;
  targets: string[];
  marked: string[];
  withoutLesson: string[];
};
type Source = { readonly id: string; readonly data: Readonly<Record<string, unknown>> };
type Counts = { kept: number; gone: number; added: number };
type Orphans = { before: number; after: number };
type Compared = { items: Counts; exercises: Counts; orphans: Orphans };
type Comparison = { lessons: Record<string, Compared & { state: string }>; totals: Compared; monthCost: { before: number; after: number } };

export const adminUid = (users: readonly { uid: string; customClaims?: Record<string, unknown> }[]): string | undefined => {
  const [admin, ...others] = users.filter(({ customClaims }) => customClaims?.admin === true);
  return others.length === 0 ? admin?.uid : undefined;
};

const linkedOf = (sources: readonly Source[]): Source[] => sources.filter(({ data }) => typeof data.docId === 'string');

const sectionsOf = ({ data }: Source): Record<string, SectionState> => (data.sections ?? {}) as Record<string, SectionState>;

const refusalOf = (linked: number, holders: readonly Source[]): string | null => {
  const [holder, ...others] = holders;
  if (linked === 0) return 'no linked source';
  if (others.length > 0) return 'targets in more than one linked source';
  if (holder?.data.lease !== undefined) return 'the linked source holds a lease';
  if (holder?.data.batch !== undefined) return 'the linked source holds an open batch';
  return null;
};

export const planOf = (sources: readonly Source[], lessons: ReadonlyMap<string, { deleted: boolean }>): Plan & { sourceId?: string } => {
  const linked = linkedOf(sources);
  const skipped = linked.flatMap((source) =>
    Object.entries(sectionsOf(source))
      .filter(([, state]) => state.notImported === true)
      .map(([id, state]) => ({ source, id, state, lesson: lessons.get(id) })),
  );
  const found = skipped.filter(({ lesson }) => lesson !== undefined);
  const holders = [...new Set(found.map(({ source }) => source))];
  const marked = found.filter(({ state, lesson }) => lesson?.deleted === true || Object.keys(state).some((field) => field !== 'notImported'));
  const [holder] = holders;
  return {
    refusal: refusalOf(linked.length, holders),
    targets: found.map(({ id }) => id).toSorted(),
    marked: marked.map(({ id }) => id).toSorted(),
    withoutLesson: skipped
      .filter(({ lesson }) => lesson === undefined)
      .map(({ id }) => id)
      .toSorted(),
    ...(holder === undefined ? {} : { sourceId: holder.id }),
  };
};

const sourcesQuery = (db: Firestore, uid: string) => db.collection(`${learnerPath(uid)}/sources`);
const lessonsQuery = (db: Firestore, uid: string) => db.collection(`${learnerPath(uid)}/lessons`).select('deletedAt');

const sourcesIn = (snapshot: QuerySnapshot): Source[] => snapshot.docs.map((source) => ({ id: source.id, data: source.data() }));

const planFrom = (sources: QuerySnapshot, lessons: QuerySnapshot): Plan & { sourceId?: string } =>
  planOf(sourcesIn(sources), new Map(lessons.docs.map((lesson) => [lesson.id, { deleted: lesson.get('deletedAt') !== undefined }])));

export const planResync = async (db: Firestore, uid: string): Promise<Plan> => {
  const { sourceId: _private, ...plan } = planFrom(await sourcesQuery(db, uid).get(), await lessonsQuery(db, uid).get());
  return plan;
};

export const writeResync = async (db: Firestore, uid: string, expected: readonly string[]): Promise<Plan & { written: boolean }> =>
  db.runTransaction(async (tx) => {
    const { sourceId, ...plan } = planFrom(await tx.get(sourcesQuery(db, uid)), await tx.get(lessonsQuery(db, uid)));
    const [first, ...rest] = plan.targets;
    if (plan.refusal !== null || sourceId === undefined || first === undefined) return { ...plan, written: false };
    if (JSON.stringify(expected.toSorted()) !== JSON.stringify(plan.targets)) {
      return { ...plan, refusal: 'the targets differ from the expected ones', written: false };
    }
    const states = seedStates(plan.targets);
    tx.update(
      db.doc(sourcePath(uid, sourceId)),
      new FieldPath('sections', first),
      states[first],
      ...rest.flatMap((id) => [new FieldPath('sections', id), states[id]]),
    );
    return { ...plan, written: true };
  });

export const statesOf = async (db: Firestore, uid: string): Promise<Record<string, SectionState>> =>
  Object.fromEntries(
    linkedOf(sourcesIn(await sourcesQuery(db, uid).get()))
      .flatMap((source) => Object.entries(sectionsOf(source)))
      .filter(([, state]) => state.inOtherSource !== true),
  );

export const copyOf = async (db: Firestore, uid: string, ids: readonly string[], now: number): Promise<Copy> => {
  const [usage, lessons, progress] = await Promise.all([
    db.doc(usagePath(uid)).get(),
    Promise.all(ids.map((id) => db.doc(lessonPath(uid, id)).get())),
    Promise.all(ids.map((id) => db.doc(progressPath(uid, id)).get())),
  ]);
  const stored = usage.data();
  const entryIds = (entries: { id: string }[] = []): string[] => entries.map(({ id }) => id);
  return {
    monthCost: usageFigures(stored === undefined ? undefined : learnerUsageSchema.parse(stored), now).monthCost,
    lessons: Object.fromEntries(
      lessons.map((lesson) => [lesson.id, { items: entryIds(lesson.get('items')), exercises: entryIds(lesson.get('exercises')) }]),
    ),
    progress: Object.fromEntries(
      progress.map((entry) => [entry.id, { items: Object.keys(entry.get('items') ?? {}), exercises: Object.keys(entry.get('exercises') ?? {}) }]),
    ),
  };
};

const countsOf = (before: readonly string[], after: readonly string[]): Counts => {
  const present = new Set(after);
  const kept = before.filter((id) => present.has(id)).length;
  return { kept, gone: before.length - kept, added: after.length - kept };
};

const orphansOf = (lesson: Ids | undefined, progress: Ids | undefined): number =>
  countsOf(progress?.items ?? [], lesson?.items ?? []).gone + countsOf(progress?.exercises ?? [], lesson?.exercises ?? []).gone;

const stateOf = (state: SectionState | undefined): string => {
  if (state?.notImported) return 'notImported';
  if (state === undefined || state.missing) return 'missing';
  if (state.failures) return ['failed', state.failures.count, state.failures.class].filter((part) => part !== undefined).join(' ');
  if (state.hash !== 'legacy') return 'written';
  return state.short ? 'short' : 'waiting';
};

const sumOf = (counts: readonly Counts[]): Counts =>
  counts.reduce((sum, { kept, gone, added }) => ({ kept: sum.kept + kept, gone: sum.gone + gone, added: sum.added + added }), {
    kept: 0,
    gone: 0,
    added: 0,
  });

export const compare = (before: Copy, after: Copy, states: Record<string, SectionState>): Comparison => {
  const lessons = Object.keys(before.lessons)
    .toSorted()
    .map((id) => {
      const [old, current] = [before.lessons[id], after.lessons[id]];
      return [
        id,
        {
          state: stateOf(states[id]),
          items: countsOf(old?.items ?? [], current?.items ?? []),
          exercises: countsOf(old?.exercises ?? [], current?.exercises ?? []),
          orphans: { before: orphansOf(old, before.progress[id]), after: orphansOf(current, after.progress[id]) },
        },
      ] as const;
    });
  const compared = lessons.map(([, lesson]) => lesson);
  return {
    lessons: Object.fromEntries(lessons),
    totals: {
      items: sumOf(compared.map(({ items }) => items)),
      exercises: sumOf(compared.map(({ exercises }) => exercises)),
      orphans: {
        before: compared.reduce((sum, { orphans }) => sum + orphans.before, 0),
        after: compared.reduce((sum, { orphans }) => sum + orphans.after, 0),
      },
    },
    monthCost: { before: before.monthCost, after: after.monthCost },
  };
};
