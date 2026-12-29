import { isDeepStrictEqual } from 'node:util';
import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import type { SyncTask } from '@repentitor/core/platform/sync-task';
import { DOC_LINK_KEY } from '@repentitor/core/store/ids';
import { sourcePath } from '@repentitor/core/store/paths';
import { serviceStateOf } from '@repentitor/core/store/platform-config';
import { FieldValue, type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import parameters from '../../../docs/parameters.md?raw';
import type { LogWrite } from '../model/log.ts';
import { readConfig } from '../platform/config.ts';
import { createLimiter, rateLimitOf } from '../platform/rate-limit.ts';
import { RUNTIME_ACCOUNT } from '../service-accounts.ts';
import { type Enqueue, syncQueue } from './enqueue.ts';
import { logRefreshMarkNotRemoved } from './log.ts';
import { TIMEOUT_SECONDS } from './source.ts';

export const REFRESH_RATE_LIMIT = rateLimitOf(parameters, 'Refresh rate limit');

type Caller = { uid: string };

const sourceIdOf = (data: unknown): string | undefined => {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return undefined;
  if (Object.keys(data).join(',') !== 'sourceId') return undefined;
  const { sourceId } = data as Record<string, unknown>;
  return typeof sourceId === 'string' && sourceId !== '' ? sourceId : undefined;
};

const unavailable = (): HttpsError => new HttpsError('unavailable', 'SERVICE_UNAVAILABLE');

type RunDeps = { db: Firestore; enqueue: Enqueue; now: () => number; timeoutMs: number; write?: LogWrite };

export const requestRun = async (
  { db, enqueue, now, timeoutMs, write }: RunDeps,
  task: SyncTask,
): Promise<'requested' | 'inProgress' | 'noSource'> => {
  const ref = db.doc(sourcePath(task.uid, task.sourceId));
  const outcome = await db.runTransaction(async (tx) => {
    const source = await tx.get(ref);
    if (typeof source.get('docId') !== 'string') return 'noSource';
    const at = now();
    const leasedAt: unknown = source.get('lease.at');
    const requestedAt: unknown = source.get('sync.requestedAt');
    const lastRunAt: unknown = source.get('sync.lastRunAt');
    const leased = typeof leasedAt === 'number' && at - leasedAt < timeoutMs;
    const requested =
      requestedAt instanceof Timestamp &&
      (!(lastRunAt instanceof Timestamp) || requestedAt.toMillis() > lastRunAt.toMillis()) &&
      at - requestedAt.toMillis() < timeoutMs;
    if (leased || requested) return 'inProgress';
    tx.update(ref, { 'sync.requestedAt': FieldValue.serverTimestamp() });
    return { lastRunAt };
  });
  if (typeof outcome === 'string') return outcome;
  try {
    await enqueue(task);
  } catch (error) {
    await db
      .runTransaction(async (tx) => {
        const source = await tx.get(ref);
        if (source.exists && isDeepStrictEqual(source.get('sync.lastRunAt'), outcome.lastRunAt)) {
          tx.update(ref, { 'sync.requestedAt': FieldValue.delete() });
        }
      })
      .catch((removalError: unknown) => logRefreshMarkNotRemoved({ uid: task.uid, sourceId: task.sourceId, error: removalError }, write));
    throw error;
  }
  return 'requested';
};

export const createRefreshSync = (deps: RunDeps): ((caller: Caller | undefined, data: unknown) => Promise<void>) => {
  const admits = createLimiter(REFRESH_RATE_LIMIT, deps.now);

  return async (caller, data) => {
    if (caller === undefined) throw new HttpsError('unauthenticated', 'UNAUTHENTICATED');
    if (!admits(caller.uid)) throw new HttpsError('resource-exhausted', 'REFRESH_RATE');
    const sourceId = sourceIdOf(data);
    if (sourceId === undefined) throw new HttpsError('invalid-argument', 'INVALID_PAYLOAD');
    if (serviceStateOf(await readConfig(deps.db)) !== 'normal') throw unavailable();
    if (!DOC_LINK_KEY.test(sourceId)) throw new HttpsError('failed-precondition', 'NO_SOURCE');
    const outcome = await requestRun(deps, { uid: caller.uid, sourceId, trigger: 'refresh' });
    if (outcome === 'noSource') throw new HttpsError('failed-precondition', 'NO_SOURCE');
    if (outcome === 'inProgress') throw new HttpsError('already-exists', 'SYNC_IN_PROGRESS');
  };
};

let handler: ReturnType<typeof createRefreshSync> | undefined;

export const refreshSync = onCall(
  {
    region: FUNCTIONS_REGION,
    timeoutSeconds: 10,
    maxInstances: 2,
    serviceAccount: RUNTIME_ACCOUNT,
    enforceAppCheck: true,
  },
  async (request) => {
    handler ??= createRefreshSync({ db: getFirestore(), enqueue: syncQueue(), now: Date.now, timeoutMs: TIMEOUT_SECONDS * 1000 });
    await handler(request.auth, request.data);
  },
);
