import { describe, expect, test } from 'vitest';
import {
  accountPath,
  adminReportPath,
  auditLogPath,
  docLinkPath,
  learnerPath,
  lessonPath,
  platformConfigPath,
  platformDayPath,
  platformUsageMonthPath,
  platformUsagePath,
  progressPath,
  reportPath,
  reviewLogPath,
  sourcePath,
  statsMonthPath,
  statsSummaryPath,
  syncFailurePath,
  usageMonthPath,
  usagePath,
  wordPagePath,
} from './paths.ts';

const hash = 'ab'.repeat(32);

describe('paths', () => {
  test.each([
    [accountPath('u1'), 'accounts/u1'],
    [learnerPath('u1'), 'learners/u1'],
    [sourcePath('u1', 's1'), 'learners/u1/sources/s1'],
    [lessonPath('u1', 'L01'), 'learners/u1/lessons/L01'],
    [progressPath('u1', 'H12'), 'learners/u1/progress/H12'],
    [wordPagePath('u1', '2026-11'), 'learners/u1/words/2026-11'],
    [wordPagePath('u1', '2026-11-2'), 'learners/u1/words/2026-11-2'],
    [statsMonthPath('u1', '2026-11'), 'learners/u1/stats/2026-11'],
    [statsSummaryPath('u1'), 'learners/u1/stats/summary'],
    [reviewLogPath('u1', '2026-11-18'), 'learners/u1/reviewLog/2026-11-18'],
    [reviewLogPath('u1', '2024-02-29'), 'learners/u1/reviewLog/2024-02-29'],
    [platformDayPath('2024-02-29'), 'platform/stats/days/2024-02-29'],
    [reportPath('u1', 7), 'learners/u1/reports/r7'],
    [docLinkPath(hash), `docLinks/${hash}`],
    [usagePath('u1'), 'usage/u1'],
    [usageMonthPath('u1', '2026-10'), 'usage/u1/months/2026-10'],
    [platformConfigPath(), 'platform/config'],
    [platformUsagePath(), 'platform/usage'],
    [platformUsageMonthPath('2026-10'), 'platform/usage/months/2026-10'],
    [platformDayPath('2026-11-17'), 'platform/stats/days/2026-11-17'],
    [adminReportPath('u1', 'r3'), 'platform/admin/reports/u1_r3'],
    [syncFailurePath('u1'), 'platform/admin/syncFailures/u1'],
    [auditLogPath('a1'), 'auditLog/a1'],
    [auditLogPath('a.b__'), 'auditLog/a.b__'],
  ])('builds %s', (built, path) => {
    expect(built).toBe(path);
  });

  test.each([
    ['accountPath with an empty uid', () => accountPath(''), ': not a document id'],
    ['learnerPath with a slash in the uid', () => learnerPath('u/1'), 'u/1: not a document id'],
    ['learnerPath with uid .', () => learnerPath('.'), '.: not a document id'],
    ['accountPath with uid ..', () => accountPath('..'), '..: not a document id'],
    ['auditLogPath with a reserved id', () => auditLogPath('__name__'), '__name__: not a document id'],
    ['sourcePath with an empty source id', () => sourcePath('u1', ''), ': not a document id'],
    ['lessonPath with a lowercase lesson id', () => lessonPath('u1', 'l01'), 'l01: not a lesson id'],
    ['progressPath with an empty uid', () => progressPath('', 'L01'), ': not a document id'],
    ['wordPagePath with page 1', () => wordPagePath('u1', '2026-11-1'), '2026-11-1: not a page id'],
    ['statsMonthPath with month 13', () => statsMonthPath('u1', '2026-13'), '2026-13: not a month key'],
    ['statsSummaryPath with a slash in the uid', () => statsSummaryPath('a/b'), 'a/b: not a document id'],
    ['reviewLogPath with day 32', () => reviewLogPath('u1', '2026-11-32'), '2026-11-32: not a day key'],
    ['reviewLogPath with February 31', () => reviewLogPath('u1', '2026-02-31'), '2026-02-31: not a day key'],
    ['reviewLogPath with February 29 of a common year', () => reviewLogPath('u1', '2025-02-29'), '2025-02-29: not a day key'],
    ['platformDayPath with February 31', () => platformDayPath('2026-02-31'), '2026-02-31: not a day key'],
    ['platformDayPath with February 29 of a common year', () => platformDayPath('2025-02-29'), '2025-02-29: not a day key'],
    ['reportPath with sequence 0', () => reportPath('u1', 0), 'r0: not a report id'],
    ['reportPath with a fractional sequence', () => reportPath('u1', 1.5), 'r1.5: not a report id'],
    ['docLinkPath with an uppercase hash', () => docLinkPath(hash.toUpperCase()), `${hash.toUpperCase()}: not a doc link key`],
    ['usagePath with an empty uid', () => usagePath(''), ': not a document id'],
    ['usageMonthPath with a day key', () => usageMonthPath('u1', '2026-10-01'), '2026-10-01: not a month key'],
    ['platformUsageMonthPath with month 00', () => platformUsageMonthPath('2026-00'), '2026-00: not a month key'],
    ['platformDayPath with a month key', () => platformDayPath('2026-11'), '2026-11: not a day key'],
    ['adminReportPath with a bare number', () => adminReportPath('u1', '3'), '3: not a report id'],
    ['adminReportPath with a slash in the uid', () => adminReportPath('u/1', 'r3'), 'u/1: not a document id'],
    ['syncFailurePath with an empty uid', () => syncFailurePath(''), ': not a document id'],
    ['auditLogPath with a slash in the id', () => auditLogPath('a/1'), 'a/1: not a document id'],
  ])('rejects %s', (_name, build, message) => {
    expect(build).toThrow(message);
  });
});
