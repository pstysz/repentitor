import { describe, expect, test } from 'vitest';
import { NOW } from '../test-support.ts';
import { accountSchema, PUSH_TOKEN_CAP, PUSH_TOKEN_MAX } from './account.ts';

const onboarded = {
  timezone: 'Europe/Berlin',
  reminders: { on: true, time: '18:30', days: [1, 3, 5] },
  pushTokens: [],
};

const idsOf = (count: number, length: number) =>
  Array.from({ length: count }, (_, index) => `${'c'.padEnd(length - 2, 'x')}${String(index).padStart(2, '0')}`);

const full = {
  ...onboarded,
  uiLanguage: 'pl',
  pushTokens: ['token-a', 'token-b'],
  consents: { '2026-11_2026-10': { acceptedAt: NOW } },
};

describe('accountSchema', () => {
  test.each([
    ['a full account', full],
    ['an account without the optional fields', onboarded],
    ['the first minute', { ...onboarded, reminders: { on: true, time: '00:00', days: [7] } }],
    ['reminders off, the last minute and no days', { ...onboarded, reminders: { on: false, time: '23:59', days: [] } }],
    ['timezone UTC', { ...onboarded, timezone: 'UTC' }],
    ['a null consent time', { ...onboarded, consents: { v1_v2: { acceptedAt: null } } }],
    ['an object consent time', { ...onboarded, consents: { v1_v2: { acceptedAt: { seconds: 1, nanoseconds: 0 } } } }],
    ['reminders with a language and a next time', { ...onboarded, reminders: { ...onboarded.reminders, language: 'en', nextAt: NOW } }],
    ['a three-part timezone', { ...onboarded, timezone: 'America/Argentina/Buenos_Aires' }],
    ['a list at the cap with ids at the length cap', { ...onboarded, pushTokens: idsOf(PUSH_TOKEN_CAP, PUSH_TOKEN_MAX) }],
    ['an id of 16 emoji, which is 32 UTF-16 units', { ...onboarded, pushTokens: ['😀'.repeat(PUSH_TOKEN_MAX / 2)] }],
  ])('accepts %s', (_name, input) => {
    expect(accountSchema.parse(input)).toEqual(input);
  });

  test.each([
    ['an extra field', { ...full, extra: 1 }],
    ['an extra field in reminders', { ...full, reminders: { ...full.reminders, extra: 1 } }],
    ['an extra field in a consent', { ...full, consents: { v1_v2: { acceptedAt: NOW, extra: 1 } } }],
    ['an uppercase UI language', { ...full, uiLanguage: 'PL' }],
    ['an empty timezone', { ...full, timezone: '' }],
    ['an unknown timezone', { ...full, timezone: 'Mars/Olympus' }],
    ['a positive UTC offset', { ...full, timezone: '+01:00' }],
    ['a negative UTC offset', { ...full, timezone: '-05:00' }],
    ['reminders without on', { ...full, reminders: { time: '18:30', days: [1] } }],
    ['a string on', { ...full, reminders: { ...full.reminders, on: 'yes' } }],
    ['time 24:00', { ...full, reminders: { ...full.reminders, time: '24:00' } }],
    ['time 12:60', { ...full, reminders: { ...full.reminders, time: '12:60' } }],
    ['time 9:00', { ...full, reminders: { ...full.reminders, time: '9:00' } }],
    ['day 0', { ...full, reminders: { ...full.reminders, days: [0] } }],
    ['day 8', { ...full, reminders: { ...full.reminders, days: [8] } }],
    ['a fractional day', { ...full, reminders: { ...full.reminders, days: [1.5] } }],
    ['a repeated day', { ...full, reminders: { ...full.reminders, days: [2, 2] } }],
    ['a fractional next time', { ...full, reminders: { ...full.reminders, nextAt: 1.5 } }],
    ['a reminder language that is not a code', { ...full, reminders: { ...full.reminders, language: 'english' } }],
    ['a numeric push token', { ...full, pushTokens: [1] }],
    ['a list one over the cap', { ...onboarded, pushTokens: idsOf(PUSH_TOKEN_CAP + 1, 22) }],
    ['an id one unit over the length cap', { ...onboarded, pushTokens: [idsOf(1, PUSH_TOKEN_MAX + 1)[0]] }],
    ['an id of 17 emoji, which is 34 UTF-16 units', { ...onboarded, pushTokens: ['😀'.repeat(PUSH_TOKEN_MAX / 2 + 1)] }],
    ['a consent key without terms version', { ...full, consents: { v1: { acceptedAt: NOW } } }],
    ['a consent without its time', { ...full, consents: { v1_v2: {} } }],
  ])('rejects %s', (_name, input) => {
    expect(accountSchema.safeParse(input).success).toBe(false);
  });
});
