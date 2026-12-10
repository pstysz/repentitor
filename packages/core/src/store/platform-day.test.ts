import { describe, expect, test } from 'vitest';
import { platformDaySchema } from './platform-day.ts';

const telemetry = { sessions: { lesson: 3 }, answers: { vocab: { correct: 5, skip: 1 } }, hints: { l1: 2 }, ask: 1, reports: 0 };

const newest = {
  active: 4,
  telemetry,
  weekActive: 9,
  modelLearners: 2,
  funnel: { created: 5, onboarded: 4, answered: 3, finished: 2 },
};

describe('platformDaySchema', () => {
  test.each([
    ['a newest day', newest],
    ['an older day', { active: 4, telemetry }],
    ['a day with empty telemetry', { active: 0, telemetry: {} }],
  ])('accepts %s', (_name, input) => {
    expect(platformDaySchema.parse(input)).toEqual(input);
  });

  test.each([
    ['an unknown key', { active: 1, telemetry, uid: 'u1' }],
    ['an unknown key in the funnel', { ...newest, funnel: { ...newest.funnel, uid: 'u1' } }],
    ['a missing active', { telemetry }],
    ['a missing telemetry', { active: 1 }],
    ['a negative active', { active: -1, telemetry }],
    ['a non-integer active', { active: 1.5, telemetry }],
    ['a negative weekActive', { active: 1, telemetry, weekActive: -1 }],
    ['a non-integer modelLearners', { active: 1, telemetry, modelLearners: 0.5 }],
    ['a negative telemetry count', { active: 1, telemetry: { ask: -1 } }],
    ['a non-integer funnel count', { active: 1, telemetry, funnel: { ...newest.funnel, created: 1.5 } }],
    ['a funnel without finished', { active: 1, telemetry, funnel: { created: 1, onboarded: 1, answered: 1 } }],
  ])('rejects %s', (_name, input) => {
    expect(platformDaySchema.safeParse(input).success).toBe(false);
  });
});
