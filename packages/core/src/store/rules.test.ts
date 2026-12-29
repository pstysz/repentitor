import { describe, expect, test } from 'vitest';
import { MONTH_KEY } from './ids.ts';
import { ruleConstants } from './rules.ts';

const reportFields = [
  'key',
  'lessonId',
  'pageId',
  'kind',
  'targetId',
  'reason',
  'comment',
  'userAnswer',
  'verdict',
  'snapshot',
  'createdAt',
  'status',
];

describe('ruleConstants', () => {
  test('lists every field of each learner document', () => {
    expect(ruleConstants().fields).toEqual({
      progress: ['schemaVersion', 'updatedAt', 'items', 'exercises'],
      removed: ['schemaVersion', 'updatedAt', 'items', 'exercises'],
      words: ['schemaVersion', 'updatedAt', 'words', 'items', 'explanations'],
      statsMonth: ['schemaVersion', 'activeDays', 'days'],
      statsSummary: ['schemaVersion', 'at', 'streak', 'lastDay', 'due', 'hard', 'forecast'],
      reviewLog: ['schemaVersion', 'r'],
      account: ['uiLanguage', 'timezone', 'reminders', 'pushTokens', 'consents'],
      learner: ['displayName', 'nativeLanguage', 'level', 'interests', 'openReports', 'reportSeq', 'answeredReports', 'levelSuggestion'],
      report: [...reportFields, 'claudeVerdict', 'resolution', 'handling'],
    });
  });

  test('lists the learner fields, the required fields, the accepted schema versions and the CEFR levels', () => {
    expect(ruleConstants().lists).toEqual({
      'progress:learner': ['schemaVersion', 'updatedAt', 'items', 'exercises'],
      'progress:required': ['schemaVersion', 'updatedAt'],
      'removed:learner': ['schemaVersion', 'updatedAt', 'items', 'exercises'],
      'removed:required': ['schemaVersion', 'updatedAt'],
      'words:learner': ['schemaVersion', 'updatedAt', 'words', 'items'],
      'words:required': ['schemaVersion', 'updatedAt'],
      'statsMonth:learner': ['schemaVersion', 'activeDays', 'days'],
      'statsMonth:required': ['schemaVersion'],
      'statsSummary:learner': ['schemaVersion', 'at', 'streak', 'lastDay', 'due', 'hard', 'forecast'],
      'statsSummary:required': ['schemaVersion', 'at', 'streak', 'lastDay', 'due', 'hard'],
      'reviewLog:learner': ['schemaVersion', 'r'],
      'reviewLog:required': ['schemaVersion', 'r'],
      'account:learner': ['uiLanguage', 'timezone', 'reminders', 'pushTokens'],
      'account:required': ['timezone', 'reminders', 'pushTokens'],
      'learner:learner': ['displayName', 'nativeLanguage', 'level', 'interests', 'openReports', 'reportSeq'],
      'learner:required': ['displayName', 'nativeLanguage', 'level', 'interests', 'openReports', 'reportSeq'],
      'report:learner': reportFields,
      'report:required': ['key', 'kind', 'targetId', 'reason', 'comment', 'userAnswer', 'verdict', 'snapshot', 'createdAt', 'status'],
      schemaVersions: [1],
      cefrLevels: ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'],
    });
  });

  test('holds the open report cap, the report text caps, the push id caps and the learner profile caps as scalars', () => {
    expect(ruleConstants().scalars).toEqual({
      pushTokenCap: 20,
      pushTokenMax: 32,
      openReportCap: 30,
      nativeLanguageMax: 35,
      interestCap: 20,
      interestMax: 50,
      'reportMax.key': 64,
      'reportMax.lessonId': 16,
      'reportMax.pageId': 16,
      'reportMax.kind': 16,
      'reportMax.targetId': 32,
      'reportMax.reason': 32,
      'reportMax.comment': 1000,
      'reportMax.userAnswer': 500,
      'reportMax.verdict': 8,
    });
  });

  test('holds the source of the month key as a pattern', () => {
    expect(ruleConstants().patterns).toEqual({ monthKey: MONTH_KEY.source });
  });
});
