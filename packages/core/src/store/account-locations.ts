import { accountPath, grantPath, learnerPath, syncFailurePath, usagePath } from './paths.ts';

export type AccountLocation =
  | { find: 'path'; path: (uid: string) => string; secret?: readonly string[] }
  | { find: 'collection'; path: (uid: string) => string }
  | { find: 'query'; collection: string; field: 'uid' | 'subjectUid' };

const subcollection =
  (name: string) =>
  (uid: string): string =>
    `${learnerPath(uid)}/${name}`;

export const ACCOUNT_LOCATIONS: readonly AccountLocation[] = [
  { find: 'path', path: accountPath },
  { find: 'path', path: learnerPath },
  { find: 'path', path: usagePath },
  { find: 'path', path: syncFailurePath },
  { find: 'path', path: grantPath, secret: ['token'] },
  { find: 'collection', path: subcollection('sources') },
  { find: 'collection', path: subcollection('lessons') },
  { find: 'collection', path: subcollection('progress') },
  { find: 'collection', path: subcollection('removed') },
  { find: 'collection', path: subcollection('words') },
  { find: 'collection', path: subcollection('stats') },
  { find: 'collection', path: subcollection('reviewLog') },
  { find: 'collection', path: subcollection('reports') },
  { find: 'collection', path: (uid) => `${usagePath(uid)}/months` },
  { find: 'query', collection: 'docLinks', field: 'uid' },
  { find: 'query', collection: 'platform/admin/reports', field: 'uid' },
  { find: 'query', collection: 'auditLog', field: 'subjectUid' },
];
