import { constants } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { itGitleaks, makeRepo, plumbCommit, removeRepos, type TestRepo } from './helpers.ts';

const hooksDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../.githooks');

describe('pre-merge-commit hook', { timeout: 20_000 }, () => {
  let repo: TestRepo;
  beforeEach(async () => {
    repo = await makeRepo();
  });
  afterAll(removeRepos);

  itGitleaks('blocks a merge that brings in a flagged file', async () => {
    await plumbCommit(repo, 'refs/heads/other', 'leak.txt', `${repo.leak}\n`);
    const result = await repo.git('merge', '--no-ff', '--no-edit', 'other');
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('gitleaks found a secret');
  });

  itGitleaks('allows a clean merge', async () => {
    await plumbCommit(repo, 'refs/heads/other', 'clean.txt', 'clean\n');
    const result = await repo.git('merge', '--no-ff', '--no-edit', 'other');
    expect(result.code).toBe(0);
  });

  it('ships every git hook as executable', async () => {
    const names = await readdir(hooksDir);
    expect(names).toContain('pre-merge-commit');
    for (const name of names) {
      const { mode } = await stat(join(hooksDir, name));
      expect(mode & constants.S_IXUSR, name).not.toBe(0);
      expect(mode & constants.S_IXGRP, name).not.toBe(0);
      expect(mode & constants.S_IXOTH, name).not.toBe(0);
    }
  });
});
