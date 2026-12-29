import { TASK_QUEUE_REGION } from '@repentitor/core/platform/client-error';
import { ACCOUNT_LOCATIONS, type AccountLocation } from '@repentitor/core/store/account-locations';
import { auditEntrySchema, MAX_ID_LENGTH } from '@repentitor/core/store/audit-log';
import { platformConfigPath, platformUsagePath } from '@repentitor/core/store/paths';
import { modelSettingsOf } from '@repentitor/core/store/platform-config';
import { reservationIds } from '@repentitor/pipeline/batch';
import type { BatchRecord } from '@repentitor/pipeline/run';
import { type Auth, getAuth, type UserRecord } from 'firebase-admin/auth';
import { type BulkWriter, type DocumentReference, FieldValue, type Firestore, getFirestore } from 'firebase-admin/firestore';
import { getFunctions } from 'firebase-admin/functions';
import { type LogEntry, write } from 'firebase-functions/logger';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onTaskDispatched } from 'firebase-functions/v2/tasks';
import parameters from '../../../docs/parameters.md?raw';
import { ADMIN_CALLABLE_OPTIONS, type AdminRequest } from '../admin/action.ts';
import { firestoreGuard } from '../model/guard.ts';
import { RUNTIME_ACCOUNT } from '../service-accounts.ts';
import { numberOf } from '../sync/source.ts';
import { isRecord } from '../sync/write.ts';
import { createLimiter, rateLimitOf } from './rate-limit.ts';

const FIRST_KEYS: readonly string[] = ['learners', 'docLinks', 'sources'];
const KIND_ORDER = { query: 0, collection: 1, path: 2 } as const;

const locationOf = (key: string): AccountLocation => {
  const found = ACCOUNT_LOCATIONS.find((location) => location.key === key);
  if (found === undefined) throw new Error(`no account location "${key}"`);
  return found;
};

const refsOf = async (db: Firestore, uid: string, location: AccountLocation): Promise<DocumentReference[]> => {
  if (location.find === 'path') {
    const ref = db.doc(location.path(uid));
    return (await ref.get()).exists ? [ref] : [];
  }
  const query =
    location.find === 'collection' ? db.collection(location.path(uid)) : db.collection(location.collection).where(location.field, '==', uid);
  return (await query.select().get()).docs.map((snapshot) => snapshot.ref);
};

const bulk = async (db: Firestore, refs: readonly DocumentReference[], op: (writer: BulkWriter, ref: DocumentReference) => Promise<unknown>) => {
  const writer = db.bulkWriter();
  const done = refs.map((ref) => op(writer, ref));
  await Promise.all([...done, writer.close()]);
  return refs.length;
};

const removeAll = (db: Firestore, refs: readonly DocumentReference[]): Promise<number> => bulk(db, refs, (writer, ref) => writer.delete(ref));

const settleBatch = async (db: Firestore, uid: string, ref: DocumentReference): Promise<BatchRecord | undefined> => {
  const stored = (await ref.get()).get('batch') as unknown;
  if (!isRecord(stored)) return undefined;
  const batch = stored as BatchRecord;
  const { limits } = modelSettingsOf((await db.doc(platformConfigPath()).get()).data());
  await firestoreGuard({ db, limits }).settleReserved({ learner: uid, ids: reservationIds(batch) });
  return batch;
};

const deleteSource = (db: Firestore, ref: DocumentReference, batch: BatchRecord | undefined): Promise<boolean> =>
  db.runTransaction(async (tx) => {
    const source = await tx.get(ref);
    if (!source.exists) return true;
    if (source.get('batch.runId') !== batch?.runId) return false;
    tx.delete(ref);
    if (source.get('sync.deferredAt') !== undefined) {
      tx.update(db.doc(platformUsagePath()), 'current.importPool.waiting', FieldValue.increment(-1));
    }
    return true;
  });

const releaseSource = async (db: Firestore, uid: string, ref: DocumentReference): Promise<void> => {
  let deleted = false;
  while (!deleted) deleted = await deleteSource(db, ref, await settleBatch(db, uid, ref));
};

const releaseSources = async (db: Firestore, uid: string, refs: readonly DocumentReference[]): Promise<number> => {
  for (const ref of refs) await releaseSource(db, uid, ref);
  return refs.length;
};

