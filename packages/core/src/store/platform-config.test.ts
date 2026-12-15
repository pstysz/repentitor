import { describe, expect, test } from 'vitest';
import { CONSENT_KEY } from './ids.ts';
import {
  budgetThresholdsOf,
  CALL_TASK_CLASSES,
  consentKeyOf,
  healthRetentionDaysOf,
  INTERACTIVE_TASK_CLASSES,
  inactiveDaysOf,
  legalVersionsOf,
  modelFeaturesOf,
  modelSettingsOf,
  platformConfigSchema,
  REGISTRATION_CLOSED,
  serviceStateOf,
  TASK_CLASSES,
} from './platform-config.ts';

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

describe('task classes', () => {
  test('INTERACTIVE_TASK_CLASSES lists the six callable classes', () => {
    expect(INTERACTIVE_TASK_CLASSES).toEqual(['hint', 'check', 'explain', 'word', 'sentences', 'level']);
  });

  test('CALL_TASK_CLASSES lists them plus report', () => {
    expect(CALL_TASK_CLASSES).toEqual(['hint', 'check', 'explain', 'word', 'sentences', 'level', 'report']);
  });

  test('TASK_CLASSES lists the call classes plus lesson', () => {
    expect(TASK_CLASSES).toEqual(['hint', 'check', 'explain', 'word', 'sentences', 'level', 'report', 'lesson']);
  });
});

describe('modelFeaturesOf', () => {
  test.each([
    ['a missing document', undefined, 'on'],
    ['an empty config', {}, 'on'],
    ['an empty switches group', { switches: {} }, 'on'],
    ['an on switch', { switches: { modelFeatures: 'on' } }, 'on'],
    ['an off switch', { switches: { modelFeatures: 'off' } }, 'off'],
    ['an unknown switch value', { switches: { modelFeatures: 'x' } }, 'off'],
    ['a boolean switch value', { switches: { modelFeatures: false } }, 'off'],
    ['a null document', null, 'off'],
  ])('reads %s as %s', (_name, input, expected) => {
    expect(modelFeaturesOf(input)).toBe(expected);
  });
});

