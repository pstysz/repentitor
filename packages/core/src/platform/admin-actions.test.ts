import { describe, expect, test } from 'vitest';
import { ACTION_NAME } from '../store/audit-log.ts';
import { SERVICE_STATES } from '../store/platform-config.ts';
import { ADMIN_ACTIONS, setServiceStateInput } from './admin-actions.ts';

describe('ADMIN_ACTIONS', () => {
  test('holds unique names', () => {
    expect(new Set(ADMIN_ACTIONS).size).toBe(ADMIN_ACTIONS.length);
  });

  test.each(ADMIN_ACTIONS.map((name) => [name]))('%s matches the action format', (name) => {
    expect(name).toMatch(ACTION_NAME);
  });

  test('holds setServiceState', () => {
    expect(ADMIN_ACTIONS).toContain('setServiceState');
  });
});

describe('setServiceStateInput', () => {
  test('lists the three service states', () => {
    expect(SERVICE_STATES).toEqual(['normal', 'maintenance', 'hardStop']);
  });

  test.each(SERVICE_STATES.map((state) => [state]))('parses %s', (state) => {
    expect(setServiceStateInput.parse({ state })).toEqual({ state });
  });

  test('rejects an unknown state', () => {
    expect(setServiceStateInput.safeParse({ state: 'paused' }).success).toBe(false);
  });

  test('rejects an extra key', () => {
    expect(setServiceStateInput.safeParse({ state: 'normal', note: 'x' }).success).toBe(false);
  });

  test.each([[null], ['normal'], [['normal']], [undefined]])('rejects the non-object %j', (input) => {
    expect(setServiceStateInput.safeParse(input).success).toBe(false);
  });
});
