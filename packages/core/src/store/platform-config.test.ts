import { describe, expect, test } from 'vitest';
import { admitsSignUp, modelSettingsOf, platformConfigSchema, REGISTRATION_CLOSED, serviceStateOf, TASK_CLASSES } from './platform-config.ts';

const open = { switches: { registration: 'open' } };

const taskClass = { model: 'claude-sonnet-4-5', effort: 'medium', maxTokens: 1024 };

const fullSettings = {
  prices: {
    'claude-sonnet-4-5': { input: 3, output: 15, cacheWrite5m: 3.75, cacheRead: 0.3, promptTokenLimit: 200000 },
    'claude-haiku-4-5': { input: 1, output: 5, cacheWrite5m: 1.25, cacheRead: 0.1 },
  },
  batchFactor: 0.5,
  limits: {
    dailyRequests: 200,
    monthCost: 20,
    burstPerMinute: 10,
    weekOneCost: 5,
    weekOneDays: 7,
    learnerShare: 40,
    callTimeoutMs: 30000,
  },
  taskClasses: Object.fromEntries(TASK_CLASSES.map((name) => [name, taskClass])),
};

const without = (key: string) => {
  const { [key]: _removed, ...rest } = fullSettings as Record<string, unknown>;
  return rest;
};

const withTaskClass = (change: object) => ({
  ...fullSettings,
  taskClasses: { ...fullSettings.taskClasses, hint: { ...taskClass, ...change } },
});

describe('TASK_CLASSES', () => {
  test('lists the six task classes', () => {
    expect(TASK_CLASSES).toEqual(['hint', 'check', 'explain', 'word', 'sentences', 'level']);
  });
});

describe('model settings in the platform config', () => {
  test('a config with every new field gives normal', () => {
    const config = { serviceState: 'normal', ...open, ...fullSettings };
    expect(serviceStateOf(config)).toBe('normal');
    expect(admitsSignUp(config)).toBe(true);
  });

  test('an invalid model settings group still gives normal', () => {
    expect(serviceStateOf({ serviceState: 'normal', limits: {}, prices: 'x' })).toBe('normal');
  });
});

describe('modelSettingsOf', () => {
  test('returns the settings of a full config', () => {
    expect(modelSettingsOf({ serviceState: 'normal', ...open, ...fullSettings })).toEqual(fullSettings);
  });

  test('accepts the documented learner share of 40 USD a month', () => {
    expect(modelSettingsOf(fullSettings).limits.learnerShare).toBe(40);
  });

  test.each([
    ['missing prices', without('prices')],
    ['missing batchFactor', without('batchFactor')],
    ['missing limits', without('limits')],
    ['missing taskClasses', without('taskClasses')],
    ['a missing task class', { ...fullSettings, taskClasses: { hint: taskClass } }],
    [
      'a negative price',
      {
        ...fullSettings,
        prices: { x: { ...fullSettings.prices['claude-haiku-4-5'], input: -1 } },
      },
    ],
    ['effort max', withTaskClass({ effort: 'max' })],
    ['maxTokens 0', withTaskClass({ maxTokens: 0 })],
    ['a fractional daily request limit', { ...fullSettings, limits: { ...fullSettings.limits, dailyRequests: 1.5 } }],
    ['an undefined document', undefined],
  ])('throws on %s', (_name, input) => {
    expect(() => modelSettingsOf(input)).toThrow('platform/config has no model settings');
  });
});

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

describe('serviceStateOf', () => {
  test.each([
    ['a missing document', undefined, 'normal'],
    ['an empty config', {}, 'normal'],
    ['maintenance', { serviceState: 'maintenance' }, 'maintenance'],
    ['a hard stop', { serviceState: 'hardStop' }, 'hardStop'],
    ['an unknown service state', { serviceState: 'x' }, 'hardStop'],
    ['a null document', null, 'hardStop'],
  ])('reads %s as %s', (_name, input, expected) => {
    expect(serviceStateOf(input)).toBe(expected);
  });
});
