import { describe, expect, test } from 'vitest';
import { ACCOUNT_LOCATIONS, type AccountLocation } from './account-locations.ts';
import { auditDetailsSchema } from './audit-log.ts';
import * as paths from './paths.ts';

const UID = 'u1';
const HASH = 'ab'.repeat(32);

const SAMPLES: Record<string, string> = {
  accountPath: paths.accountPath(UID),
  learnerPath: paths.learnerPath(UID),
  sourcePath: paths.sourcePath(UID, 's1'),
  lessonPath: paths.lessonPath(UID, 'L01'),
  progressPath: paths.progressPath(UID, 'L01'),
  removedPath: paths.removedPath(UID, 'L01'),
  wordPagePath: paths.wordPagePath(UID, '2026-11'),
  statsMonthPath: paths.statsMonthPath(UID, '2026-11'),
  statsSummaryPath: paths.statsSummaryPath(UID),
  reviewLogPath: paths.reviewLogPath(UID, '2026-11-05'),
  reportPath: paths.reportPath(UID, 1),
  usagePath: paths.usagePath(UID),
  usageMonthPath: paths.usageMonthPath(UID, '2026-11'),
  adminReportPath: paths.adminReportPath(UID, 'r1'),
  syncFailurePath: paths.syncFailurePath(UID),
  grantPath: paths.grantPath(UID),
  docLinkPath: paths.docLinkPath(HASH),
  auditLogPath: paths.auditLogPath('a1'),
};

const parent = (path: string): string => path.slice(0, path.lastIndexOf('/'));

const covers = (location: AccountLocation, path: string): boolean => {
  if (location.find === 'path') return location.path(UID) === path;
  if (location.find === 'collection') return parent(path) === location.path(UID);
  return parent(path) === location.collection;
};

const uidBuilders = Object.entries(paths)
  .filter(([, fn]) => /^\(uid\b/.test(String(fn)))
  .map(([name]) => name);

describe('ACCOUNT_LOCATIONS', () => {
  test('finds the 16 uid path builders without a hand-kept list', () => {
    expect(uidBuilders).toHaveLength(16);
  });

  test.each(uidBuilders)('%s has a sample', (name) => {
    expect(SAMPLES[name], `${name} has no sample`).toBeDefined();
  });

  test.each(uidBuilders)('a location covers the path of %s', (name) => {
    const path = SAMPLES[name] as string;
    expect(
      ACCOUNT_LOCATIONS.some((location) => covers(location, path)),
      `${name}: ${path} is not covered`,
    ).toBe(true);
  });

  test.each(['docLinkPath', 'auditLogPath'])('a location covers the path of %s', (name) => {
    const path = SAMPLES[name] as string;
    expect(ACCOUNT_LOCATIONS.some((location) => covers(location, path))).toBe(true);
  });

  test.each(ACCOUNT_LOCATIONS.map((location, index) => [index, location] as const))('location %i covers a sample path', (_index, location) => {
    expect(Object.values(SAMPLES).some((path) => covers(location, path))).toBe(true);
  });

  test('holds 5 paths, 9 collections and 4 queries', () => {
    const count = (find: AccountLocation['find']): number => ACCOUNT_LOCATIONS.filter((location) => location.find === find).length;
    expect([count('path'), count('collection'), count('query')]).toEqual([5, 9, 4]);
  });

  test('only the grant location names secret fields', () => {
    const secret = ACCOUNT_LOCATIONS.flatMap((location) =>
      location.find === 'path' && location.secret ? [[location.path(UID), location.secret]] : [],
    );
    expect(secret).toEqual([['grants/u1', ['token']]]);
  });

  test('builds the paths of one uid', () => {
    const built = ACCOUNT_LOCATIONS.flatMap((location) => (location.find === 'query' ? [] : [location.path(UID)]));
    expect(built).toEqual([
      'accounts/u1',
      'learners/u1',
      'usage/u1',
      'platform/admin/syncFailures/u1',
      'grants/u1',
      'learners/u1/sources',
      'learners/u1/lessons',
      'learners/u1/progress',
      'learners/u1/removed',
      'learners/u1/words',
      'learners/u1/stats',
      'learners/u1/reviewLog',
      'learners/u1/reports',
      'usage/u1/months',
    ]);
  });

  test('names each location with a unique key', () => {
    const keys = ACCOUNT_LOCATIONS.map((location) => location.key);
    expect(keys).toEqual([
      'accounts',
      'learners',
      'usage',
      'syncFailures',
      'grants',
      'sources',
      'lessons',
      'progress',
      'removed',
      'words',
      'stats',
      'reviewLog',
      'reports',
      'usageMonths',
      'docLinks',
      'adminReports',
      'auditLog',
      'auditLogActor',
    ]);
    expect(new Set(keys).size).toBe(18);
  });

  test('the keys pass as audit details keys', () => {
    const counts = Object.fromEntries(ACCOUNT_LOCATIONS.map((location) => [location.key, 0]));
    expect(auditDetailsSchema.parse(counts)).toEqual(counts);
  });

  test('names the queries', () => {
    const queries = ACCOUNT_LOCATIONS.flatMap((location) => (location.find === 'query' ? [[location.collection, location.field]] : []));
    expect(queries).toEqual([
      ['docLinks', 'uid'],
      ['platform/admin/reports', 'uid'],
      ['auditLog', 'subjectUid'],
      ['auditLog', 'actorUid'],
    ]);
  });
});
