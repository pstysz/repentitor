import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs } from 'firebase/firestore';
import { describe, it } from 'vitest';
import {
  accountPath,
  adminReportPath,
  auditLogPath,
  docLinkPath,
  learnerPath,
  lessonPath,
  platformDayPath,
  platformHealthHourPath,
  platformUsageMonthPath,
  platformUsagePath,
  progressPath,
  reportPath,
  reviewLogPath,
  sourcePath,
  statsMonthPath,
  syncFailurePath,
  usageMonthPath,
  usagePath,
  wordPagePath,
} from '../../packages/core/src/store/paths.ts';
import { OWNER, rulesEnv } from './env.ts';

const { owner, other, admin, seed } = rulesEnv();

const platform: [string, string][] = [
  ['platform', platformUsagePath()],
  ['platform/admin/reports', adminReportPath(OWNER, 'r1')],
  ['platform/admin/syncFailures', syncFailurePath(OWNER)],
  ['platform/stats/days', platformDayPath('2026-11-18')],
  ['platform/usage/months', platformUsageMonthPath('2026-11')],
  ['platform/health/hours', platformHealthHourPath('2026-11-18T10')],
  ['auditLog', auditLogPath('x1')],
];

const account = [
  accountPath(OWNER),
  learnerPath(OWNER),
  sourcePath(OWNER, 's1'),
  lessonPath(OWNER, 'L01'),
  progressPath(OWNER, 'L01'),
  wordPagePath(OWNER, '2026-11'),
  statsMonthPath(OWNER, '2026-11'),
  reviewLogPath(OWNER, '2026-11-18'),
  reportPath(OWNER, 1),
  usagePath(OWNER),
  usageMonthPath(OWNER, '2026-11'),
];

const docLink = docLinkPath('0123456789abcdef'.repeat(4));

describe('admin rules', () => {
  it.each(platform)('lets the admin list %s and get %s', async (list, path) => {
    await seed(path, { a: 1 });
    await assertSucceeds(getDoc(doc(admin(), path)));
    await assertSucceeds(getDocs(collection(admin(), list)));
  });

  it.each(platform)('rejects a learner list of %s and get of %s', async (list, path) => {
    await seed(path, { a: 1 });
    await assertFails(getDoc(doc(owner(), path)));
    await assertFails(getDocs(collection(owner(), list)));
  });

  it.each(account)('lets the admin get %s', async (path) => {
    await seed(path, { a: 1 });
    await assertSucceeds(getDoc(doc(admin(), path)));
  });

  it('rejects an admin list of learner lessons', async () => {
    await seed(lessonPath(OWNER, 'L01'), { a: 1 });
    await assertFails(getDocs(collection(admin(), `${learnerPath(OWNER)}/lessons`)));
  });

  it('rejects an admin list of accounts', async () => {
    await seed(accountPath(OWNER), { a: 1 });
    await assertFails(getDocs(collection(admin(), 'accounts')));
  });

  it('rejects an owner and an admin read of a doc link', async () => {
    await seed(docLink, { uid: OWNER, sourceId: 's1' });
    await assertFails(getDoc(doc(owner(), docLink)));
    await assertFails(getDoc(doc(admin(), docLink)));
  });

  it.each([auditLogPath('x1'), accountPath(OWNER)])('rejects a false and a missing admin claim for %s', async (path) => {
    await seed(path, { a: 1 });
    await assertFails(getDoc(doc(admin(false), path)));
    await assertFails(getDoc(doc(other(), path)));
  });
});
