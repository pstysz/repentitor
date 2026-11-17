import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { itGitleaks, makeRepo, removeRepos, scripts, sh, type TestRepo } from './helpers.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const personalAddress = ['jan', 'gmail.com'].join('@');
const sshRemote = `${['git', 'github.com'].join('@')}:owner/repo.git`;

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
    ['.env.local', 'staged env file: .env.local'],
    ['.envrc', 'staged env file: .envrc'],
    ['app/index.html', 'app/index.html is the legacy app'],
  ])('blocks a staged %s', async (path, message) => {
    await repo.stage(path);
    const result = await repo.git('commit', '-m', 'chore: add file');
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain(message);
  });

  itGitleaks('allows a staged .env.example', async () => {
    await repo.stage('.env.example');
    const result = await repo.git('commit', '-m', 'chore: add example');
    expect(result.code).toBe(0);
  });

  itGitleaks('allows an SSH remote URL', async () => {
    await repo.stage('docs/a.md', `${sshRemote}\n`);
    const result = await repo.git('commit', '-m', 'docs: add remote');
    expect(result.code).toBe(0);
  });

  itGitleaks('blocks a personal address next to an SSH remote', async () => {
    await repo.stage('docs/a.md', `${sshRemote} ${personalAddress}\n`);
    const result = await repo.git('commit', '-m', 'docs: add remote');
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('gitleaks found a secret');
  });

  itGitleaks('blocks an address with local part git at another host', async () => {
    await repo.stage('docs/a.md', `${['git', 'gmail.com'].join('@')}\n`);
    const result = await repo.git('commit', '-m', 'docs: add address');
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('gitleaks found a secret');
  });

  itGitleaks('blocks a Signed-off-by trailer with a personal address', async () => {
    await repo.stage('docs/a.md', `Signed-off-by: Jan <${personalAddress}>\n`);
    const result = await repo.git('commit', '-m', 'docs: add trailer');
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('gitleaks found a secret');
  });

  itGitleaks('blocks a staged service account key', async () => {
    await repo.stage('keys/sa.json', JSON.stringify({ type: 'service_account' }));
    const result = await repo.git('commit', '-m', 'chore: add key');
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('service account key in keys/sa.json');
  });

  itGitleaks('passes an empty commit when the index holds a service account key', async () => {
    const keyFile = join(repo.dir, '..', 'sa.json');
    await writeFile(keyFile, JSON.stringify({ type: 'service_account' }));
    const blob = (await repo.git('hash-object', '-w', '--', keyFile)).stdout.trim();
    await repo.git('update-index', '--add', '--cacheinfo', `100644,${blob},keys/sa.json`);
    const tree = (await repo.git('write-tree')).stdout.trim();
    const commit = (await repo.git('commit-tree', tree, '-p', 'HEAD', '-m', 'chore: add key')).stdout.trim();
    await repo.git('update-ref', 'HEAD', commit);
    const result = await repo.git('commit', '--allow-empty', '-m', 'chore: empty');
    expect(result.code).toBe(0);
  });

  itGitleaks('blocks an author email that is not a noreply address', async () => {
    await repo.stage('docs/a.md');
    const result = await repo.git('-c', 'user.email=t@example.com', 'commit', '-m', 'docs: add a');
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('is not a users.noreply.github.com address');
  });

  itGitleaks('blocks a commit when npm run lint fails', async () => {
    await repo.stage('package.json', scripts({ lint: 'exit 1' }));
    const result = await repo.git('commit', '-m', 'chore: break lint');
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('npm run lint failed');
  });

  itGitleaks('blocks a docs-only commit when npm run docs:links fails', async () => {
    await writeFile(join(repo.dir, 'package.json'), scripts({ 'docs:links': 'exit 1' }));
    await repo.stage('docs/a.md');
    const result = await repo.git('commit', '-m', 'docs: add a');
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('npm run docs:links failed');
  });

  itGitleaks('does not run npm run check on a commit', async () => {
    await repo.stage('package.json', scripts({ check: 'exit 1' }));
    const result = await repo.git('commit', '-m', 'chore: break check');
    expect(result.code).toBe(0);
  });

  it('prepare sets the hooks path to the main checkout from a worktree', async () => {
    const prepare = (JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as { scripts: { prepare: string } }).scripts.prepare;
    const key = ['core', 'hooksPath'].join('.');
    await repo.git('config', key, '.githooks');
    expect((await sh(repo.dir, prepare)).code).toBe(0);
    expect((await repo.git('config', '--get', key)).stdout.trim()).toBe(join(repo.mainDir, '.githooks'));
  });
});
