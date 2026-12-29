import {
  type AccountInput,
  type AccountRow,
  accountInput,
  type SetLimitOverrideInput,
  setLimitOverrideInput,
} from '@repentitor/core/platform/admin-actions';
import { platformConfigPath, usagePath } from '@repentitor/core/store/paths';
import { modelSettingsOf } from '@repentitor/core/store/platform-config';
import { type LearnerUsage, learnerUsageSchema, newLearnerUsage, usageFigures } from '@repentitor/core/store/usage';
import { type Auth, getAuth, type UserRecord } from 'firebase-admin/auth';
import { FieldValue, type Firestore, getFirestore, type Transaction } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { deletionMarkerOf } from '../platform/delete-account.ts';
import { ADMIN_CALLABLE_OPTIONS, type AdminActionDefinition, type AdminRequest, adminAction } from './action.ts';

const DAY_MS = 86_400_000;
const PAGE_SIZE = 1000;

type Accounts = { accounts: AccountRow[] };

const userNotFound = (error: unknown): unknown =>
  (error as { code?: unknown }).code === 'auth/user-not-found' ? new HttpsError('not-found', 'USER_NOT_FOUND') : error;

const setDisabled = (auth: Auth, uid: string, disabled: boolean): Promise<UserRecord> =>
  auth.updateUser(uid, { disabled }).catch((error: unknown) => {
    throw userNotFound(error);
  });

const newUsage = async (db: Firestore, tx: Transaction, user: UserRecord): Promise<LearnerUsage> => {
  const { limits } = modelSettingsOf((await tx.get(db.doc(platformConfigPath()))).data());
  return newLearnerUsage(Date.now(), Date.parse(user.metadata.creationTime) + limits.weekOneDays * DAY_MS);
};

const rowOf = (user: UserRecord, usageData: unknown, sourceIds: string[], now: number): AccountRow => {
  const usage = usageData === undefined ? undefined : learnerUsageSchema.parse(usageData);
  const lastSignInAt = Date.parse(user.metadata.lastSignInTime);
  return {
    uid: user.uid,
    ...(user.email === undefined ? {} : { email: user.email }),
    createdAt: Date.parse(user.metadata.creationTime),
    ...(Number.isNaN(lastSignInAt) ? {} : { lastSignInAt }),
    blocked: user.disabled || usage?.blocked === true,
    ...(usage?.override === undefined ? {} : { override: usage.override }),
    ...usageFigures(usage, now),
    sourceIds,
  };
};

export const createListAccounts =
  ({ db, auth }: { db: Firestore; auth: Auth }): ((request: AdminRequest) => Promise<Accounts>) =>
  async (request) => {
    if (request.auth?.token.admin !== true) throw new HttpsError('permission-denied', 'PERMISSION_DENIED');
    const now = Date.now();
    const sourceIds = new Map<string, string[]>();
    for (const link of (await db.collection('docLinks').get()).docs) {
      const uid = link.get('uid') as string;
      sourceIds.set(uid, [...(sourceIds.get(uid) ?? []), link.id]);
    }
    const accounts: AccountRow[] = [];
    let pageToken: string | undefined;
    do {
      const page = await auth.listUsers(PAGE_SIZE, pageToken);
      const usages = page.users.length === 0 ? [] : await db.getAll(...page.users.map((user) => db.doc(usagePath(user.uid))));
      page.users.forEach((user, index) => {
        accounts.push(rowOf(user, usages[index]?.data(), sourceIds.get(user.uid) ?? [], now));
      });
      pageToken = page.pageToken;
    } while (pageToken !== undefined);
    return { accounts };
  };

export const blockAccountDefinition = (auth: () => Auth): AdminActionDefinition<AccountInput, void> => ({
  name: 'blockAccount',
  input: accountInput,
  run: async ({ db, input: { uid }, audit }) => {
    const settle = await audit.pending({ subjectUid: uid, details: {} });
    const user = await setDisabled(auth(), uid, true);
    await auth().revokeRefreshTokens(uid);
    await db.runTransaction(async (tx) => {
      const ref = db.doc(usagePath(uid));
      if ((await tx.get(ref)).exists) {
        tx.update(ref, { blocked: true });
        return;
      }
      tx.set(ref, { ...(await newUsage(db, tx, user)), blocked: true });
    });
    await settle('ok');
  },
});

export const setLimitOverrideDefinition = (auth: () => Auth): AdminActionDefinition<SetLimitOverrideInput, void> => ({
  name: 'setLimitOverride',
  input: setLimitOverrideInput,
  run: ({ db, input: { uid, override }, audit }) =>
    db.runTransaction(async (tx) => {
      const ref = db.doc(usagePath(uid));
      if ((await tx.get(ref)).exists) tx.update(ref, { override: override ?? FieldValue.delete() });
      else if (override !== null) {
        const user = await auth()
          .getUser(uid)
          .catch((error: unknown) => {
            throw userNotFound(error);
          });
        tx.set(ref, { ...(await newUsage(db, tx, user)), override });
      }
      audit.inTransaction(tx, { subjectUid: uid, details: override ?? {} });
    }),
});

export const unblockAccountDefinition = (auth: () => Auth): AdminActionDefinition<AccountInput, void> => ({
  name: 'unblockAccount',
  input: accountInput,
  run: async ({ db, input: { uid }, audit }) => {
    const settle = await audit.pending({ subjectUid: uid, details: {} });
    const user = await auth()
      .getUser(uid)
      .catch((error: unknown) => {
        throw userNotFound(error);
      });
    if (deletionMarkerOf(user) !== undefined) throw new HttpsError('failed-precondition', 'DELETION_STARTED');
    await setDisabled(auth(), uid, false);
    await db.runTransaction(async (tx) => {
      const ref = db.doc(usagePath(uid));
      if ((await tx.get(ref)).exists) tx.update(ref, { blocked: FieldValue.delete() });
    });
    await settle('ok');
  },
});

let handler: ReturnType<typeof createListAccounts> | undefined;

export const listAccounts = onCall(ADMIN_CALLABLE_OPTIONS, (request) => {
  handler ??= createListAccounts({ db: getFirestore(), auth: getAuth() });
  return handler(request);
});

export const blockAccount = adminAction(blockAccountDefinition(() => getAuth()));
export const unblockAccount = adminAction(unblockAccountDefinition(() => getAuth()));
export const setLimitOverride = adminAction(setLimitOverrideDefinition(() => getAuth()));
