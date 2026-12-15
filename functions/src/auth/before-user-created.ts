import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import { platformConfigPath, platformUsagePath } from '@repentitor/core/store/paths';
import { REGISTRATION_CLOSED } from '@repentitor/core/store/platform-config';
import { configRefusal, usageRefusal } from '@repentitor/core/store/registration';
import { newPlatformUsage, platformUsageSchema, utcDay } from '@repentitor/core/store/usage';
import { FieldPath, FieldValue, type Firestore, getFirestore } from 'firebase-admin/firestore';
import { write } from 'firebase-functions/logger';
import { HttpsError, beforeUserCreated as onBeforeUserCreated } from 'firebase-functions/v2/identity';
import { healthCount, logError } from '../platform/log-error.ts';
import { RUNTIME_ACCOUNT } from '../service-accounts.ts';

const closed = (): HttpsError => new HttpsError('permission-denied', REGISTRATION_CLOSED);

const codeOf = (cause: unknown): number | string => {
  const code = (cause as { code?: unknown } | null)?.code;
  return typeof code === 'number' || typeof code === 'string' ? code : 'unknown';
};

export const guardSignUp = async ({ read, db, now }: { read: () => Promise<unknown>; db: Firestore; now: () => number }): Promise<void> => {
  const errors = { write, count: healthCount({ db, now, write }) };
  const limits = await read().then(configRefusal, async (cause: unknown) => {
    await logError(errors, 'beforeUserCreated', { message: 'platform config read failed', code: codeOf(cause) });
    return 'close';
  });
  if (typeof limits === 'string') throw closed();
  const refused = await db
    .runTransaction(async (tx) => {
      const at = now();
      const ref = db.doc(platformUsagePath());
      const snapshot = await tx.get(ref);
      const stored = snapshot.exists ? platformUsageSchema.parse(snapshot.data()) : undefined;
      const refusal = usageRefusal(stored, limits, at);
      if (refusal !== undefined) return true;
      const day = utcDay(at);
      if (stored === undefined) {
        const fresh = newPlatformUsage(at);
        tx.create(ref, { ...fresh, current: { ...fresh.current, signUps: { [day]: 1 } } });
      } else {
        tx.update(ref, new FieldPath('current', 'signUps', day), FieldValue.increment(1));
      }
      return false;
    })
    .catch(async (cause: unknown) => {
      await logError(errors, 'beforeUserCreated', { message: 'sign-up transaction failed', code: codeOf(cause) });
      return true;
    });
  if (refused) throw closed();
};

export const beforeUserCreated = onBeforeUserCreated(
  { region: FUNCTIONS_REGION, timeoutSeconds: 7, maxInstances: 2, serviceAccount: RUNTIME_ACCOUNT },
  () =>
    guardSignUp({
      read: async () => (await getFirestore().doc(platformConfigPath()).get()).data(),
      db: getFirestore(),
      now: Date.now,
    }),
);
