import { describe, expect, test } from 'vitest';
import { cefrLevel, learnerSchema, levelSuggestionDocSchema } from './learner.ts';

const onboarded = {
  displayName: 'Ada',
  nativeLanguage: 'pl',
  level: 'B1',
  interests: ['travel', 'music'],
  openReports: 0,
  reportSeq: 0,
};

const full = { ...onboarded, openReports: 2, reportSeq: 5, levelSuggestion: { level: 'B2', reason: 'r', at: 1 } };

describe('learnerSchema', () => {
  test.each([
    ['a full learner', full],
    ['a learner without the optional fields', onboarded],
    ['as many open reports as reports', { ...onboarded, openReports: 1, reportSeq: 1 }],
    ['answered reports', { ...onboarded, answeredReports: 3 }],
  ])('accepts %s', (_name, input) => {
    expect(learnerSchema.parse(input)).toEqual(input);
  });

  test('answeredReports is written by a function', () => {
    expect(learnerSchema.shape.answeredReports.meta()).toEqual({ writer: 'function' });
  });

  test('accepts a level suggestion', () => {
    const input = { ...onboarded, levelSuggestion: { level: 'B2', reason: 'r', at: 1 } };
    expect(learnerSchema.parse(input)).toEqual(input);
  });

  test('the level and suggestion schemas carry no writer tag', () => {
    expect(cefrLevel.meta()).toBeUndefined();
    expect(levelSuggestionDocSchema.meta()).toBeUndefined();
  });

  test('accepts a native language with a region', () => {
    expect(learnerSchema.safeParse({ ...onboarded, nativeLanguage: 'pt-BR' }).success).toBe(true);
  });

  test.each(['A1', 'A2', 'B1', 'B2', 'C1', 'C2'])('accepts level %s', (level) => {
    expect(learnerSchema.safeParse({ ...onboarded, level }).success).toBe(true);
  });

  test.each([
    ['an extra field', { ...full, extra: 1 }],
    ['a missing display name', { ...onboarded, displayName: undefined }],
    ['a native language with an underscore', { ...full, nativeLanguage: 'pt_BR' }],
    ['level C3', { ...full, level: 'C3' }],
    ['a numeric interest', { ...full, interests: [1] }],
    ['negative open reports', { ...full, openReports: -1 }],
    ['a fractional report sequence', { ...full, reportSeq: 1.5 }],
    ['more open reports than reports', { ...onboarded, openReports: 2, reportSeq: 1 }],
    ['negative answered reports', { ...onboarded, answeredReports: -1 }],
    ['fractional answered reports', { ...onboarded, answeredReports: 1.5 }],
    ['a level suggestion with level B3', { ...onboarded, levelSuggestion: { level: 'B3', reason: 'r', at: 1 } }],
    ['a level suggestion without at', { ...onboarded, levelSuggestion: { level: 'B2', reason: 'r' } }],
    ['a level suggestion without reason', { ...onboarded, levelSuggestion: { level: 'B2', at: 1 } }],
    ['a level suggestion with an extra key', { ...onboarded, levelSuggestion: { level: 'B2', reason: 'r', at: 1, extra: 1 } }],
  ])('rejects %s', (_name, input) => {
    expect(learnerSchema.safeParse(input).success).toBe(false);
  });
});
