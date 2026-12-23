import { isDeepStrictEqual } from 'node:util';
import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import { DOC_LINK_KEY } from '@repentitor/core/store/ids';
import { sourcePath } from '@repentitor/core/store/paths';
import { serviceStateOf } from '@repentitor/core/store/platform-config';
import { FieldValue, type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import type { LogWrite } from '../model/log.ts';
import { readConfig } from '../platform/config.ts';
import { RUNTIME_ACCOUNT } from '../service-accounts.ts';
import { type Enqueue, syncQueue } from './enqueue.ts';
import { logRefreshMarkNotRemoved } from './log.ts';
import { TIMEOUT_SECONDS } from './source.ts';

type Caller = { uid: string };

const sourceIdOf = (data: unknown): string | undefined => {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return undefined;
  if (Object.keys(data).join(',') !== 'sourceId') return undefined;
  const { sourceId } = data as Record<string, unknown>;
  return typeof sourceId === 'string' && sourceId !== '' ? sourceId : undefined;
};

const unavailable = (): HttpsError => new HttpsError('unavailable', 'SERVICE_UNAVAILABLE');

export const createRefreshSync =
  ({
    db,
    enqueue,
    now,
    timeoutMs,
    write,
  }: {
    db: Firestore;
    enqueue: Enqueue;
    now: () => number;
    timeoutMs: number;
    write?: LogWrite;
  }): ((caller: Caller | undefined, data: unknown) => Promise<void>) =>
  async (caller, data) => {
    if (caller === undefined) throw new HttpsError('unauthenticated', 'UNAUTHENTICATED');
    const sourceId = sourceIdOf(data);
    if (sourceId === undefined) throw new HttpsError('invalid-argument', 'INVALID_PAYLOAD');
    if (serviceStateOf(await readConfig(db)) !== 'normal') throw unavailable();
    if (!DOC_LINK_KEY.test(sourceId)) throw new HttpsError('failed-precondition', 'NO_SOURCE');
    const ref = db.doc(sourcePath(caller.uid, sourceId));
    const lastRunAtBefore = await db.runTransaction(async (tx) => {
      const source = await tx.get(ref);
      if (typeof source.get('docId') !== 'string') throw new HttpsError('failed-precondition', 'NO_SOURCE');
      const at = now();
      const leasedAt: unknown = source.get('lease.at');
      const requestedAt: unknown = source.get('sync.requestedAt');
      const lastRunAt: unknown = source.get('sync.lastRunAt');
      const leased = typeof leasedAt === 'number' && at - leasedAt < timeoutMs;
      const requested =
        requestedAt instanceof Timestamp &&
        (!(lastRunAt instanceof Timestamp) || requestedAt.toMillis() > lastRunAt.toMillis()) &&
        at - requestedAt.toMillis() < timeoutMs;
      if (leased || requested) throw new HttpsError('already-exists', 'SYNC_IN_PROGRESS');
      tx.update(ref, { 'sync.requestedAt': FieldValue.serverTimestamp() });
      return lastRunAt;
    });
    try {
      await enqueue({ uid: caller.uid, sourceId, trigger: 'refresh' });
    } catch (error) {
      await db
        .runTransaction(async (tx) => {
          const source = await tx.get(ref);
          if (source.exists && isDeepStrictEqual(source.get('sync.lastRunAt'), lastRunAtBefore)) {
            tx.update(ref, { 'sync.requestedAt': FieldValue.delete() });
          }
        })
        .catch((removalError: unknown) => logRefreshMarkNotRemoved({ uid: caller.uid, sourceId, error: removalError }, write));
      throw error;
    }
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