export const cleanupAccount = async (db: Firestore, uid: string): Promise<Record<string, number>> => {
  const counts: Record<string, number> = {};
  counts.learners = await removeAll(db, await refsOf(db, uid, locationOf('learners')));
  counts.docLinks = await removeAll(db, await refsOf(db, uid, locationOf('docLinks')));
  counts.sources = await releaseSources(db, uid, await refsOf(db, uid, locationOf('sources')));
  const rest = ACCOUNT_LOCATIONS.filter(({ key }) => !FIRST_KEYS.includes(key)).sort((a, b) => KIND_ORDER[a.find] - KIND_ORDER[b.find]);
  for (const location of rest) {
    const refs = await refsOf(db, uid, location);
    counts[location.key] =
      location.find === 'query' && location.collection === 'auditLog'
        ? await bulk(db, refs, (writer, ref) => writer.update(ref, { [location.field]: FieldValue.delete() }))
        : await removeAll(db, refs);
  }
  return counts;
};

const uidOf = (data: unknown): string | undefined => (isRecord(data) && typeof data.uid === 'string' && data.uid !== '' ? data.uid : undefined);

type DeletionPassDeps = {
  db: Firestore;
  auth: Pick<Auth, 'getUser' | 'deleteUser'>;
  cleanup: (uid: string) => Promise<Record<string, number>>;
  log: (entry: LogEntry) => void;
};

export const createDeletionPass =
  ({ db, auth, cleanup, log }: DeletionPassDeps) =>
  async (data: unknown): Promise<void> => {
    const uid = uidOf(data);
    if (uid === undefined) {
      log({ severity: 'ERROR', message: 'accountDeletionTaskInvalid' });
      return;
    }
    try {
      const user = await unlessMissing(auth.getUser(uid));
      if (user === undefined) {
        await cleanup(uid);
        return;
      }
      const marker = user.disabled ? deletionMarkerOf(user) : undefined;
      if (marker === undefined) {
        log({ severity: 'ERROR', message: 'accountDeletionRefused', uid, pass: 'second' });
        return;
      }
      const counts = await cleanup(uid);
      const deleted = await unlessMissing(auth.deleteUser(uid).then(() => true));
      if (deleted === true) await writeAudit(db, { ...marker, counts });
    } catch (error) {
      log({ severity: 'ERROR', message: 'accountDeletionFailed', uid, pass: 'second' });
      throw error;
    }
  };

const RECENT_SIGN_IN_SECONDS = numberOf('Recent sign-in for self-service deletion', /^within the last (\d+) minutes$/) * 60;
export const SECOND_PASS_DELAY_SECONDS = numberOf('Firebase ID token validity', /^up to (\d+) hours?$/) * 3600;
export const DELETION_RATE_LIMIT = rateLimitOf(parameters, 'Account deletion rate limit');

export type DeletionEnqueue = (task: { uid: string }, options: { scheduleDelaySeconds: number }) => Promise<void>;

export const enqueueDeletionPass: DeletionEnqueue = (task, options) =>
  getFunctions().taskQueue<{ uid: string }>(`locations/${TASK_QUEUE_REGION}/functions/deletionPass`).enqueue(task, options);

type DeleteAccountDeps = {
  db: Firestore;
  auth: Pick<Auth, 'updateUser' | 'revokeRefreshTokens' | 'setCustomUserClaims' | 'deleteUser'>;
  enqueue: DeletionEnqueue;
  now: () => number;
  log: (entry: LogEntry) => void;
};

const targetOf = (data: unknown): { uid?: string } | undefined => {
  if (!isRecord(data) || Object.keys(data).some((name) => name !== 'uid')) return undefined;
  if (data.uid === undefined) return {};
  return typeof data.uid === 'string' && data.uid !== '' && data.uid.length <= MAX_ID_LENGTH ? { uid: data.uid } : undefined;
};

const isRecent = (authTime: unknown, nowMs: number): boolean => typeof authTime === 'number' && nowMs / 1000 - authTime <= RECENT_SIGN_IN_SECONDS;

export const unlessMissing = <T>(call: Promise<T>): Promise<T | undefined> =>
  call.catch((error: unknown) => {
    if ((error as { code?: unknown }).code !== 'auth/user-not-found') throw error;
    return undefined;
  });

const DELETION_CLAIM = 'deletion';

type DeletionMarker = { actor: 'self' } | { actor: 'admin'; actorUid: string };

