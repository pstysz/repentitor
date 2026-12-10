import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, Timestamp, updateDoc, where } from 'firebase/firestore';
import { describe, it } from 'vitest';
import {
  adminReportPath,
  auditLogPath,
  docLinkPath,
  grantPath,
  learnerPath,
  lessonPath,
  platformConfigPath,
  platformDayPath,
  platformHealthPath,
  platformUsageMonthPath,
  platformUsagePath,
  sourcePath,
  syncFailurePath,
  usageMonthPath,
  usagePath,
} from '../../packages/core/src/store/paths.ts';
import { NOW } from '../../packages/core/src/test-support.ts';
import { OWNER, rulesEnv } from './env.ts';

const { owner, other, anonymous, admin, seed } = rulesEnv();

const source = sourcePath(OWNER, 's1');
const lesson = lessonPath(OWNER, 'L01');
const usage = usagePath(OWNER);
const usageMonth = usageMonthPath(OWNER, '2026-11');

const functionOnly = [
  source,
  lesson,
  docLinkPath('0123456789abcdef'.repeat(4)),
  usage,
  usageMonth,
  platformConfigPath(),
  platformUsagePath(),
  platformUsageMonthPath('2026-11'),
  platformDayPath('2026-11-18'),
  platformHealthPath(),
  adminReportPath(OWNER, 'r1'),
  syncFailurePath(OWNER),
  grantPath(OWNER),
  auditLogPath('x1'),
];

describe('function-only rules', () => {
  it.each(functionOnly)('rejects an owner and an admin write of %s', async (path) => {
    await assertFails(setDoc(doc(owner(), path), { a: 1 }));
    await assertFails(setDoc(doc(admin(), path), { a: 1 }));
  });

  it.each(functionOnly)('rejects an owner and an admin update and delete of an existing %s', async (path) => {
    await seed(path, { a: 1 });
    await assertFails(setDoc(doc(owner(), path), { a: 2 }));
    await assertFails(deleteDoc(doc(owner(), path)));
    await assertFails(setDoc(doc(admin(), path), { a: 2 }));
    await assertFails(deleteDoc(doc(admin(), path)));
  });

  it.each([source, lesson, usage])('lets the owner get %s', async (path) => {
    await seed(path, { a: 1 });
    await assertSucceeds(getDoc(doc(owner(), path)));
  });

  it.each([source, lesson, usage])('rejects another account get of %s', async (path) => {
    await seed(path, { a: 1 });
    await assertFails(getDoc(doc(other(), path)));
  });

  it('lets the owner list lessons changed since a time', async () => {
    await seed(lesson, { updatedAt: Timestamp.fromMillis(NOW) });
    await seed(lessonPath(OWNER, 'L02'), { updatedAt: Timestamp.fromMillis(NOW - 1000) });
    const changed = query(collection(owner(), `${learnerPath(OWNER)}/lessons`), where('updatedAt', '>', Timestamp.fromMillis(NOW - 500)));
    await assertSucceeds(getDocs(changed));
  });

  it('rejects another account list of lessons', async () => {
    await seed(lesson, { updatedAt: Timestamp.fromMillis(NOW) });
    await assertFails(getDocs(collection(other(), `${learnerPath(OWNER)}/lessons`)));
  });

  it('rejects another account list of sources', async () => {
    await seed(source, { a: 1 });
    await assertFails(getDocs(collection(other(), `${learnerPath(OWNER)}/sources`)));
  });

  it('rejects an owner read of usage months', async () => {
    await seed(usageMonth, { a: 1 });
    await assertFails(getDoc(doc(owner(), usageMonth)));
    await assertFails(getDocs(collection(owner(), `${usage}/months`)));
  });

  it('rejects an owner, another account and an admin read of the grant', async () => {
    await seed(grantPath(OWNER), { token: 'ciphertext' });
    await assertFails(getDoc(doc(owner(), grantPath(OWNER))));
    await assertFails(getDoc(doc(other(), grantPath(OWNER))));
    await assertFails(getDoc(doc(admin(), grantPath(OWNER))));
  });

  it('rejects an admin update of levelSuggestion', async () => {
    const profile = { displayName: 'Ada', nativeLanguage: 'pl', level: 'B1', interests: [], openReports: 0, reportSeq: 0 };
    await seed(learnerPath(OWNER), { ...profile, levelSuggestion: { level: 'B2', reason: 'r', at: 1 } });
    await assertFails(updateDoc(doc(admin(), learnerPath(OWNER)), 'levelSuggestion', { level: 'C1', reason: 'r', at: 2 }));
  });

  it('lets a signed-in account without a learner document read platform config', async () => {
    await seed(platformConfigPath(), { serviceState: 'open' });
    await assertSucceeds(getDoc(doc(other(), platformConfigPath())));
  });

  it('rejects an anonymous read of platform config', async () => {
    await seed(platformConfigPath(), { serviceState: 'open' });
    await assertFails(getDoc(doc(anonymous(), platformConfigPath())));
  });
});
