import { dayKey } from '@repentitor/core/stats/flush';
import { lessonDocSchema } from '@repentitor/core/store/lesson';
import { learnerPath, statsMonthPath } from '@repentitor/core/store/paths';
import { progressSchema } from '@repentitor/core/store/progress';
import { removedSchema } from '@repentitor/core/store/removed';
import { statsMonthSchema } from '@repentitor/core/store/stats';
import { wordPageSchema } from '@repentitor/core/store/words';
import {
  arrayUnion,
  clearIndexedDbPersistence,
  collection,
  deleteField,
  doc,
  FieldPath,
  type Firestore,
  getDocFromServer,
  getDocsFromCache,
  getDocsFromServer,
  increment,
  type QueryDocumentSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  terminate,
  waitForPendingWrites,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { ZodType } from 'zod';
import { type Mark, type MarkStore, type Marks, monthsThrough, watermark } from './marks.ts';
import type { FieldSpec, LearnerData, LearnerPort, LearnerState, WriteOp } from './port.ts';

type Raw = Map<string, unknown>;

const SUMMARY = 'summary';

const toRaw = (docs: QueryDocumentSnapshot[]): Raw => new Map(docs.map((each) => [each.id, each.data()]));

const withoutSummary = (raw: Raw): Raw => {
  raw.delete(SUMMARY);
  return raw;
};

function parsed<T>(raw: Raw, schema: ZodType<T>, keep: (value: T) => boolean = () => true): Record<string, T> {
  const result: Record<string, T> = {};
  for (const [id, value] of raw) {
    const parse = schema.safeParse(value);
    if (parse.success && keep(parse.data)) result[id] = parse.data;
  }
  return result;
}

const present = (raw: Record<keyof LearnerData, Raw>): LearnerData => ({
  lessons: parsed(raw.lessons, lessonDocSchema, (lesson) => lesson.deletedAt === undefined),
  progress: parsed(raw.progress, progressSchema),
  words: parsed(raw.words, wordPageSchema),
  removed: parsed(raw.removed, removedSchema),
  stats: parsed(raw.stats, statsMonthSchema),
});

const sentinel = (spec: FieldSpec): unknown => {
  if (spec.kind === 'increment') return increment(spec.by);
  if (spec.kind === 'union') return arrayUnion(...spec.values);
  if (spec.kind === 'serverTime') return serverTimestamp();
  if (spec.kind === 'delete') return deleteField();
  return spec.value;
};

const nested = (fields: WriteOp['fields']): Record<string, unknown> => {
  const root: Record<string, unknown> = Object.create(null);
  for (const { path, value } of fields) {
    let node = root;
    for (const segment of path.slice(0, -1)) {
      node[segment] ??= Object.create(null);
      node = node[segment] as Record<string, unknown>;
    }
    node[path.at(-1) as string] = sentinel(value);
  }
  return root;
};

export type Net = { target: EventTarget; onLine: () => boolean; later: (ms: number, run: () => void) => () => void };

const RETRY_DELAYS = [5_000, 30_000, 120_000];

const browserNet = (): Net => ({
  target: window,
  onLine: () => navigator.onLine,
  later: (ms, run) => {
    const id = setTimeout(run, ms);
    return () => clearTimeout(id);
  },
});

export function firestoreLearnerPort(db: Firestore, marks: MarkStore, now: () => number, net: Net = browserNet()): LearnerPort {
  async function refresh(path: string, cached: Raw, mark: Mark | undefined) {
    const full = mark === undefined || cached.size < mark.count;
    const ref = collection(db, path);
    const snapshot = await getDocsFromServer(full ? ref : query(ref, where('updatedAt', '>', new Timestamp(mark.seconds, mark.nanoseconds))));
    const merged = full ? toRaw(snapshot.docs) : new Map([...cached, ...toRaw(snapshot.docs)]);
    const instant = watermark(
      snapshot.docs.map((each) => ({ updatedAt: each.get('updatedAt', { serverTimestamps: 'none' }), pending: each.metadata.hasPendingWrites })),
      full ? undefined : mark,
    );
    return { merged, mark: instant && { seconds: instant.seconds, nanoseconds: instant.nanoseconds, count: merged.size } };
  }

  async function refreshStats(uid: string, cached: Raw, { statsMonth, statsCount }: Marks, current: string) {
    if (statsMonth === undefined || statsCount === undefined || cached.size < statsCount)
      return withoutSummary(toRaw((await getDocsFromServer(collection(db, `${learnerPath(uid)}/stats`))).docs));
    const merged = new Map(cached);
    const snapshots = await Promise.all(monthsThrough(statsMonth, current).map((month) => getDocFromServer(doc(db, statsMonthPath(uid, month)))));
    for (const snapshot of snapshots) if (snapshot.exists()) merged.set(snapshot.id, snapshot.data());
    return merged;
  }

  async function load(uid: string, timeZone: string, emit: (state: LearnerState) => void, again: boolean): Promise<LearnerState['status']> {
    if (!again) emit({ status: 'loading' });
    const base = learnerPath(uid);
    const fromCache = async (name: string) => toRaw((await getDocsFromCache(collection(db, `${base}/${name}`))).docs);
    const [lessons, progress, words, removed, stats] = await Promise.all([
      fromCache('lessons'),
      fromCache('progress'),
      fromCache('words'),
      fromCache('removed'),
      fromCache('stats'),
    ]);
    const cachedData = present({ lessons, progress, words, removed, stats: withoutSummary(stats) });
    if (!again) emit({ status: 'cached', data: cachedData });
    const previous = marks.read(uid);
    try {
      const current = dayKey(now(), timeZone).slice(0, 7);
      const [lessonRead, progressRead, wordRead, removedRead, statsRead] = await Promise.all([
        refresh(`${base}/lessons`, lessons, previous.lessons),
        refresh(`${base}/progress`, progress, previous.progress),
        refresh(`${base}/words`, words, previous.words),
        refresh(`${base}/removed`, removed, previous.removed),
        refreshStats(uid, stats, previous, current),
      ]);
      marks.write(uid, {
        ...(lessonRead.mark && { lessons: lessonRead.mark }),
        ...(progressRead.mark && { progress: progressRead.mark }),
        ...(wordRead.mark && { words: wordRead.mark }),
        ...(removedRead.mark && { removed: removedRead.mark }),
        statsMonth: current,
        statsCount: statsRead.size,
      });
      const data = present({
        lessons: lessonRead.merged,
        progress: progressRead.merged,
        words: wordRead.merged,
        removed: removedRead.merged,
        stats: statsRead,
      });
      performance.mark('learner-fresh', {
        detail: {
          lessons: Object.keys(data.lessons).length,
          wordPages: Object.keys(data.words).length,
          trainingDays: Object.values(data.stats).reduce((sum, each) => sum + (each.activeDays?.length ?? 0), 0),
        },
      });
      emit({ status: 'fresh', data });
      return 'fresh';
    } catch {
      emit({ status: 'offline', data: cachedData });
      return 'offline';
    }
  }

  return {
    watch(uid, timeZone, listener) {
      let stopped = false;
      let running = false;
      let heard = false;
      let listening = false;
      let cancelRetry = () => {};
      let attempt = 0;
      const emit = (state: LearnerState) => {
        if (!stopped) listener(state);
      };
      const onOnline = () => {
        attempt = 0;
        if (running) {
          heard = true;
          return;
        }
        cancelRetry();
        cancelRetry = () => {};
        void run(true);
      };
      const unlisten = () => {
        if (!listening) return;
        listening = false;
        net.target.removeEventListener('online', onOnline);
      };
      const listen = () => {
        if (listening) return;
        listening = true;
        net.target.addEventListener('online', onOnline);
      };
      const retry = () => {
        const delay = RETRY_DELAYS[attempt];
        if (delay === undefined || !net.onLine()) return;
        attempt += 1;
        cancelRetry = net.later(delay, () => {
          cancelRetry = () => {};
          void run(true);
        });
      };
      const run = async (again: boolean) => {
        running = true;
        heard = false;
        const status = await load(uid, timeZone, emit, again);
        running = false;
        if (stopped) return;
        if (status !== 'offline') {
          unlisten();
          return;
        }
        listen();
        if (heard) void run(true);
        else retry();
      };
      void run(false);
      return () => {
        stopped = true;
        cancelRetry();
        unlisten();
      };
    },
    async write(ops) {
      const batch = writeBatch(db);
      for (const op of ops) {
        const ref = doc(db, op.path);
        if (op.mode === 'update') {
          const [field, value, ...rest] = op.fields.flatMap(({ path, value: spec }) => [new FieldPath(...path), sentinel(spec)]);
          batch.update(ref, field as FieldPath, value, ...rest);
        } else batch.set(ref, nested(op.fields), { merge: op.mode === 'merge' });
      }
      return batch.commit();
    },
    pendingWrites: () => waitForPendingWrites(db),
    async close() {
      await terminate(db);
      await clearIndexedDbPersistence(db);
    },
  };
}
