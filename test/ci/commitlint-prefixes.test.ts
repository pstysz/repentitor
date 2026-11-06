import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const bin = resolve(root, 'node_modules/.bin/commitlint');

function lint(message: string) {
  const result = spawnSync(bin, ['--config', 'commitlint.config.cjs'], { cwd: root, input: message, encoding: 'utf8' });
  return { code: result.status, output: result.stdout + result.stderr };
}

describe('commitlint with the Dependabot prefixes', { timeout: 20_000 }, () => {
  it.each(['build(deps): bump x', 'ci(deps): bump y'])('accepts "%s"', (title) => {
    expect(lint(title).code).toBe(0);
  });

  it('rejects a title without a type', () => {
    const result = lint('bump x');
    expect(result.code).not.toBe(0);
    expect(result.output).toContain('type-empty');
  });
});
