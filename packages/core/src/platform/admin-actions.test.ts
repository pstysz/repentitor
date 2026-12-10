import { describe, expect, test } from 'vitest';
import { ACTION_NAME } from '../store/audit-log.ts';
import { ADMIN_ACTIONS } from './admin-actions.ts';

describe('ADMIN_ACTIONS', () => {
  test('holds unique names', () => {
    expect(new Set(ADMIN_ACTIONS).size).toBe(ADMIN_ACTIONS.length);
  });

  test.each(ADMIN_ACTIONS.map((name) => [name]))('%s matches the action format', (name) => {
    expect(name).toMatch(ACTION_NAME);
  });
});
