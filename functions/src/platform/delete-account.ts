import { TASK_QUEUE_REGION } from '@repentitor/core/platform/client-error';
import { ACCOUNT_LOCATIONS, type AccountLocation } from '@repentitor/core/store/account-locations';
import { auditEntrySchema, MAX_ID_LENGTH } from '@repentitor/core/store/audit-log';
import { platformConfigPath, platformUsagePath } from '@repentitor/core/store/paths';
import { modelSettingsOf } from '@repentitor/core/store/platform-config';
import { releaseBatch } from '@repentitor/pipeline/batch';
import { parameterCell } from '@repentitor/pipeline/models';
import type { BatchRecord } from '@repentitor/pipeline/run';
import { type Auth, getAuth } from 'firebase-admin/auth';
import { type BulkWriter, type DocumentReference, FieldValue, type Firestore, getFirestore } from 'firebase-admin/firestore';
import { getFunctions } from 'firebase-admin/functions';
import { type LogEntry, write } from 'firebase-functions/logger';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onTaskDispatched } from 'firebase-functions/v2/tasks';
import parameters from '../../../docs/parameters.md?raw';
import { ADMIN_CALLABLE_OPTIONS, type AdminRequest } from '../admin/action.ts';
import { firestoreGuard } from '../model/guard.ts';
import { RUNTIME_ACCOUNT } from '../service-accounts.ts';

const FIRST_KEYS: readonly string[] = ['learners', 'docLinks', 'sources'];
const KIND_ORDER = { query: 0, collection: 1, path: 2 } as const;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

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

const releaseSource = async (db: Firestore, uid: string, ref: DocumentReference): Promise<void> => {
  const stored = (await ref.get()).get('batch') as unknown;
  if (isRecord(stored)) {
    const { limits } = modelSettingsOf((await db.doc(platformConfigPath()).get()).data());
    await releaseBatch({ sections: {}, batch: stored as BatchRecord }, firestoreGuard({ db, limits }), uid);
  }
  await db.runTransaction(async (tx) => {
    const source = await tx.get(ref);
    if (!source.exists) return;
    tx.delete(ref);
    if (source.get('sync.deferredAt') !== undefined) {
      tx.update(db.doc(platformUsagePath()), 'current.importPool.waiting', FieldValue.increment(-1));
    }
  });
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
    const keepsEntry = location.find === 'query' && location.field === 'subjectUid';
    counts[location.key] = keepsEntry
      ? await bulk(db, refs, (writer, ref) => writer.update(ref, { subjectUid: FieldValue.delete() }))
      : await removeAll(db, refs);
  }
  return counts;
};

const uidOf = (data: unknown): string | undefined => (isRecord(data) && typeof data.uid === 'string' && data.uid !== '' ? data.uid : undefined);

export const createDeletionPass =
  ({ cleanup, log }: { cleanup: (uid: string) => Promise<unknown>; log: (entry: LogEntry) => void }) =>
  async (data: unknown): Promise<void> => {
    const uid = uidOf(data);
    if (uid === undefined) {
      log({ severity: 'ERROR', message: 'accountDeletionTaskInvalid' });
      return;
    }
    try {
      await cleanup(uid);
    } catch (error) {
      log({ severity: 'ERROR', message: 'accountDeletionFailed', uid, pass: 'second' });
      throw error;
    }
  };

const numberOf = (name: string, pattern: RegExp): number => {
  const found = pattern.exec(parameterCell(parameters, name))?.[1];
  if (found === undefined) throw new Error(`docs/parameters.md "${name}" row does not parse`);
  return Number(found);
};

const RECENT_SIGN_IN_SECONDS = numberOf('Recent sign-in for self-service deletion', /^within the last (\d+) minutes$/) * 60;
const SECOND_PASS_DELAY_SECONDS = numberOf('Firebase ID token validity', /^up to (\d+) hours?$/) * 3600;

export type DeletionEnqueue = (task: { uid: string }, options: { scheduleDelaySeconds: number }) => Promise<void>;

type DeleteAccountDeps = {
  db: Firestore;
  auth: Pick<Auth, 'updateUser' | 'revokeRefreshTokens' | 'deleteUser'>;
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

const unlessMissing = (call: Promise<unknown>): Promise<unknown> =>
  call.catch((error: unknown) => {
    if ((error as { code?: unknown }).code !== 'auth/user-not-found') throw error;
  });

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

export const createDeleteAccount =
  ({ db, auth, enqueue, now, log }: DeleteAccountDeps) =>
  async (request: AdminRequest): Promise<void> => {
    const caller = request.auth;
    if (caller === undefined) throw new HttpsError('unauthenticated', 'UNAUTHENTICATED');
    const target = targetOf(request.data);
    if (target === undefined) throw new HttpsError('invalid-argument', 'INVALID_PAYLOAD');
    const uid = target.uid ?? caller.uid;
    const isSelf = uid === caller.uid;
    if (!isSelf && caller.token.admin !== true) throw new HttpsError('permission-denied', 'PERMISSION_DENIED');
    if (isSelf && !isRecent(caller.token.auth_time, now())) throw new HttpsError('failed-precondition', 'RECENT_SIGN_IN');
    try {
      await unlessMissing(auth.updateUser(uid, { disabled: true }));
      await unlessMissing(auth.revokeRefreshTokens(uid));
      await enqueue({ uid }, { scheduleDelaySeconds: SECOND_PASS_DELAY_SECONDS });
      const counts = await cleanupAccount(db, uid);
      await unlessMissing(auth.deleteUser(uid));
      await writeAudit(db, isSelf ? { actor: 'self', counts } : { actor: 'admin', actorUid: caller.uid, counts });
    } catch (error) {
      log({ severity: 'ERROR', message: 'accountDeletionFailed', uid, pass: 'first' });
      throw error;
    }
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
    handler ??= createDeletionPass({ cleanup: (uid) => cleanupAccount(getFirestore(), uid), log: write });
    return handler(request.data);
  },
);

export const deleteAccount = onCall(ADMIN_CALLABLE_OPTIONS, (request) => {
  deleteHandler ??= createDeleteAccount({
    db: getFirestore(),
    auth: getAuth(),
    enqueue: (task, options) =>
      getFunctions().taskQueue<{ uid: string }>(`locations/${TASK_QUEUE_REGION}/functions/deletionPass`).enqueue(task, options),
    now: Date.now,
    log: write,
  });
  return deleteHandler(request);
});
