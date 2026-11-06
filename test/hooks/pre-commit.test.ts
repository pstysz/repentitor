import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { itGitleaks, makeRepo, removeRepos, type TestRepo } from './helpers.ts';

describe('pre-commit hook', { timeout: 20_000 }, () => {
  let repo: TestRepo;
  beforeEach(async () => {
    repo = await makeRepo();
  });
  afterAll(removeRepos);

  it('blocks a commit on main', async () => {
    const result = await repo.mainGit('commit', '--allow-empty', '-m', 'chore: on main');
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('commit on main is blocked');
  });

  it('blocks a branch commit in the main checkout', async () => {
    await repo.mainGit('switch', '-q', '-c', 'feat/y');
    const result = await repo.mainGit('commit', '--allow-empty', '-m', 'chore: in main checkout');
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('in the main checkout is blocked');
  });

  itGitleaks.each([
    ['private/a.txt', 'staged private path: private/a.txt'],
    ['.env', 'staged env file: .env'],
    ['app/index.html', 'app/index.html is the legacy app'],
  ])('blocks a staged %s', async (path, message) => {
    await repo.stage(path);
    const result = await repo.git('commit', '-m', 'chore: add file');
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain(message);
  });

  itGitleaks('blocks an author email that is not a noreply address', async () => {
    await repo.stage('docs/a.md');
    const result = await repo.git('-c', 'user.email=t@example.com', 'commit', '-m', 'docs: add a');
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('is not a users.noreply.github.com address');
  });

  itGitleaks('skips npm run check for a docs-only commit', async () => {
    await repo.stage('docs/a.md');
    const result = await repo.git('commit', '-m', 'docs: add a');
    expect(result.code).toBe(0);
    expect(result.stderr + result.stdout).toContain('npm run check skipped');
  });

  itGitleaks('runs npm run check when a path under test/ is staged', async () => {
    await repo.stage('test/a.ts');
    const result = await repo.git('commit', '-m', 'test: add a');
    expect(result.code).toBe(0);
    expect(result.stderr + result.stdout).toContain('running npm run check');
  });
});
