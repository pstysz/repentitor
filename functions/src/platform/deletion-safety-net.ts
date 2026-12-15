import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import { type Firestore, getFirestore } from 'firebase-admin/firestore';
import { type LogEntry, write } from 'firebase-functions/logger';
import { onUserDeleted } from 'firebase-functions/v2/identity';
import { RUNTIME_ACCOUNT } from '../service-accounts.ts';
import { cleanupAccount, writeAudit } from './delete-account.ts';

type SafetyNetDeps = {
  db: Firestore;
  cleanup: (uid: string) => Promise<Record<string, number>>;
  log: (entry: LogEntry) => void;
};

export const createDeletionSafetyNet =
  ({ db, cleanup, log }: SafetyNetDeps) =>
  async (uid: string): Promise<void> => {
    try {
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
    handler ??= createDeletionSafetyNet({ db, cleanup: (uid) => cleanupAccount(db, uid), log: write });
    return handler(event.data.uid);
  },
);
