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

type Raws = Record<keyof LearnerData, Raw>;

const present = (raw: Raws): LearnerData => ({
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
  let statsWrites = 0;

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

  async function caughtUp(stats: Raw, since: number, read: () => Promise<Raw>) {
    let latest = stats;
    let seen = since;
    while (seen !== statsWrites) {
      seen = statsWrites;
      latest = await read();
    }
    return latest;
  }

  async function readLessons(
    uid: string,
    timeZone: string,
    last: Raws,
    loadedMonth: string,
    emit: (state: LearnerState) => void,
  ): Promise<Raws | undefined> {
    try {
      const previous = marks.read(uid);
      const read = await refresh(`${learnerPath(uid)}/lessons`, last.lessons, previous.lessons);
      const movedOn = previous.statsMonth !== undefined && previous.statsMonth > loadedMonth;
      const readStats = () =>
        refreshStats(uid, last.stats, movedOn ? { ...previous, statsMonth: loadedMonth } : previous, dayKey(now(), timeZone).slice(0, 7));
      const since = statsWrites;
      const stats = await caughtUp(await readStats(), since, readStats);
      marks.write(uid, { ...marks.read(uid), ...(read.mark && { lessons: read.mark }) });
      const next = { ...last, lessons: read.merged, stats };
      emit({ status: 'fresh', data: present(next) });
      return next;
    } catch {
      return undefined;
    }
  }

  async function load(
    uid: string,
    timeZone: string,
    emit: (state: LearnerState) => void,
    again: boolean,
  ): Promise<{ status: LearnerState['status']; raw?: Raws; month?: string }> {
    if (!again) emit({ status: 'loading' });
    const base = learnerPath(uid);
    const fromCache = async (name: string) => toRaw((await getDocsFromCache(collection(db, `${base}/${name}`))).docs);
    const since = statsWrites;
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
      let current = '';
      const readStats = async () => {
        current = dayKey(now(), timeZone).slice(0, 7);
        return refreshStats(uid, stats, previous, current);
      };
      const [lessonRead, progressRead, wordRead, removedRead, firstStats] = await Promise.all([
        refresh(`${base}/lessons`, lessons, previous.lessons),
        refresh(`${base}/progress`, progress, previous.progress),
        refresh(`${base}/words`, words, previous.words),
        refresh(`${base}/removed`, removed, previous.removed),
        readStats(),
      ]);
      const statsRead = await caughtUp(firstStats, since, readStats);
      marks.write(uid, {
        ...(lessonRead.mark && { lessons: lessonRead.mark }),
        ...(progressRead.mark && { progress: progressRead.mark }),
        ...(wordRead.mark && { words: wordRead.mark }),
        ...(removedRead.mark && { removed: removedRead.mark }),
        statsMonth: current,
        statsCount: statsRead.size,
      });
      const raw: Raws = {
        lessons: lessonRead.merged,
        progress: progressRead.merged,
        words: wordRead.merged,
        removed: removedRead.merged,
        stats: statsRead,
      };
      emit({ status: 'fresh', data: present(raw) });
      return { status: 'fresh', raw, month: current };
    } catch {
      const latest = await caughtUp(stats, since, async () => withoutSummary(await fromCache('stats'))).catch(() => stats);
      emit({ status: 'offline', data: { ...cachedData, stats: parsed(latest, statsMonthSchema) } });
      return { status: 'offline' };
    }
  }

  let trigger: (() => void) | undefined;
  let reload: (() => void) | undefined;

  return {
    watch(uid, timeZone, listener) {
      let stopped = false;
      let running = false;
      let heard = false;
      let listening = false;
      let cancelRetry = () => {};
      let attempt = 0;
      let last: Raws | undefined;
      let loadedMonth = '';
      let wanted = false;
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
      const settle = (raw: Raws | undefined) => {
        const more = wanted;
        wanted = false;
        if (raw) last = raw;
        if (more && raw && !stopped) void lessonsAgain(raw);
      };
      const lessonsAgain = async (from: Raws) => {
        running = true;
        wanted = false;
        heard = false;
        const next = await readLessons(uid, timeZone, from, loadedMonth, (state) => {
          if (!heard) emit(state);
        });
        running = false;
        if (!heard || stopped) return settle(next);
        wanted = false;
        if (next) last = next;
        onOnline();
      };
      const run = async (again: boolean) => {
        running = true;
        heard = false;
        const { status, raw, month } = await load(uid, timeZone, emit, again);
        running = false;
        if (stopped) return;
        if (status !== 'offline') {
          loadedMonth = month ?? loadedMonth;
          unlisten();
          settle(raw);
          return;
        }
        wanted = false;
        listen();
        if (heard) void run(true);
        else retry();
      };
      const onTrigger = () => {
        if (stopped) return;
        if (running) wanted = true;
        else if (last) void lessonsAgain(last);
      };
      trigger = onTrigger;
      reload = onOnline;
      void run(false);
      return () => {
        stopped = true;
        if (trigger === onTrigger) trigger = undefined;
        if (reload === onOnline) reload = undefined;
        cancelRetry();
        unlisten();
      };
    },
    refreshLessons: () => trigger?.(),
    reread: () => reload?.(),
    async write(ops) {
      if (ops.some((op) => op.path.includes('/stats/'))) statsWrites += 1;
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
