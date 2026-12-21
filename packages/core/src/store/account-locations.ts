import { accountPath, grantPath, learnerPath, syncFailurePath, usagePath } from './paths.ts';

export type AccountLocation =
  | { key: string; find: 'path'; path: (uid: string) => string; secret?: readonly string[] }
  | { key: string; find: 'collection'; path: (uid: string) => string }
  | { key: string; find: 'query'; collection: string; field: 'uid' | 'subjectUid' | 'actorUid' };

const subcollection =
  (name: string) =>
  (uid: string): string =>
    `${learnerPath(uid)}/${name}`;

export const ACCOUNT_LOCATIONS: readonly AccountLocation[] = [
  { key: 'accounts', find: 'path', path: accountPath },
  { key: 'learners', find: 'path', path: learnerPath },
  { key: 'usage', find: 'path', path: usagePath },
  { key: 'syncFailures', find: 'path', path: syncFailurePath },
  { key: 'grants', find: 'path', path: grantPath, secret: ['token'] },
  { key: 'sources', find: 'collection', path: subcollection('sources') },
  { key: 'lessons', find: 'collection', path: subcollection('lessons') },
  { key: 'progress', find: 'collection', path: subcollection('progress') },
  { key: 'removed', find: 'collection', path: subcollection('removed') },
  { key: 'words', find: 'collection', path: subcollection('words') },
  { key: 'stats', find: 'collection', path: subcollection('stats') },
  { key: 'reviewLog', find: 'collection', path: subcollection('reviewLog') },
  { key: 'reports', find: 'collection', path: subcollection('reports') },
  { key: 'usageMonths', find: 'collection', path: (uid) => `${usagePath(uid)}/months` },
  { key: 'docLinks', find: 'query', collection: 'docLinks', field: 'uid' },
  { key: 'adminReports', find: 'query', collection: 'platform/admin/reports', field: 'uid' },
  { key: 'auditLog', find: 'query', collection: 'auditLog', field: 'subjectUid' },
  { key: 'auditLogActor', find: 'query', collection: 'auditLog', field: 'actorUid' },
];
