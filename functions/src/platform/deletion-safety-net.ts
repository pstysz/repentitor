import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import { type Auth, getAuth } from 'firebase-admin/auth';
import { type Firestore, getFirestore } from 'firebase-admin/firestore';
import { type LogEntry, write } from 'firebase-functions/logger';
import { onUserDeleted } from 'firebase-functions/v2/identity';
import { RUNTIME_ACCOUNT } from '../service-accounts.ts';
import { cleanupAccount, type DeletionEnqueue, enqueueDeletionPass, SECOND_PASS_DELAY_SECONDS, writeAudit } from './delete-account.ts';

type SafetyNetDeps = {
  db: Firestore;
  auth: Pick<Auth, 'getUser'>;
  enqueue: DeletionEnqueue;
  cleanup: (uid: string) => Promise<Record<string, number>>;
  log: (entry: LogEntry) => void;
};

const userExists = (auth: SafetyNetDeps['auth'], uid: string): Promise<boolean> =>
  auth.getUser(uid).then(
    () => true,
    (error: unknown) => {
      if ((error as { code?: unknown }).code !== 'auth/user-not-found') throw error;
      return false;
    },
  );

export const createDeletionSafetyNet =
  ({ db, auth, enqueue, cleanup, log }: SafetyNetDeps) =>
  async (uid: string): Promise<void> => {
    try {
      if (await userExists(auth, uid)) {
        log({ severity: 'ERROR', message: 'accountDeletionRefused', uid, pass: 'trigger' });
        return;
      }
      await enqueue({ uid }, { scheduleDelaySeconds: SECOND_PASS_DELAY_SECONDS });
      const counts = await cleanup(uid);
      if (Object.values(counts).some((count) => count > 0)) await writeAudit(db, { actor: 'trigger', counts });
    } catch (error) {
      log({ severity: 'ERROR', message: 'accountDeletionFailed', uid, pass: 'trigger' });
      throw error;
    }
  };

let handler: ReturnType<typeof createDeletionSafetyNet> | undefined;

export const deletionSafetyNet = onUserDeleted(
  { region: FUNCTIONS_REGION, serviceAccount: RUNTIME_ACCOUNT, timeoutSeconds: 60, maxInstances: 1 },
  (event) => {
    const db = getFirestore();
    handler ??= createDeletionSafetyNet({
      db,
      auth: getAuth(),
      enqueue: enqueueDeletionPass,
      cleanup: (uid) => cleanupAccount(db, uid),
      log: write,
    });
    return handler(event.data.uid);
  },
);
