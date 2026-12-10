import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import { grantPath, platformConfigPath } from '@repentitor/core/store/paths';
import { serviceStateOf } from '@repentitor/core/store/platform-config';
import { type Firestore, getFirestore } from 'firebase-admin/firestore';
import { projectID } from 'firebase-functions/params';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { DOC_SYNC_ACCOUNT } from '../service-accounts.ts';
import { writeGrant } from './grant.ts';
import { adcAccessToken, createKms, grantKey, type Kms } from './kms.ts';
import { createOAuth, OAUTH_CLIENT, type OAuth, parseOAuthClient } from './oauth.ts';

const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const CODE_MAX = 2048;

const noGrant = (): HttpsError => new HttpsError('failed-precondition', 'NO_GRANT');

const inputOf = (data: unknown): { code: string } | undefined => {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return undefined;
  if (Object.keys(data).join(',') !== 'code') return undefined;
  const { code } = data as Record<string, unknown>;
  if (typeof code !== 'string' || code.length === 0 || code.length > CODE_MAX) return undefined;
  return { code };
};

const readConfig = (db: Firestore): Promise<unknown> =>
  db
    .doc(platformConfigPath())
    .get()
    .then(
      (snapshot) => snapshot.data(),
      () => {
        throw new HttpsError('unavailable', 'SERVICE_UNAVAILABLE');
      },
    );

export const createStoreGrant =
  ({ db, kms, oauth }: { db: Firestore; kms: Kms; oauth: OAuth }) =>
  async (caller: { uid: string } | undefined, data: unknown, origin: string | undefined): Promise<{ token: string }> => {
    if (caller === undefined) throw new HttpsError('unauthenticated', 'UNAUTHENTICATED');
    const input = inputOf(data);
    if (input === undefined || origin === undefined || origin === '') throw new HttpsError('invalid-argument', 'INVALID_PAYLOAD');
    if (serviceStateOf(await readConfig(db)) === 'hardStop') throw new HttpsError('unavailable', 'SERVICE_UNAVAILABLE');
    const exchange = await oauth.exchange(input.code, origin);
    if (exchange === 'refused') throw noGrant();
    const { accessToken, refreshToken, scope } = exchange;
    if (!scope.split(' ').includes(DRIVE_FILE_SCOPE)) {
      await oauth.revoke(accessToken);
      throw noGrant();
    }
    if (refreshToken !== undefined) await writeGrant(db, kms, caller.uid, refreshToken);
    else if (!(await db.doc(grantPath(caller.uid)).get()).exists) {
      await oauth.revoke(accessToken);
      throw noGrant();
    }
    return { token: accessToken };
  };

let handler: ReturnType<typeof createStoreGrant> | undefined;

export const storeGrant = onCall(
  {
    region: FUNCTIONS_REGION,
    timeoutSeconds: 30,
    maxInstances: 2,
    serviceAccount: DOC_SYNC_ACCOUNT,
    enforceAppCheck: false,
    secrets: [OAUTH_CLIENT],
  },
  (request) => {
    handler ??= createStoreGrant({
      db: getFirestore(),
      kms: createKms(fetch, adcAccessToken, grantKey(projectID.value())),
      oauth: createOAuth(fetch, parseOAuthClient(OAUTH_CLIENT.value())),
    });
    return handler(request.auth, request.data, request.rawRequest.headers.origin);
  },
);
