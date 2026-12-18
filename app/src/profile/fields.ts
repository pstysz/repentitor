import type { Account } from '@repentitor/core/store/account';
import { INTEREST_CAP, INTEREST_MAX, type Learner } from '@repentitor/core/store/learner';
import type { Level, ProfileFields, Reminders } from './port.ts';

export const MIN_AGE = 16;

export const LEVELS: readonly Level[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

export const DEFAULT_REMINDERS: Reminders = { on: false, time: '19:00', days: [1, 2, 3, 4, 5, 6, 7] };

export function firstWord(name: string | null): string {
  return name?.trim().split(/\s+/)[0] ?? '';
}

export function parseInterests(text: string): string[] {
  const items = text
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');
  return [...new Set(items)];
}

export function interestsProblem(interests: readonly string[]): 'count' | 'length' | null {
  if (interests.length > INTEREST_CAP) return 'count';
  return interests.some((item) => item.length > INTEREST_MAX) ? 'length' : null;
}

export function cleanName(text: string): string | null {
  const name = text.trim();
  return name === '' ? null : name;
}

export function newAccount(uiLanguage: string, browser: string, timeZone: string): Account {
  return {
    ...(uiLanguage === browser ? {} : { uiLanguage }),
    timezone: timeZone,
    reminders: DEFAULT_REMINDERS,
    pushTokens: [],
  };
}

export function newLearner(fields: ProfileFields): Learner {
  const { displayName, nativeLanguage, level, interests } = fields;
  return { displayName, nativeLanguage, level, interests, openReports: 0, reportSeq: 0 };
}

export function changedFields(before: ProfileFields, after: ProfileFields): Partial<ProfileFields> {
  const changed: Partial<ProfileFields> = {};
  if (before.displayName !== after.displayName) changed.displayName = after.displayName;
  if (before.nativeLanguage !== after.nativeLanguage) changed.nativeLanguage = after.nativeLanguage;
  if (before.level !== after.level) changed.level = after.level;
  if (JSON.stringify(before.interests) !== JSON.stringify(after.interests)) changed.interests = after.interests;
  return changed;
}
