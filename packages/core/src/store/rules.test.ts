import { describe, expect, test } from 'vitest';
import { ruleConstants } from './rules.ts';

describe('ruleConstants', () => {
  test('lists every field of each learner document', () => {
    expect(ruleConstants().fields).toEqual({
      progress: ['schemaVersion', 'updatedAt', 'items', 'exercises'],
      words: ['schemaVersion', 'updatedAt', 'words', 'items', 'explanations'],
      statsMonth: ['schemaVersion', 'activeDays', 'days'],
      statsSummary: ['schemaVersion', 'at', 'streak', 'lastDay', 'due', 'hard'],
      reviewLog: ['schemaVersion', 'r'],
    });
  });

  test('lists the learner fields, the required fields and the accepted schema versions', () => {
    expect(ruleConstants().lists).toEqual({
      'progress:learner': ['schemaVersion', 'updatedAt', 'items', 'exercises'],
      'progress:required': ['schemaVersion', 'updatedAt'],
      'words:learner': ['schemaVersion', 'updatedAt', 'words', 'items'],
      'words:required': ['schemaVersion', 'updatedAt'],
      'statsMonth:learner': ['schemaVersion', 'activeDays', 'days'],
      'statsMonth:required': ['schemaVersion'],
      'statsSummary:learner': ['schemaVersion', 'at', 'streak', 'lastDay', 'due', 'hard'],
      'statsSummary:required': ['schemaVersion', 'at', 'streak', 'lastDay', 'due', 'hard'],
      'reviewLog:learner': ['schemaVersion', 'r'],
      'reviewLog:required': ['schemaVersion', 'r'],
      schemaVersions: [1],
    });
  });
});
