import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { makeRepo, removeRepos, type TestRepo } from './helpers.ts';

describe('pre-push hook', { timeout: 20_000 }, () => {
  let repo: TestRepo;
  beforeEach(async () => {
    repo = await makeRepo();
  });
  afterAll(removeRepos);

  it('blocks a push to refs/heads/main', async () => {
    const result = await repo.git('push', 'origin', 'HEAD:refs/heads/main');
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('push to main is blocked');
  });

  it('allows a push to refs/heads/feat/x', async () => {
    const result = await repo.git('push', 'origin', 'feat/x:refs/heads/feat/x');
    expect(result.code).toBe(0);
  });
});
