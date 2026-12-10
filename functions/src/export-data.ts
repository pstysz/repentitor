import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import { ACCOUNT_LOCATIONS, type AccountLocation } from '@repentitor/core/store/account-locations';
import { type Auth, getAuth } from 'firebase-admin/auth';
import { type DocumentData, type DocumentSnapshot, type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { RUNTIME_ACCOUNT } from './service-accounts.ts';

const RATE_LIMIT = 5;
const RATE_WINDOW_MS = 3_600_000;

type Export = {
  format: 'repentitor-export';
  version: 1;
  exportedAt: string;
  auth: {
    uid: string;
    email: string | null;
    displayName: string | null;
    providerIds: string[];
    creationTime: string;
    lastSignInTime: string | null;
  };
  documents: Record<string, unknown>;
};

const plain = (value: unknown): unknown => {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (Array.isArray(value)) return value.map(plain);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, plain(inner)]));
  }
  return value;
};

type Found = { path: string; data: unknown };

const without = (data: DocumentData | undefined, names: readonly string[]): unknown =>
  data && Object.fromEntries(Object.entries(data).filter(([name]) => !names.includes(name)));

const snapshotsOf = async (db: Firestore, uid: string, location: AccountLocation): Promise<Found[]> => {
  const found = (snapshot: DocumentSnapshot, secret: readonly string[] = []): Found => ({
    path: snapshot.ref.path,
    data: plain(without(snapshot.data(), secret)),
  });
  if (location.find === 'path') {
    const snapshot = await db.doc(location.path(uid)).get();
    return snapshot.exists ? [found(snapshot, location.secret)] : [];
  }
  const query =
    location.find === 'collection' ? db.collection(location.path(uid)) : db.collection(location.collection).where(location.field, '==', uid);
  return (await query.get()).docs.map((snapshot) => found(snapshot));
};

export const createExportData = ({
  db,
  auth,
  now,
}: {
  db: Firestore;
  auth: Auth;
  now: () => number;
}): ((uid: string | undefined, data: unknown) => Promise<Export>) => {
  const windows = new Map<string, { start: number; count: number }>();

  const admits = (uid: string): boolean => {
    const at = now();
    const current = windows.get(uid);
    if (!current || at - current.start >= RATE_WINDOW_MS) {
      windows.set(uid, { start: at, count: 1 });
      return true;
    }
    current.count += 1;
    return current.count <= RATE_LIMIT;
  };

  return async (uid) => {
    if (uid === undefined) throw new HttpsError('unauthenticated', 'UNAUTHENTICATED');
    if (!admits(uid)) throw new HttpsError('resource-exhausted', 'EXPORT_RATE');
    const exportedAt = new Date(now()).toISOString();
    const [user, ...found] = await Promise.all([auth.getUser(uid), ...ACCOUNT_LOCATIONS.map((location) => snapshotsOf(db, uid, location))]);
    const { lastSignInTime } = user.metadata;
    return {
      format: 'repentitor-export',
      version: 1,
      exportedAt,
      auth: {
        uid: user.uid,
        email: user.email ?? null,
        displayName: user.displayName ?? null,
        providerIds: user.providerData.map((provider) => provider.providerId),
        creationTime: new Date(user.metadata.creationTime).toISOString(),
        lastSignInTime: lastSignInTime ? new Date(lastSignInTime).toISOString() : null,
      },
      documents: Object.fromEntries(found.flat().map(({ path, data }) => [path, data])),
    };
  };
};

let handler: ReturnType<typeof createExportData> | undefined;

export const exportData = onCall(
  {
    region: FUNCTIONS_REGION,
    timeoutSeconds: 60,
    maxInstances: 2,
    serviceAccount: RUNTIME_ACCOUNT,
    enforceAppCheck: false,
  },
  (request) => {
    handler ??= createExportData({ db: getFirestore(), auth: getAuth(), now: Date.now });
    return handler(request.auth?.uid, request.data);
  },
);
