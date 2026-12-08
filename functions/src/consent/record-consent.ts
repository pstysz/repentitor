import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import { accountPath, platformConfigPath } from '@repentitor/core/store/paths';
import { consentKeyOf, type LegalVersions, legalVersionsOf, serviceStateOf } from '@repentitor/core/store/platform-config';
import { FieldPath, FieldValue, type Firestore, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { RUNTIME_ACCOUNT } from '../service-accounts.ts';

const versionsOf = (data: unknown): LegalVersions | undefined => {
  if (typeof data !== 'object' || data === null) return undefined;
  const { policyVersion, termsVersion } = data as Record<string, unknown>;
  if (typeof policyVersion !== 'string' || policyVersion === '' || typeof termsVersion !== 'string' || termsVersion === '') return undefined;
  return { policyVersion, termsVersion };
};

const configVersionsOf = (data: unknown): LegalVersions => {
  if (serviceStateOf(data) === 'hardStop') throw new HttpsError('unavailable', 'SERVICE_UNAVAILABLE');
  const versions = legalVersionsOf(data);
  if (versions === undefined) throw new HttpsError('failed-precondition', 'NO_VERSIONS');
  return versions;
};

export const createRecordConsent =
  ({ db }: { db: Firestore }): ((uid: string | undefined, data: unknown) => Promise<void>) =>
  async (uid, data) => {
    if (uid === undefined) throw new HttpsError('unauthenticated', 'UNAUTHENTICATED');
    const sent = versionsOf(data);
    if (sent === undefined) throw new HttpsError('invalid-argument', 'INVALID_PAYLOAD');
    const accountRef = db.doc(accountPath(uid));
    await db.runTransaction(async (tx) => {
      const [config, account] = await tx.getAll(db.doc(platformConfigPath()), accountRef);
      const versions = configVersionsOf(config?.data());
      if (sent.policyVersion !== versions.policyVersion || sent.termsVersion !== versions.termsVersion) {
        throw new HttpsError('failed-precondition', 'VERSION_MISMATCH');
      }
      if (!account?.exists) throw new HttpsError('failed-precondition', 'NO_ACCOUNT');
      const key = consentKeyOf(versions);
      if (account.get(new FieldPath('consents', key)) !== undefined) return;
      tx.update(accountRef, new FieldPath('consents', key), { acceptedAt: FieldValue.serverTimestamp() });
    });
  };

let handler: ReturnType<typeof createRecordConsent> | undefined;

export const recordConsent = onCall(
  {
    region: FUNCTIONS_REGION,
    timeoutSeconds: 10,
    maxInstances: 2,
    serviceAccount: RUNTIME_ACCOUNT,
    enforceAppCheck: false,
  },
  (request) => {
    handler ??= createRecordConsent({ db: getFirestore() });
    return handler(request.auth?.uid, request.data);
  },
);
