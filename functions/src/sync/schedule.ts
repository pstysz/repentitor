import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import { syncTaskSchema } from '@repentitor/core/platform/sync-task';
import { platformConfigPath, platformHealthPath } from '@repentitor/core/store/paths';
import { inactiveDaysOf, serviceStateOf } from '@repentitor/core/store/platform-config';
import { platformHealthSchema } from '@repentitor/core/store/platform-health';
import { parameterCell } from '@repentitor/pipeline/models';
import { type Auth, getAuth } from 'firebase-admin/auth';
import { type Firestore, getFirestore, type QueryDocumentSnapshot, type Timestamp } from 'firebase-admin/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import parameters from '../../../docs/parameters.md?raw';
import type { LogWrite } from '../model/log.ts';
import { RUNTIME_ACCOUNT } from '../service-accounts.ts';
import { type Enqueue, syncQueue } from './enqueue.ts';
import { logSyncScheduled } from './log.ts';

const scheduleOf = (markdown: string): string => {
  const found = /^every (\d+) hours$/.exec(parameterCell(markdown, 'Sync check schedule'));
  if (found?.[1] === undefined) throw new Error('docs/parameters.md "Sync check schedule" row does not parse');
  return `0 */${Number(found[1])} * * *`;
};

const SCHEDULE = scheduleOf(parameters);

type Counts = { enqueued: number; failed: number; inactive: number };

const DAY = 86_400_000;
const LOOKUP_BATCH = 100;

const inactiveUids = async (auth: Pick<Auth, 'getUsers'>, uids: string[], days: number, now: number): Promise<Set<string>> => {
  const batches = Array.from({ length: Math.ceil(uids.length / LOOKUP_BATCH) }, (_, index) =>
    uids.slice(index * LOOKUP_BATCH, (index + 1) * LOOKUP_BATCH),
  );
  const results = await Promise.allSettled(batches.map((batch) => auth.getUsers(batch.map((uid) => ({ uid })))));
  const inactive = new Set<string>();
  for (const result of results) {
    if (result.status !== 'fulfilled') continue;
    for (const { uid, metadata } of result.value.users) {
      const refreshed = metadata.lastRefreshTime;
      if (typeof refreshed === 'string' && now - Date.parse(refreshed) > days * DAY) inactive.add(uid);
    }
  }
  return inactive;
};

const succeeded = (promise: Promise<unknown>): Promise<boolean> =>
  promise.then(
    () => true,
    () => false,
  );

const oldestDeferred = async (db: Firestore): Promise<QueryDocumentSnapshot | undefined> =>
  (await db.collectionGroup('sources').orderBy('sync.deferredAt').limit(1).get()).docs[0];

const enqueueOldest = async (enqueue: Enqueue, oldest: QueryDocumentSnapshot): Promise<void> =>
  enqueue(syncTaskSchema.parse({ uid: oldest.ref.parent.parent?.id, sourceId: oldest.id, trigger: 'deferred' }));

const publishOldest = async (db: Firestore, oldest: QueryDocumentSnapshot | undefined): Promise<void> => {
  const imports = oldest === undefined ? {} : { oldestDeferredAt: (oldest.get('sync.deferredAt') as Timestamp).toMillis() };
  await db.doc(platformHealthPath()).set(platformHealthSchema.parse({ imports }), { mergeFields: ['imports'] });
};

const queueDeferred = async (db: Firestore, enqueue: Enqueue, normal: boolean, counts: Counts): Promise<void> => {
  const [query] = await Promise.allSettled([oldestDeferred(db)]);
  if (query.status === 'rejected') {
    counts.failed += 1;
    return;
  }
  const oldest = query.value;
  if (normal && oldest !== undefined) counts[(await succeeded(enqueueOldest(enqueue, oldest))) ? 'enqueued' : 'failed'] += 1;
  if (!(await succeeded(publishOldest(db, oldest)))) counts.failed += 1;
};

export const createSyncSchedule =
  ({
    db,
    auth,
    now,
    enqueue,
    write,
  }: {
    db: Firestore;
    auth: Pick<Auth, 'getUsers'>;
    now: () => number;
    enqueue: Enqueue;
    write?: LogWrite;
  }): (() => Promise<Counts>) =>
  async () => {
    const counts: Counts = { enqueued: 0, failed: 0, inactive: 0 };
    const config = (await db.doc(platformConfigPath()).get()).data();
    const state = serviceStateOf(config);
    const normal = state === 'normal';

    if (state === 'hardStop') {
      logSyncScheduled(counts, write);
      return counts;
    }
    if (normal) {
      const links = await db.collection('docLinks').get();
      const parsed = links.docs.map((link) =>
        syncTaskSchema.safeParse({ uid: link.get('uid'), sourceId: link.get('sourceId'), trigger: 'schedule' }),
      );
      const tasks = parsed.flatMap((result) => (result.success ? [result.data] : []));
      counts.failed = parsed.length - tasks.length;
      const days = inactiveDaysOf(config);
      const inactive = days === undefined ? new Set<string>() : await inactiveUids(auth, [...new Set(tasks.map(({ uid }) => uid))], days, now());
      counts.inactive = inactive.size;
      const outcomes = await Promise.allSettled(tasks.filter(({ uid }) => !inactive.has(uid)).map(async (task) => enqueue(task)));
      for (const outcome of outcomes) counts[outcome.status === 'fulfilled' ? 'enqueued' : 'failed'] += 1;
    }
    await queueDeferred(db, enqueue, normal, counts);
    logSyncScheduled(counts, write);
    return counts;
  };

let handler: ReturnType<typeof createSyncSchedule> | undefined;

export const syncSchedule = onSchedule(
  {
    schedule: SCHEDULE,
    timeZone: 'UTC',
    region: FUNCTIONS_REGION,
    timeoutSeconds: 60,
    maxInstances: 1,
    serviceAccount: RUNTIME_ACCOUNT,
    retryCount: 0,
  },
  async () => {
    handler ??= createSyncSchedule({ db: getFirestore(), auth: getAuth(), now: Date.now, enqueue: syncQueue() });
    await handler();
  },
);