export const deletionMarkerOf = (user: Pick<UserRecord, 'customClaims'>): DeletionMarker | undefined => {
  const marker = user.customClaims?.[DELETION_CLAIM] as unknown;
  if (!isRecord(marker)) return undefined;
  const { actor, actorUid, ...rest } = marker;
  if (Object.keys(rest).length > 0) return undefined;
  if (actor === 'self' && actorUid === undefined) return { actor };
  if (actor === 'admin' && typeof actorUid === 'string' && actorUid !== '' && actorUid.length <= MAX_ID_LENGTH) return { actor, actorUid };
  return undefined;
};

const startDeletion = async (auth: DeleteAccountDeps['auth'], uid: string, marker: DeletionMarker): Promise<void> => {
  const user = await unlessMissing(auth.updateUser(uid, { disabled: true }));
  await unlessMissing(auth.revokeRefreshTokens(uid));
  if (user !== undefined) await unlessMissing(auth.setCustomUserClaims(uid, { ...user.customClaims, [DELETION_CLAIM]: marker }));
};

export const writeAudit = (
  db: Firestore,
  entry: { actor: 'self' | 'admin' | 'trigger'; actorUid?: string; counts: Record<string, number> },
): Promise<unknown> =>
  db
    .collection('auditLog')
    .doc()
    .create(
      auditEntrySchema.parse({
        at: FieldValue.serverTimestamp(),
        action: 'deleteAccount',
        actor: entry.actor,
        ...(entry.actorUid === undefined ? {} : { actorUid: entry.actorUid }),
        details: entry.counts,
        result: 'ok',
      }),
    );

export const createDeleteAccount = ({ db, auth, enqueue, now, log }: DeleteAccountDeps): ((request: AdminRequest) => Promise<void>) => {
  const admits = createLimiter(DELETION_RATE_LIMIT, now);
  const limit = (isSelf: boolean, uid: string): void => {
    if (isSelf && !admits(uid)) throw new HttpsError('resource-exhausted', 'DELETION_RATE');
  };

  return async (request) => {
    const caller = request.auth;
    if (caller === undefined) throw new HttpsError('unauthenticated', 'UNAUTHENTICATED');
    const target = targetOf(request.data);
    if (target === undefined) throw new HttpsError('invalid-argument', 'INVALID_PAYLOAD');
    const uid = target.uid ?? caller.uid;
    const isSelf = uid === caller.uid;
    if (!isSelf && caller.token.admin !== true) throw new HttpsError('permission-denied', 'PERMISSION_DENIED');
    if (isSelf && !isRecent(caller.token.auth_time, now())) throw new HttpsError('failed-precondition', 'RECENT_SIGN_IN');
    limit(isSelf, uid);
    const marker: DeletionMarker = isSelf ? { actor: 'self' } : { actor: 'admin', actorUid: caller.uid };
    try {
      await startDeletion(auth, uid, marker);
      await enqueue({ uid }, { scheduleDelaySeconds: SECOND_PASS_DELAY_SECONDS });
      const counts = await cleanupAccount(db, uid);
      await unlessMissing(auth.deleteUser(uid));
      await writeAudit(db, { ...marker, counts });
    } catch (error) {
      log({ severity: 'ERROR', message: 'accountDeletionFailed', uid, pass: 'first' });
      throw error;
    }
  };
};

let handler: ReturnType<typeof createDeletionPass> | undefined;
let deleteHandler: ReturnType<typeof createDeleteAccount> | undefined;

export const deletionPass = onTaskDispatched(
  {
    region: TASK_QUEUE_REGION,
    serviceAccount: RUNTIME_ACCOUNT,
    timeoutSeconds: 60,
    maxInstances: 1,
    retryConfig: { maxAttempts: 3 },
  },
  (request) => {
    handler ??= createDeletionPass({
      db: getFirestore(),
      auth: getAuth(),
      cleanup: (uid) => cleanupAccount(getFirestore(), uid),
      log: write,
    });
    return handler(request.data);
  },
);

export const deleteAccount = onCall(ADMIN_CALLABLE_OPTIONS, (request) => {
  deleteHandler ??= createDeleteAccount({
    db: getFirestore(),
    auth: getAuth(),
    enqueue: enqueueDeletionPass,
    now: Date.now,
    log: write,
  });
  return deleteHandler(request);
});
