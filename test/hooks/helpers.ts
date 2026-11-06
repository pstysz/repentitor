import { execFile, spawnSync } from 'node:child_process';
import { chmod, copyFile, mkdir, mkdtemp, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { it } from 'vitest';

const run = promisify(execFile);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

type GitResult = { code: number; stdout: string; stderr: string };
type GitRunner = (...args: string[]) => Promise<GitResult>;
export type TestRepo = {
  /** The linked worktree on `feat/x`. It has no `node_modules` of its own. */
  dir: string;
  /** The main checkout on `main`. */
  mainDir: string;
  git: GitRunner;
  mainGit: GitRunner;
  /** Writes a file under the worktree and stages it. */
  stage(path: string, content?: string): Promise<void>;
};

const hasGitleaks = spawnSync('gitleaks', ['version']).status === 0;

if (!hasGitleaks) {
  console.warn('gitleaks is not on PATH, tests that need it are skipped');
}

export const itGitleaks: typeof it = it.skipIf(!hasGitleaks) as typeof it;

const bases: string[] = [];

export async function removeRepos(): Promise<void> {
  await Promise.all(bases.splice(0).map((base) => rm(base, { recursive: true, force: true })));
}

function runner(cwd: string): GitRunner {
  // A hook of this repository runs the tests with GIT_DIR and GIT_INDEX_FILE set, so drop every GIT_ variable.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
  env.GIT_CONFIG_GLOBAL = '/dev/null';
  env.GIT_CONFIG_NOSYSTEM = '1';
  return async (...args) => {
    try {
      const { stdout, stderr } = await run('git', args, { cwd, env });
      return { code: 0, stdout, stderr };
    } catch (error) {
      const e = error as { code?: number | string; stdout?: string; stderr?: string };
      return { code: typeof e.code === 'number' ? e.code : 1, stdout: e.stdout ?? '', stderr: e.stderr ?? '' };
    }
  };
}

async function ok(result: Promise<GitResult>): Promise<void> {
  const r = await result;
  if (r.code !== 0) {
    throw new Error(`git setup failed: ${r.stderr}`);
  }
}

export async function makeRepo(): Promise<TestRepo> {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'repentitor-hooks-')));
  bases.push(base);
  const mainDir = join(base, 'main');
  const dir = join(base, 'wt');
  const remote = join(base, 'remote.git');
  await mkdir(mainDir);

  const mainGit = runner(mainDir);
  await ok(mainGit('init', '-q', '-b', 'main'));
  await ok(mainGit('config', 'user.name', 't'));
  await ok(mainGit('config', 'user.email', 't@users.noreply.github.com'));
  await ok(mainGit('config', 'commit.gpgsign', 'false'));

  await copyFile(join(root, '.gitleaks.toml'), join(mainDir, '.gitleaks.toml'));
  await copyFile(join(root, 'commitlint.config.cjs'), join(mainDir, 'commitlint.config.cjs'));
  await writeFile(join(mainDir, 'package.json'), '{"scripts":{"check":"node -e 0"}}\n');
  await ok(mainGit('add', '.gitleaks.toml', 'commitlint.config.cjs', 'package.json'));
  await ok(mainGit('commit', '-q', '-m', 'chore: init'));

  const hooks = join(mainDir, '.githooks');
  await mkdir(hooks);
  for (const name of await readdir(join(root, '.githooks'))) {
    await copyFile(join(root, '.githooks', name), join(hooks, name));
    await chmod(join(hooks, name), 0o755);
  }
  await symlink(join(root, 'node_modules'), join(mainDir, 'node_modules'));
  await ok(mainGit('config', 'core.hooksPath', hooks));

  await ok(mainGit('worktree', 'add', '-q', '-b', 'feat/x', dir));
  await ok(runner(base)('init', '-q', '--bare', remote));
  await ok(mainGit('remote', 'add', 'origin', remote));

  const git = runner(dir);
  return {
    dir,
    mainDir,
    git,
    mainGit,
    async stage(path, content = 'x\n') {
      const file = join(dir, path);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, content);
      await ok(git('add', '--', path));
    },
  };
}
