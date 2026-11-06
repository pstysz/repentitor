import { expect, test } from 'vitest';
import { coreVersion } from './index.ts';

test('exports the core version', () => {
  expect(coreVersion).toBe(1);
});
