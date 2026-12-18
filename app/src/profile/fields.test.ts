import { accountSchema } from '@repentitor/core/store/account';
import { LANGUAGE_CODE } from '@repentitor/core/store/ids';
import { learnerSchema } from '@repentitor/core/store/learner';
import { expect, test } from 'vitest';
import { presentProfile } from '../test-profile.ts';
import { changedFields, cleanName, firstWord, interestsProblem, newAccount, newLearner, parseInterests } from './fields.ts';
import { defaultNativeLanguage, languageOptions, NATIVE_LANGUAGES } from './languages.ts';

const BERLIN = 'Europe/Berlin';

test('parseInterests splits, trims and drops empties and duplicates', () => {
  expect(parseInterests(' travel, , travel ,music ')).toEqual(['travel', 'music']);
  expect(parseInterests('')).toEqual([]);
});

test.each([
  {
    name: '20 items of 50 units',
    interests: Array.from({ length: 20 }, (_, index) => `${String(index).padStart(2, '0')}${'x'.repeat(48)}`),
    problem: null,
  },
  { name: 'one item of 25 emoji', interests: ['😀'.repeat(25)], problem: null },
  { name: '21 items', interests: Array.from({ length: 21 }, (_, index) => `item ${index}`), problem: 'count' },
  { name: 'one item of 51 units', interests: ['x'.repeat(51)], problem: 'length' },
  { name: 'one item of 26 emoji', interests: ['😀'.repeat(26)], problem: 'length' },
] as const)('interestsProblem reports $problem for $name like the core schema', ({ interests, problem }) => {
  expect(interestsProblem(interests)).toBe(problem);
  expect(learnerSchema.shape.interests.safeParse(interests).success).toBe(problem === null);
});

test('firstWord returns the first word of a name', () => {
  expect(firstWord('Ada Lovelace')).toBe('Ada');
  expect(firstWord(null)).toBe('');
  expect(firstWord('  ')).toBe('');
});

test('cleanName trims and maps an empty name to null', () => {
  expect(cleanName('   ')).toBeNull();
  expect(cleanName(' Ada ')).toBe('Ada');
});

test('newAccount leaves out uiLanguage when it equals the browser language', () => {
  const account = newAccount('en', 'en', BERLIN);
  expect('uiLanguage' in account).toBe(false);
  expect(accountSchema.parse(account)).toEqual(account);
  expect(newAccount('pl', 'en', BERLIN).uiLanguage).toBe('pl');
});

test('newAccount starts with reminders off and no push tokens', () => {
  expect(newAccount('en', 'en', BERLIN)).toMatchObject({
    timezone: BERLIN,
    reminders: { on: false, time: '19:00', days: [1, 2, 3, 4, 5, 6, 7] },
    pushTokens: [],
  });
});

test('newLearner passes the learner schema with both counters at 0', () => {
  const learner = newLearner(presentProfile);
  expect(learnerSchema.parse(learner)).toEqual(learner);
  expect(learner).toMatchObject({ openReports: 0, reportSeq: 0 });
});

test('changedFields lists only the changed fields', () => {
  expect(changedFields(presentProfile, { ...presentProfile })).toEqual({});
  expect(changedFields(presentProfile, { ...presentProfile, level: 'B2', interests: ['travel'] })).toEqual({ level: 'B2' });
  expect(changedFields(presentProfile, { ...presentProfile, interests: ['music'] })).toEqual({ interests: ['music'] });
});

test('defaultNativeLanguage matches a browser tag against the list', () => {
  expect(defaultNativeLanguage(['pl-PL'])).toBe('pl');
  expect(defaultNativeLanguage(['pt-BR'])).toBe('pt-BR');
  expect(defaultNativeLanguage(['zh-CN'])).toBeUndefined();
});

test('languageOptions holds every listed code and adds a current one outside the list', () => {
  const codes = languageOptions('en', 'gsw').map((option) => option.code);
  expect(codes).toContain('gsw');
  for (const code of NATIVE_LANGUAGES) expect(codes).toContain(code);
});

test('languageOptions falls back to the code when the tag has no display name', () => {
  expect(() => new Intl.DisplayNames(['en'], { type: 'language' }).of('de-1996-1996')).toThrow(RangeError);
  expect(languageOptions('en', 'de-1996-1996')).toContainEqual({ code: 'de-1996-1996', name: 'de-1996-1996' });
});

test('every listed language code is a valid language code', () => {
  for (const code of NATIVE_LANGUAGES) expect(code).toMatch(LANGUAGE_CODE);
});
