import { describe, expect, test } from 'vitest';
import { ACCEPTED_SCHEMA_VERSIONS, SCHEMA_VERSION } from './version.ts';

describe('ACCEPTED_SCHEMA_VERSIONS', () => {
  test('holds only the current version while no previous version exists', () => {
    expect(SCHEMA_VERSION).toBe(1);
    expect(ACCEPTED_SCHEMA_VERSIONS).toEqual([1]);
  });
});
