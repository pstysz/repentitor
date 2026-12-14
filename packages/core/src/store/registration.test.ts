import { describe, expect, test } from 'vitest';
import { configRefusal, REGISTRATION_REFUSALS, registrationRefusal, usageRefusal } from './registration.ts';
import type { PlatformUsage } from './usage.ts';

const limits = { registrationClose: 32, accountCap: 5 };

const open = { serviceState: 'normal', switches: { registration: 'open' }, limits: { ...limits, monthCost: 40 } };

const berlinFirstOfDecember = Date.parse('2026-12-01T00:30+01:00');
const berlinFirstOfJanuary = Date.parse('2027-01-01T00:30+01:00');
const berlinNoon = Date.parse('2026-12-10T12:00+01:00');

const usageOf = (current: Partial<PlatformUsage['current']>): PlatformUsage => ({
  current: { month: '2026-11', cost: 0, reservations: {}, ...current },
});

describe('REGISTRATION_REFUSALS', () => {
  test('lists the refusals in their order', () => {
    expect(REGISTRATION_REFUSALS).toEqual(['switch', 'serviceState', 'close', 'cap']);
  });
});

describe('configRefusal', () => {
  test('returns the two limits of an open config', () => {
    expect(configRefusal(open)).toEqual(limits);
  });

  test('needs no model settings beyond the two limits', () => {
    expect(configRefusal({ switches: { registration: 'open' }, limits })).toEqual(limits);
  });

  test.each([
    ['a missing document', undefined, 'switch'],
    ['an empty config', {}, 'switch'],
    ['empty switches', { switches: {} }, 'switch'],
    ['registration closed', { ...open, switches: { registration: 'closed' } }, 'switch'],
    ['maintenance', { ...open, serviceState: 'maintenance' }, 'serviceState'],
    ['a hard stop', { ...open, serviceState: 'hardStop' }, 'serviceState'],
    ['an unknown service state', { ...open, serviceState: 'open' }, 'serviceState'],
    ['a null document', null, 'serviceState'],
    ['an unknown registration value', { ...open, switches: { registration: 'yes' } }, 'serviceState'],
  ])('refuses %s with %s', (_name, input, refusal) => {
    expect(configRefusal(input)).toBe(refusal);
  });

  test('a closed switch comes before a service state refusal', () => {
    expect(configRefusal({ serviceState: 'hardStop', switches: { registration: 'closed' } })).toBe('switch');
    expect(configRefusal({ serviceState: 'maintenance', switches: { registration: 'closed' } })).toBe('switch');
  });

  test('a service state refusal comes before missing limits', () => {
    expect(configRefusal({ serviceState: 'maintenance', switches: { registration: 'open' } })).toBe('serviceState');
  });

  test.each([
    ['no limits', {}],
    ['empty limits', { limits: {} }],
    ['no registration close', { limits: { accountCap: 5 } }],
    ['no account cap', { limits: { registrationClose: 32 } }],
    ['a zero registration close', { limits: { registrationClose: 0, accountCap: 5 } }],
    ['a zero account cap', { limits: { registrationClose: 32, accountCap: 0 } }],
    ['a fractional account cap', { limits: { registrationClose: 32, accountCap: 1.5 } }],
    ['a text registration close', { limits: { registrationClose: 'x', accountCap: 5 } }],
  ])('refuses with close for %s', (_name, extra) => {
    expect(configRefusal({ switches: { registration: 'open' }, ...extra })).toBe('close');
  });
});

describe('usageRefusal', () => {
  test('admits when platform usage is absent', () => {
    expect(usageRefusal(undefined, limits, berlinNoon)).toBeUndefined();
  });

  test('a cost just below the close passes and a cost at the close refuses', () => {
    const now = Date.parse('2026-11-20T12:00+01:00');
    expect(usageRefusal(usageOf({ cost: 31.99 }), limits, now)).toBeUndefined();
    expect(usageRefusal(usageOf({ cost: 32 }), limits, now)).toBe('close');
    expect(usageRefusal(usageOf({ cost: 32.01 }), limits, now)).toBe('close');
  });

  test('a cost of another month counts as 0', () => {
    expect(usageRefusal(usageOf({ month: '2026-11', cost: 40 }), limits, berlinFirstOfDecember)).toBe('close');
    expect(usageRefusal(usageOf({ month: '2026-11', cost: 40 }), limits, berlinFirstOfJanuary)).toBeUndefined();
    expect(usageRefusal(usageOf({ month: '2026-12', cost: 40 }), limits, berlinFirstOfDecember)).toBeUndefined();
  });

  test('open reservations never count', () => {
    const reservations = { r1: { maxCost: 50, at: berlinNoon, batch: true } };
    expect(usageRefusal(usageOf({ month: '2026-12', cost: 1, reservations }), limits, berlinNoon)).toBeUndefined();
  });

  test('admin cost never counts', () => {
    expect(usageRefusal(usageOf({ month: '2026-12', cost: 1, adminCost: 50 }), limits, berlinNoon)).toBeUndefined();
  });

  test('one sign-up below the cap passes and the cap refuses', () => {
    const day = '2026-12-10';
    expect(usageRefusal(usageOf({ month: '2026-12', signUps: { [day]: 4 } }), limits, berlinNoon)).toBeUndefined();
    expect(usageRefusal(usageOf({ month: '2026-12', signUps: { [day]: 5 } }), limits, berlinNoon)).toBe('cap');
    expect(usageRefusal(usageOf({ month: '2026-12', signUps: { [day]: 6 } }), limits, berlinNoon)).toBe('cap');
  });

  test('the cap reads only the UTC day of now', () => {
    const signUps = { '2026-12-01': 5, '2026-11-29': 5 };
    expect(usageRefusal(usageOf({ month: '2026-11', signUps }), limits, berlinFirstOfDecember)).toBeUndefined();
    expect(usageRefusal(usageOf({ month: '2026-11', signUps: { '2026-11-30': 5 } }), limits, berlinFirstOfDecember)).toBe('cap');
  });

  test('the close comes before the cap', () => {
    expect(usageRefusal(usageOf({ month: '2026-12', cost: 32, signUps: { '2026-12-10': 5 } }), limits, berlinNoon)).toBe('close');
  });
});

describe('registrationRefusal', () => {
  const usage = usageOf({ month: '2026-12', cost: 1 });

  test('admits an open config with room left', () => {
    expect(registrationRefusal(open, usage, berlinNoon)).toBeUndefined();
  });

  test('admits when platform usage is absent', () => {
    expect(registrationRefusal(open, undefined, berlinNoon)).toBeUndefined();
  });

  test('a config refusal wins over the usage refusal', () => {
    expect(registrationRefusal({ ...open, switches: { registration: 'closed' } }, usageOf({ month: '2026-12', cost: 99 }), berlinNoon)).toBe(
      'switch',
    );
  });

  test.each([
    ['the close', usageOf({ month: '2026-12', cost: 32 }), 'close'],
    ['the cap', usageOf({ month: '2026-12', signUps: { '2026-12-10': 5 } }), 'cap'],
    ['platform usage that fails the schema', { current: { month: '2026-12', cost: -1, reservations: {} } }, 'close'],
  ])('refuses by %s', (_name, input, refusal) => {
    expect(registrationRefusal(open, input, berlinNoon)).toBe(refusal);
  });
});
