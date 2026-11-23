import { platformConfigPath } from '@repentitor/core/store/paths';
import { admitsSignUp, REGISTRATION_CLOSED } from '@repentitor/core/store/platform-config';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, beforeUserCreated as onBeforeUserCreated } from 'firebase-functions/v2/identity';

initializeApp();

export const guardSignUp = async (read: () => Promise<unknown>): Promise<void> => {
  const admitted = await read().then(admitsSignUp, () => false);
  if (!admitted) throw new HttpsError('permission-denied', REGISTRATION_CLOSED);
};

export const beforeUserCreated = onBeforeUserCreated(
  { region: 'europe-west4', timeoutSeconds: 7, maxInstances: 2, serviceAccount: 'functions-runtime@' },
  () => guardSignUp(async () => (await getFirestore().doc(platformConfigPath()).get()).data()),
);