describe('model settings in the platform config', () => {
  test('a config with every new field gives normal', () => {
    const config = { serviceState: 'normal', ...open, ...fullSettings };
    expect(serviceStateOf(config)).toBe('normal');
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

  test('accepts limits with an inactive learner pause', () => {
    const settings = { ...fullSettings, limits: { ...fullSettings.limits, inactiveDays: 7 } };
    expect(modelSettingsOf(settings)).toEqual(settings);
  });

  test('accepts limits with a health counter retention', () => {
    const settings = { ...fullSettings, limits: { ...fullSettings.limits, healthRetentionDays: 30 } };
    expect(modelSettingsOf(settings)).toEqual(settings);
  });

  test('accepts limits without a health counter retention', () => {
    expect(modelSettingsOf(fullSettings).limits).not.toHaveProperty('healthRetentionDays');
  });

  test('accepts limits with the registration close and the account cap', () => {
    const settings = { ...fullSettings, limits: { ...fullSettings.limits, registrationClose: 32, accountCap: 5 } };
    expect(modelSettingsOf(settings)).toEqual(settings);
  });

  test('accepts limits without the registration close and the account cap', () => {
    expect(modelSettingsOf(fullSettings).limits).not.toHaveProperty('registrationClose');
    expect(modelSettingsOf(fullSettings).limits).not.toHaveProperty('accountCap');
  });

  test('accepts limits with an import pool', () => {
    const settings = { ...fullSettings, limits: { ...fullSettings.limits, importPool: 5 } };
    expect(modelSettingsOf(settings)).toEqual(settings);
  });

  test('accepts limits with a lesson regeneration size', () => {
    const settings = { ...fullSettings, limits: { ...fullSettings.limits, lessonRegeneration: 10 } };
    expect(modelSettingsOf(settings)).toEqual(settings);
  });

  test('accepts limits without a lesson regeneration size', () => {
    expect(modelSettingsOf(fullSettings).limits).not.toHaveProperty('lessonRegeneration');
  });

  test('accepts limits with the budget thresholds', () => {
    const settings = { ...fullSettings, limits: { ...fullSettings.limits, budgetMaintenance: 0.8, budgetHardStop: 1 } };
    expect(modelSettingsOf(settings)).toEqual(settings);
  });

  test('accepts limits without the budget thresholds', () => {
    expect(modelSettingsOf(fullSettings).limits).not.toHaveProperty('budgetMaintenance');
    expect(modelSettingsOf(fullSettings).limits).not.toHaveProperty('budgetHardStop');
  });

  test.each([
    ['missing prices', without('prices')],
    ['missing batchFactor', without('batchFactor')],
    ['missing limits', without('limits')],
    ['missing taskClasses', without('taskClasses')],
    ['a missing task class', { ...fullSettings, taskClasses: { hint: taskClass } }],
    ['task classes without report', { ...fullSettings, taskClasses: Object.fromEntries(INTERACTIVE_TASK_CLASSES.map((name) => [name, taskClass])) }],
    ['task classes without lesson', { ...fullSettings, taskClasses: Object.fromEntries(CALL_TASK_CLASSES.map((name) => [name, taskClass])) }],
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
    ['an inactive learner pause of 0 days', { ...fullSettings, limits: { ...fullSettings.limits, inactiveDays: 0 } }],
    ['a registration close of 0', { ...fullSettings, limits: { ...fullSettings.limits, registrationClose: 0 } }],
    ['an account cap of 0', { ...fullSettings, limits: { ...fullSettings.limits, accountCap: 0 } }],
    ['a fractional account cap', { ...fullSettings, limits: { ...fullSettings.limits, accountCap: 1.5 } }],
    ['a fractional inactive learner pause', { ...fullSettings, limits: { ...fullSettings.limits, inactiveDays: 1.5 } }],
    ['a health counter retention of 0 days', { ...fullSettings, limits: { ...fullSettings.limits, healthRetentionDays: 0 } }],
    ['a fractional health counter retention', { ...fullSettings, limits: { ...fullSettings.limits, healthRetentionDays: 1.5 } }],
    ['an import pool of 0', { ...fullSettings, limits: { ...fullSettings.limits, importPool: 0 } }],
    ['a lesson regeneration size of 0', { ...fullSettings, limits: { ...fullSettings.limits, lessonRegeneration: 0 } }],
    ['a fractional lesson regeneration size', { ...fullSettings, limits: { ...fullSettings.limits, lessonRegeneration: 1.5 } }],
    ['a budget maintenance threshold of 0', { ...fullSettings, limits: { ...fullSettings.limits, budgetMaintenance: 0 } }],
    ['a negative budget maintenance threshold', { ...fullSettings, limits: { ...fullSettings.limits, budgetMaintenance: -0.8 } }],
    ['a budget hard stop threshold of 0', { ...fullSettings, limits: { ...fullSettings.limits, budgetHardStop: 0 } }],
    ['a negative budget hard stop threshold', { ...fullSettings, limits: { ...fullSettings.limits, budgetHardStop: -1 } }],
    ['an undefined document', undefined],
  ])('throws on %s', (_name, input) => {
    expect(() => modelSettingsOf(input)).toThrow('platform/config has no model settings');
  });
});

describe('inactiveDaysOf', () => {
  test('returns the days of the inactive learner pause', () => {
    expect(inactiveDaysOf({ limits: { inactiveDays: 7 } })).toBe(7);
  });

  test.each([
    ['an undefined document', undefined],
    ['an empty config', {}],
    ['empty limits', { limits: {} }],
    ['a text value', { limits: { inactiveDays: 'x' } }],
    ['a zero value', { limits: { inactiveDays: 0 } }],
  ])('returns undefined for %s', (_name, input) => {
    expect(inactiveDaysOf(input)).toBeUndefined();
  });
});

describe('healthRetentionDaysOf', () => {
  test('returns the days of the health counter retention', () => {
    expect(healthRetentionDaysOf({ limits: { healthRetentionDays: 30 } })).toBe(30);
  });

  test.each([
    ['an undefined document', undefined],
    ['an empty config', {}],
    ['empty limits', { limits: {} }],
    ['a text value', { limits: { healthRetentionDays: 'x' } }],
    ['a zero value', { limits: { healthRetentionDays: 0 } }],
  ])('returns undefined for %s', (_name, input) => {
    expect(healthRetentionDaysOf(input)).toBeUndefined();
  });
});

describe('budgetThresholdsOf', () => {
  test('returns both thresholds', () => {
    expect(budgetThresholdsOf({ limits: { budgetMaintenance: 0.8, budgetHardStop: 1 } })).toEqual({ maintenance: 0.8, hardStop: 1 });
  });

  test('ignores a broken price', () => {
    expect(budgetThresholdsOf({ prices: 'x', limits: { budgetMaintenance: 0.8, budgetHardStop: 1 } })).toEqual({ maintenance: 0.8, hardStop: 1 });
  });

  test.each([
    ['an undefined document', undefined],
    ['an empty config', {}],
    ['empty limits', { limits: {} }],
    ['a missing hard stop threshold', { limits: { budgetMaintenance: 0.8 } }],
    ['a missing maintenance threshold', { limits: { budgetHardStop: 1 } }],
    ['a text value', { limits: { budgetMaintenance: 'x', budgetHardStop: 1 } }],
    ['a zero value', { limits: { budgetMaintenance: 0.8, budgetHardStop: 0 } }],
  ])('returns undefined for %s', (_name, input) => {
    expect(budgetThresholdsOf(input)).toBeUndefined();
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
    ['model features off', { switches: { modelFeatures: 'off' } }],
    ['both legal versions', { policyVersion: '2026-12-07', termsVersion: '2026-12-01' }],
    ['only a policy version', { policyVersion: '2026-12-07' }],
    ['only a terms version', { termsVersion: '2026-12-01' }],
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
    ['an unknown model features switch', { switches: { modelFeatures: 'paused' } }],
    ['a numeric policy version', { policyVersion: 20261207 }],
    ['a numeric terms version', { termsVersion: 20261201 }],
  ])('rejects %s', (_name, input) => {
    expect(platformConfigSchema.safeParse(input).success).toBe(false);
  });

  test('a numeric policy version gives a hard stop', () => {
    expect(serviceStateOf({ policyVersion: 20261207 })).toBe('hardStop');
  });
});

describe('legalVersionsOf', () => {
  const versions = { policyVersion: '2026-12-07', termsVersion: '2026-12-01' };

  test('returns both versions', () => {
    expect(legalVersionsOf({ ...open, ...versions })).toEqual(versions);
  });

  test.each([
    ['a missing terms version', { policyVersion: '2026-12-07' }],
    ['a missing policy version', { termsVersion: '2026-12-01' }],
    ['no versions', open],
    ['an undefined document', undefined],
    ['an unparseable config', { ...versions, serviceState: 'x' }],
  ])('returns undefined for %s', (_name, input) => {
    expect(legalVersionsOf(input)).toBeUndefined();
  });
});

describe('consentKeyOf', () => {
  const key = consentKeyOf({ policyVersion: '2026-12-07', termsVersion: '2026-12-01' });

  test('joins the policy and the terms version', () => {
    expect(key).toBe('2026-12-07_2026-12-01');
  });

  test('matches the consent key pattern', () => {
    expect(key).toMatch(CONSENT_KEY);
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
