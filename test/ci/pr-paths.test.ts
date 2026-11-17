import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const script = resolve(root, '.github/scripts/check-pr-paths.sh');

function check(paths: string[]) {
  const input = paths.length > 0 ? `${paths.join('\n')}\n` : '';
  const result = spawnSync(script, [], { cwd: root, input, encoding: 'utf8' });
  return { code: result.status, output: result.stdout + result.stderr };
}

describe('the PR path check', () => {
  it('rejects harness paths mixed with product paths', () => {
    const result = check(['.claude/settings.json', 'packages/core/src/a.ts', '.githooks/pre-commit', 'app/main.ts']);
    expect(result.code).toBe(1);
    expect(result.output).toContain('.claude/settings.json');
    expect(result.output).toContain('.githooks/pre-commit');
    expect(result.output).toContain('packages/core/src/a.ts');
    expect(result.output).toContain('app/main.ts');
  });

  it('accepts harness paths only', () => {
    expect(check(['.claude/settings.json', '.githooks/pre-commit']).code).toBe(0);
  });

  it('accepts product paths only', () => {
    expect(check(['packages/core/src/a.ts', 'app/main.ts', 'functions/index.ts']).code).toBe(0);
  });

  it.each([
    ['harness', '.claude/settings.json'],
    ['product', 'functions/index.ts'],
  ])('accepts other paths with %s paths', (_, path) => {
    expect(check([path, 'docs/roadmap.md', '.github/workflows/pr.yml', 'package.json']).code).toBe(0);
  });

  it('matches the prefixes at the start of the path only', () => {
    expect(check(['docs/packages/x.md', 'my.claude/x', '.claude/settings.json']).code).toBe(0);
    expect(check(['docs/packages/x.md', 'my.claude/x', 'x.githooks/y', 'packages/core/src/a.ts']).code).toBe(0);
  });

  it('accepts empty input', () => {
    expect(check([]).code).toBe(0);
  });
});
