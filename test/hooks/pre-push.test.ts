import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { itGitleaks, makeRepo, plumbCommit, removeRepos, scripts, type TestRepo } from './helpers.ts';

type Flow = { stateHome: (gitCommonDir: string, env: NodeJS.ProcessEnv) => string | undefined };

const flow = resolve(dirname(fileURLToPath(import.meta.url)), '../../tools/flow/flow.mjs');
const { stateHome } = (await import(flow)) as Flow;

describe('pre-push hook', () => {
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

  itGitleaks('allows a push to refs/heads/feat/x', async () => {
    const result = await repo.git('push', 'origin', 'feat/x:refs/heads/feat/x');
    expect(result.code).toBe(0);
  });

  itGitleaks('blocks a push of a cherry-picked commit the private config flags', async () => {
    await plumbCommit(repo, 'refs/heads/leak', 'leak.txt', `${repo.leak}\n`);
    expect((await repo.git('cherry-pick', 'leak')).code).toBe(0);
    const result = await repo.git('push', 'origin', 'feat/x:refs/heads/feat/x');
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('pushed commits');
  });

  itGitleaks('blocks a push of a merge commit that adds a flagged file', async () => {
    const side = await plumbCommit(repo, 'refs/heads/side', 'side.txt', 'x\n');
    const merge = await plumbCommit(repo, 'refs/heads/leak', 'leak.txt', `${repo.leak}\n`, side);
    expect((await repo.git('reset', '--hard', merge)).code).toBe(0);
    const result = await repo.git('push', 'origin', 'feat/x:refs/heads/feat/x');
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('pushed commits');
  });

  itGitleaks('blocks a push whose commit message the private config flags', async () => {
    const tree = (await repo.git('rev-parse', 'HEAD^{tree}')).stdout.trim();
    const sha = (await repo.git('commit-tree', tree, '-p', 'HEAD', '-m', `feat: add ${repo.leak}`)).stdout.trim();
    expect((await repo.git('reset', '--hard', sha)).code).toBe(0);
    const result = await repo.git('push', 'origin', 'feat/x:refs/heads/feat/x');
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('commit message');
  });

  itGitleaks('allows the first push of a clean branch', async () => {
    await repo.stage('clean.txt');
    expect((await repo.git('commit', '-q', '-m', 'feat: add a clean file')).code).toBe(0);
    const result = await repo.git('push', 'origin', 'feat/x:refs/heads/feat/x');
    expect(result.code).toBe(0);
  });

  itGitleaks('allows a branch delete', async () => {
    expect((await repo.git('push', 'origin', 'feat/x:refs/heads/feat/x')).code).toBe(0);
    const result = await repo.git('push', 'origin', ':refs/heads/feat/x');
    expect(result.code).toBe(0);
  });

  itGitleaks('blocks a push when npm run check fails', async () => {
    await repo.stage('package.json', scripts({ check: 'exit 1' }));
    expect((await repo.git('commit', '-q', '-m', 'chore: break check')).code).toBe(0);
    const result = await repo.git('push', 'origin', 'feat/x:refs/heads/feat/x');
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('npm run check failed');
  });

  function passDir(env: NodeJS.ProcessEnv = process.env): string {
    const home = stateHome(join(repo.mainDir, '.git'), env);
    if (home === undefined) throw new Error('the test environment sets no state home');
    return join(home, 'gate');
  }

  async function breakCheckAndRecordPass(rev: string, gateDir = passDir()): Promise<void> {
    await repo.stage('package.json', scripts({ check: 'exit 1' }));
    expect((await repo.git('commit', '-q', '-m', 'chore: break check')).code).toBe(0);
    const sha = (await repo.git('rev-parse', rev)).stdout.trim();
    await mkdir(gateDir, { recursive: true });
    await writeFile(join(gateDir, `${sha}.json`), '{"result":"pass"}\n');
  }

  itGitleaks('skips the check for a pushed tip with a gate pass record under the state home', async () => {
    await breakCheckAndRecordPass('HEAD');
    const result = await repo.git('push', 'origin', 'feat/x:refs/heads/feat/x');
    expect(result.code).toBe(0);
    expect(result.stdout + result.stderr).toContain('reused the gate pass');
  });

  itGitleaks('runs the check when only the git common dir holds a pass record', async () => {
    await writeFile(join(repo.mainDir, 'flow.config.json'), '{"stateDir":"state"}\n');
    await breakCheckAndRecordPass('HEAD', join(repo.mainDir, '.git', 'state', 'gate'));
    const result = await repo.git('push', 'origin', 'feat/x:refs/heads/feat/x');
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('npm run check failed');
  });

  itGitleaks('finds the pass record when the checkout is reached through a symlink', async () => {
    await breakCheckAndRecordPass('HEAD');
    const link = join(dirname(repo.dir), 'link');
    await symlink(repo.dir, link);
    const result = await repo.git('-C', link, 'push', 'origin', 'feat/x:refs/heads/feat/x');
    expect(result.code).toBe(0);
    expect(result.stdout + result.stderr).toContain('reused the gate pass');
  });

  describe('with a relative XDG_STATE_HOME', () => {
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    itGitleaks('reads the pass record under the state folder of HOME', async () => {
      const home = join(dirname(repo.mainDir), 'home');
      vi.stubEnv('XDG_STATE_HOME', 'state');
      vi.stubEnv('HOME', home);
      repo = await makeRepo();
      await breakCheckAndRecordPass('HEAD', passDir({ HOME: home }));
      const result = await repo.git('push', 'origin', 'feat/x:refs/heads/feat/x');
      expect(result.code).toBe(0);
      expect(result.stdout + result.stderr).toContain('reused the gate pass');
    });
  });

  itGitleaks('runs the check when the pushed tip lacks a pass record', async () => {
    await breakCheckAndRecordPass('HEAD~1');
    const result = await repo.git('push', 'origin', 'feat/x:refs/heads/feat/x');
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('npm run check failed');
  });

  itGitleaks('runs the check when one of the pushed refs lacks a pass record', async () => {
    await breakCheckAndRecordPass('HEAD');
    const result = await repo.git('push', 'origin', 'feat/x:refs/heads/feat/x', 'main:refs/heads/other');
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('npm run check failed');
  });

  itGitleaks('allows a branch delete when npm run check fails', async () => {
    expect((await repo.git('push', 'origin', 'feat/x:refs/heads/feat/x')).code).toBe(0);
    await repo.stage('package.json', scripts({ check: 'exit 1' }));
    expect((await repo.git('commit', '-q', '-m', 'chore: break check')).code).toBe(0);
    const result = await repo.git('push', 'origin', ':refs/heads/feat/x');
    expect(result.code).toBe(0);
  });

  itGitleaks('blocks a push of a flagged commit to an existing branch', async () => {
    expect((await repo.git('push', 'origin', 'feat/x:refs/heads/feat/x')).code).toBe(0);
    await plumbCommit(repo, 'refs/heads/leak', 'leak.txt', `${repo.leak}\n`);
    expect((await repo.git('cherry-pick', 'leak')).code).toBe(0);
    const result = await repo.git('push', 'origin', 'feat/x:refs/heads/feat/x');
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('pushed commits');
  });

  itGitleaks('blocks a flagged push to a remote whose path holds a space', async () => {
    const spaced = join(repo.mainDir, '..', 'remote two.git');
    expect((await repo.mainGit('init', '-q', '--bare', spaced)).code).toBe(0);
    await plumbCommit(repo, 'refs/heads/leak', 'leak.txt', `${repo.leak}\n`);
    expect((await repo.git('cherry-pick', 'leak')).code).toBe(0);
    const result = await repo.git('push', spaced, 'feat/x:refs/heads/feat/x');
    expect(result.code).not.toBe(0);
  });
});
