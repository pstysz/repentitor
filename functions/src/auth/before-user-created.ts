import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import { platformConfigPath } from '@repentitor/core/store/paths';
import { admitsSignUp, REGISTRATION_CLOSED } from '@repentitor/core/store/platform-config';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { error } from 'firebase-functions/logger';
import { HttpsError, beforeUserCreated as onBeforeUserCreated } from 'firebase-functions/v2/identity';

initializeApp();

export const guardSignUp = async (read: () => Promise<unknown>): Promise<void> => {
  const admitted = await read().then(admitsSignUp, (cause: unknown) => {
    const code = (cause as { code?: unknown } | null)?.code;
    error('platform config read failed', { code: typeof code === 'number' || typeof code === 'string' ? code : 'unknown' });
    return false;
  });
  if (!admitted) throw new HttpsError('permission-denied', REGISTRATION_CLOSED);
};

export const beforeUserCreated = onBeforeUserCreated(
  { region: FUNCTIONS_REGION, timeoutSeconds: 7, maxInstances: 2, serviceAccount: 'functions-runtime@' },
  () => guardSignUp(async () => (await getFirestore().doc(platformConfigPath()).get()).data()),
);
