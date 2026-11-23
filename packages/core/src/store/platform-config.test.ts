import { describe, expect, test } from 'vitest';
import { admitsSignUp, platformConfigSchema, REGISTRATION_CLOSED } from './platform-config.ts';

const open = { switches: { registration: 'open' } };

describe('REGISTRATION_CLOSED', () => {
  test('is the refusal message', () => {
    expect(REGISTRATION_CLOSED).toBe('REGISTRATION_CLOSED');
  });
});

describe('platformConfigSchema', () => {
  test.each([
    ['an empty config', {}],
    ['maintenance', { serviceState: 'maintenance' }],
    ['registration closed', { switches: { registration: 'closed' } }],
  ])('accepts %s', (_name, input) => {
    expect(platformConfigSchema.parse(input)).toEqual(input);
  });

  test('accepts an extra limits field and drops it', () => {
    expect(platformConfigSchema.parse({ ...open, limits: {} })).toEqual(open);
  });

  test.each([
    ['an unknown service state', { serviceState: 'open' }],
    ['a boolean registration switch', { switches: { registration: true } }],
    ['a string switches field', { switches: 'open' }],
  ])('rejects %s', (_name, input) => {
    expect(platformConfigSchema.safeParse(input).success).toBe(false);
  });
});

describe('admitsSignUp', () => {
  test.each([
    ['registration open', open],
    ['registration open and the service normal', { ...open, serviceState: 'normal' }],
    ['registration open with an extra models field', { ...open, models: {} }],
  ])('admits %s', (_name, input) => {
    expect(admitsSignUp(input)).toBe(true);
  });

  test.each([
    ['a missing document', undefined],
    ['a null document', null],
    ['an empty config', {}],
    ['empty switches', { switches: {} }],
    ['registration closed', { switches: { registration: 'closed' } }],
    ['maintenance', { ...open, serviceState: 'maintenance' }],
    ['a hard stop', { ...open, serviceState: 'hardStop' }],
    ['an unknown service state', { ...open, serviceState: 'open' }],
    ['an unknown registration value', { switches: { registration: 'yes' } }],
  ])('refuses %s', (_name, input) => {
    expect(admitsSignUp(input)).toBe(false);
  });
});
