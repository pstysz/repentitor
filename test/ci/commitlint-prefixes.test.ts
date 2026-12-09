import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const bin = resolve(root, 'node_modules/.bin/commitlint');

function lint(message: string) {
  const result = spawnSync(bin, ['--config', 'commitlint.config.cjs'], { cwd: root, input: message, encoding: 'utf8' });
  return { code: result.status, output: result.stdout + result.stderr };
}

describe('commitlint with the Dependabot prefixes', () => {
  it.each(['build(deps): bump x', 'ci(deps): bump y'])('accepts "%s"', (title) => {
    expect(lint(title).code).toBe(0);
  });

  it('rejects a title without a type', () => {
    const result = lint('bump x');
    expect(result.code).not.toBe(0);
    expect(result.output).toContain('type-empty');
  });

  it('accepts the 73-character Dependabot npm title', () => {
    const title = 'build(deps-dev): bump @types/node from 24.19.2 to 26.6.6 in the npm group';
    expect(title).toHaveLength(73);
    expect(lint(title).code).toBe(0);
  });

  it('accepts an 80-character Dependabot actions title', () => {
    const title = 'ci(deps): bump actions/checkout from 7.0.1 to 8.10.0 in the github-actions group';
    expect(title).toHaveLength(80);
    expect(lint(title).code).toBe(0);
  });

  it('rejects a 73-character title without a Dependabot prefix', () => {
    const title = 'feat: bump @types/node from 24.19.2 to 26.6.6 in the npm group of the app';
    expect(title).toHaveLength(73);
    const result = lint(title);
    expect(result.code).not.toBe(0);
    expect(result.output).toContain('header-max-length');
  });

  it.each(['feat', 'fix', 'perf', 'revert'])('rejects the type %s with the scope flow', (type) => {
    const result = lint(`${type}(flow): x`);
    expect(result.code).not.toBe(0);
    expect(result.output).toContain('flow-scope-type');
  });

  it.each(['chore', 'docs', 'ci', 'test', 'refactor'])('accepts the type %s with the scope flow', (type) => {
    expect(lint(`${type}(flow): x`).code).toBe(0);
  });

  it.each(['feat(flow,app): x', 'feat(flow,tools): x', 'fix(app,flow): x'])('rejects "%s"', (title) => {
    const result = lint(title);
    expect(result.code).not.toBe(0);
    expect(result.output).toContain('flow-scope-type');
  });

  it('accepts the type chore with a scope list that has flow', () => {
    expect(lint('chore(flow,tools): x').code).toBe(0);
  });

  it('accepts the type feat with another scope', () => {
    expect(lint('feat(app): x').code).toBe(0);
  });

  it.each(['pr.yml', 'ci.yml'])('applies the flow scope rule to the PR title step of %s', (file) => {
    const workflow = readFileSync(resolve(root, '.github/workflows', file), 'utf8');
    expect(workflow).toContain('commitlint --config commitlint.config.cjs');
  });

  it('keeps the other rules for a Dependabot prefix', () => {
    const result = lint('build(deps): Bump X.');
    expect(result.code).not.toBe(0);
    expect(result.output).toContain('subject-case');
    expect(result.output).toContain('subject-full-stop');
  });
});
