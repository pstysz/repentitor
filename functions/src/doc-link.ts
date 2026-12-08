import { auth, docs, type docs_v1 } from '@googleapis/docs';
import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import { docLinkKey } from '@repentitor/core/store/ids';
import { docLinkPath, learnerPath, platformConfigPath, sourcePath } from '@repentitor/core/store/paths';
import { serviceStateOf } from '@repentitor/core/store/platform-config';
import { parameterCell } from '@repentitor/pipeline/models';
import { FieldValue, type Firestore, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import parameters from '../../docs/parameters.md?raw';
import { DOC_SYNC_ACCOUNT } from './service-accounts.ts';

type Permission = { type?: string; role?: string; emailAddress?: string };
type PermissionPage = { nextPageToken?: string; permissions?: Permission[] };
type DriveFile = { mimeType?: string; writersCanShare?: boolean; name?: string };
type Drive = {
  fileOf(docId: string, token: string): Promise<DriveFile>;
  permissionsOf(docId: string, token: string): Promise<Permission[] | 'refused'>;
};
type Caller = { uid: string; token: { email?: string; email_verified?: boolean } };

const DRIVE_FILES = 'https://www.googleapis.com/drive/v3/files';
const DOC_MIME_TYPE = 'application/vnd.google-apps.document';
const DOC_ID = /^[A-Za-z0-9_-]{1,200}$/;
const TOKEN_MAX = 4096;

const sourcesPerAccount = (markdown: string): number => {
  const match = /^at most (\d+)$/.exec(parameterCell(markdown, 'Sources per account'));
  if (match?.[1] === undefined) throw new Error('docs/parameters.md "Sources per account" row does not parse');
  return Number(match[1]);
};

export const SOURCES_PER_ACCOUNT = sourcesPerAccount(parameters);

export const editorOf = (permissions: readonly Permission[], email: string): boolean =>
  permissions.some(
    ({ type, role, emailAddress }) =>
      type === 'user' && (role === 'writer' || role === 'owner') && emailAddress?.toLowerCase() === email.toLowerCase(),
  );

const noAccess = (): HttpsError => new HttpsError('permission-denied', 'NO_ACCESS');
const driveFailed = (): HttpsError => new HttpsError('internal', 'DRIVE_FAILED');

export const createDrive = (fetchImpl: typeof fetch): Drive => {
  const get = (docId: string, path: string, query: Record<string, string>, token: string): Promise<Response> => {
    const url = new URL(`${DRIVE_FILES}/${encodeURIComponent(docId)}${path}`);
    url.search = new URLSearchParams({ ...query, supportsAllDrives: 'true' }).toString();
    return fetchImpl(url, { headers: { Authorization: `Bearer ${token}` } });
  };
  const permissionPage = async (docId: string, token: string, pageToken: string | undefined): Promise<PermissionPage | 'refused'> => {
    const query = { fields: 'nextPageToken,permissions(type,role,emailAddress)', pageSize: '100', ...(pageToken ? { pageToken } : {}) };
    const response = await get(docId, '/permissions', query, token);
    if (response.status === 401 || response.status === 403) return 'refused';
    if (response.status === 404) throw noAccess();
    if (!response.ok) throw driveFailed();
    return (await response.json()) as PermissionPage;
  };
  return {
    async fileOf(docId, token) {
      const response = await get(docId, '', { fields: 'mimeType,writersCanShare,name' }, token);
      if ([401, 403, 404].includes(response.status)) throw noAccess();
      if (!response.ok) throw driveFailed();
      return (await response.json()) as DriveFile;
    },
    async permissionsOf(docId, token) {
      const permissions: Permission[] = [];
      let pageToken: string | undefined;
      do {
        const page = await permissionPage(docId, token, pageToken);
        if (page === 'refused') return page;
        permissions.push(...(page.permissions ?? []));
        pageToken = page.nextPageToken;
      } while (pageToken);
      return permissions;
    },
  };
};

let docsClient: docs_v1.Docs | undefined;

export const docSyncReads = async (docId: string): Promise<boolean> => {
  docsClient ??= docs({ version: 'v1', auth: new auth.GoogleAuth({ scopes: ['https://www.googleapis.com/auth/documents.readonly'] }) });
  try {
    await docsClient.documents.get({ documentId: docId, fields: 'documentId' });
    return true;
  } catch (error) {
    const status = (error as { status?: unknown }).status;
    if (typeof status === 'number' && status >= 400 && status < 500 && status !== 429) return false;
    throw error;
  }
};

export const writeDocLink = async (db: Firestore, uid: string, docId: string, title: unknown): Promise<string> => {
  const key = await docLinkKey(docId);
  const linkRef = db.doc(docLinkPath(key));
  const sourceRef = db.doc(sourcePath(uid, key));
  const sync = typeof title === 'string' ? { title } : undefined;
  await db.runTransaction(async (tx) => {
    const [link, source] = await tx.getAll(linkRef, sourceRef);
    const sources = await tx.get(db.collection(`${learnerPath(uid)}/sources`));
    if (link?.exists && link.get('uid') !== uid) throw new HttpsError('already-exists', 'LINKED_ELSEWHERE');
    const linked = sources.docs.filter((snapshot) => snapshot.id !== key && typeof snapshot.get('docId') === 'string').length;
    if (!link?.exists) {
      if (linked >= SOURCES_PER_ACCOUNT) throw new HttpsError('failed-precondition', 'SOURCE_LIMIT');
      tx.set(linkRef, { uid, sourceId: key, createdAt: FieldValue.serverTimestamp() });
    }
    if (source?.exists) tx.update(sourceRef, { docId, ...(sync && { 'sync.title': sync.title }) });
    else tx.set(sourceRef, { docId, sections: {}, ...(sync && { sync }) });
  });
  return key;
};

const inputOf = (data: unknown): { docId: string; token: string } | undefined => {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return undefined;
  if (Object.keys(data).toSorted().join(',') !== 'docId,token') return undefined;
  const { docId, token } = data as Record<string, unknown>;
  if (typeof docId !== 'string' || !DOC_ID.test(docId)) return undefined;
  if (typeof token !== 'string' || token.length === 0 || token.length > TOKEN_MAX) return undefined;
  return { docId, token };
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

const emailOf = ({ token: { email, email_verified } }: Caller): string => {
  if (typeof email !== 'string' || email === '' || email_verified !== true) throw new HttpsError('failed-precondition', 'NO_EMAIL');
  return email;
};

const tutorSharesEditable = async (drive: Drive, docId: string, token: string, email: string): Promise<{ tutorShares: boolean; title: unknown }> => {
  const file = await drive.fileOf(docId, token);
  if (file.mimeType !== DOC_MIME_TYPE) throw new HttpsError('invalid-argument', 'NOT_A_DOC');
  const tutorShares = file.writersCanShare === false;
  const permissions = await drive.permissionsOf(docId, token);
  if (permissions === 'refused' && tutorShares) throw new HttpsError('failed-precondition', 'TUTOR_SHARE');
  if (permissions === 'refused' || !editorOf(permissions, email)) throw new HttpsError('permission-denied', 'NOT_EDITOR');
  return { tutorShares, title: file.name };
};

export const createLinkDoc =
  ({
    db,
    drive,
    docSync,
  }: {
    db: Firestore;
    drive: Drive;
    docSync: (docId: string) => Promise<boolean>;
  }): ((caller: Caller | undefined, data: unknown) => Promise<{ sourceId: string }>) =>
  async (caller, data) => {
    if (caller === undefined) throw new HttpsError('unauthenticated', 'UNAUTHENTICATED');
    const input = inputOf(data);
    if (input === undefined) throw new HttpsError('invalid-argument', 'INVALID_PAYLOAD');
    const email = emailOf(caller);
    if (serviceStateOf(await readConfig(db)) === 'hardStop') throw new HttpsError('unavailable', 'SERVICE_UNAVAILABLE');
    const { docId, token } = input;
    const { tutorShares, title } = await tutorSharesEditable(drive, docId, token, email);
    if (!(await docSync(docId))) throw new HttpsError('failed-precondition', tutorShares ? 'TUTOR_SHARE' : 'SHARE_DOC_SYNC');
    return { sourceId: await writeDocLink(db, caller.uid, docId, title) };
  };

let handler: ReturnType<typeof createLinkDoc> | undefined;

export const linkDoc = onCall(
  {
    region: FUNCTIONS_REGION,
    timeoutSeconds: 30,
    maxInstances: 2,
    serviceAccount: DOC_SYNC_ACCOUNT,
    enforceAppCheck: false,
  },
  (request) => {
    handler ??= createLinkDoc({ db: getFirestore(), drive: createDrive(fetch), docSync: docSyncReads });
    return handler(request.auth, request.data);
  },
);
