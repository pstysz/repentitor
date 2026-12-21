import { tmpdir } from 'node:os';
import { basename } from 'node:path';
import { expect, test } from 'vitest';

test('tests run with the temp folder of the run', () => {
  expect(basename(tmpdir())).toMatch(/^vitest-run-/);
});
