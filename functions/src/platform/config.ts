import { platformConfigPath } from '@repentitor/core/store/paths';
import type { Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';

export const readConfig = (db: Firestore): Promise<unknown> =>
  db
    .doc(platformConfigPath())
    .get()
    .then(
      (snapshot) => snapshot.data(),
      () => {
        throw new HttpsError('unavailable', 'SERVICE_UNAVAILABLE');
      },
    );
