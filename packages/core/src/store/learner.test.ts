import { describe, expect, test } from 'vitest';
import { cefrLevel, INTEREST_CAP, INTEREST_MAX, learnerSchema, levelSuggestionDocSchema, profileOf } from './learner.ts';

const onboarded = {
  displayName: 'Ada',
  nativeLanguage: 'pl',
  level: 'B1',
  interests: ['travel', 'music'],
  openReports: 0,
  reportSeq: 0,
};

const tagBase = `pl${'-abcdefgh'.repeat(3)}`;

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

  test.each([
    ['a native language at the cap', { ...onboarded, nativeLanguage: `${tagBase}-abcde` }],
    ['interests at the count cap', { ...onboarded, interests: Array.from({ length: INTEREST_CAP }, () => 'x'.repeat(INTEREST_MAX)) }],
    ['an interest of emoji at the cap', { ...onboarded, interests: ['😀'.repeat(INTEREST_MAX / 2)] }],
  ])('accepts %s', (_name, input) => {
    expect(learnerSchema.safeParse(input).success).toBe(true);
  });

  test.each([
    ['a native language over the cap', { ...onboarded, nativeLanguage: `${tagBase}-abcdef` }],
    ['interests over the count cap', { ...onboarded, interests: Array.from({ length: INTEREST_CAP + 1 }, () => 'x') }],
    ['an interest over the cap', { ...onboarded, interests: ['x'.repeat(INTEREST_MAX + 1)] }],
    ['an interest of emoji over the cap', { ...onboarded, interests: ['😀'.repeat(INTEREST_MAX / 2 + 1)] }],
  ])('rejects %s', (_name, input) => {
    expect(learnerSchema.safeParse(input).success).toBe(false);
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

describe('profileOf', () => {
  test('returns the native language and the level of a valid document', () => {
    expect(profileOf(full)).toEqual({ nativeLanguage: 'pl', level: 'B1' });
  });

  test.each([
    ['no document', undefined],
    ['level C3', { ...onboarded, level: 'C3' }],
    ['a long text level', { ...onboarded, level: 'x'.repeat(5000) }],
    ['a non-string native language', { ...onboarded, nativeLanguage: 1 }],
    ['a native language over the cap', { ...onboarded, nativeLanguage: `${tagBase}-abcdef` }],
  ])('returns undefined for %s', (_name, input) => {
    expect(profileOf(input)).toBeUndefined();
  });
});
