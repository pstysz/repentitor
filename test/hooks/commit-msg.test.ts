import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect } from 'vitest';
import { itGitleaks, makeRepo, removeRepos, type TestRepo } from './helpers.ts';

describe('commit-msg hook', { timeout: 20_000 }, () => {
  let repo: TestRepo;
  beforeEach(async () => {
    repo = await makeRepo();
    await repo.stage('docs/a.md');
  });
  afterAll(removeRepos);

  itGitleaks('runs from a worktree without node_modules and accepts a valid message', async () => {
    expect(existsSync(join(repo.dir, 'node_modules'))).toBe(false);
    const result = await repo.git('commit', '-m', 'feat: add x');
    expect(result.stderr).not.toContain('commit-msg:');
    expect(result.code).toBe(0);
  });

  itGitleaks('rejects a message that is not a conventional commit', async () => {
    const result = await repo.git('commit', '-m', 'bad');
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('commit-msg: commitlint failed');
  });

  itGitleaks('rejects a Co-Authored-By trailer that names Claude', async () => {
    const trailer = `${['Co-Authored', 'By'].join('-') + ['', 'Claude'].join(': ')} <bot@example.com>`;
    const result = await repo.git('commit', '-m', 'feat: add x', '-m', trailer);
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('AI attribution');
  });

  itGitleaks('blocks a Co-authored-by trailer with a personal address', async () => {
    const trailer = `${['Co-authored', 'by'].join('-')}: Jane Doe <jane.doe@${['gmail', 'com'].join('.')}>`;
    const result = await repo.git('commit', '-m', 'feat: add x', '-m', trailer);
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('gitleaks found');
  });

  itGitleaks('accepts the Signed-off-by trailer of Dependabot', async () => {
    const trailer = 'Signed-off-by: dependabot[bot] <support@github.com>';
    const result = await repo.git('commit', '-m', 'build(deps): bump x', '-m', trailer);
    expect(result.stderr).not.toContain('gitleaks found');
    expect(result.code).toBe(0);
  });
});
