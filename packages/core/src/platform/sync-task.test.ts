import { describe, expect, test } from 'vitest';
import { syncTaskSchema } from './sync-task.ts';

const payload = { uid: 'learner1', sourceId: 'a'.repeat(64), trigger: 'schedule' };

describe('syncTaskSchema', () => {
  test.each(['schedule', 'link', 'refresh', 'deferred'])('accepts the trigger %s', (trigger) => {
    expect(syncTaskSchema.parse({ ...payload, trigger })).toEqual({ ...payload, trigger });
  });

  test.each([
    ['an extra key', { ...payload, docId: 'doc' }],
    ['a missing uid', { sourceId: payload.sourceId, trigger: payload.trigger }],
    ['a missing sourceId', { uid: payload.uid, trigger: payload.trigger }],
    ['a missing trigger', { uid: payload.uid, sourceId: payload.sourceId }],
    ['an unknown trigger', { ...payload, trigger: 'manual' }],
    ['an empty uid', { ...payload, uid: '' }],
    ['an empty sourceId', { ...payload, sourceId: '' }],
    ['an empty object', {}],
  ])('refuses %s', (_name, value) => {
    expect(syncTaskSchema.safeParse(value).success).toBe(false);
  });
});
