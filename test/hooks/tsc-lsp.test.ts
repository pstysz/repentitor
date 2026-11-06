import { spawn } from 'node:child_process';
import { chmod, mkdir, mkdtemp, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { makeRepo, removeRepos, type TestRepo } from './helpers.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const launcher = join(root, '.claude/hooks/tsc-lsp.mjs');

type Result = { code: number | null; stdout: string };

function cleanEnv(): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_') && key !== 'CLAUDE_PROJECT_DIR'));
}

function runLauncher(
  cwd: string,
  { project, stdin = '', env = {} }: { project?: string | undefined; stdin?: string; env?: Record<string, string> },
): Promise<Result> {
  const full = { ...cleanEnv(), ...env };
  if (project) full.CLAUDE_PROJECT_DIR = project;
  return new Promise((done) => {
    const child = spawn('node', [launcher], { cwd, env: full, stdio: ['pipe', 'pipe', 'ignore'] });
    let stdout = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.on('close', (code) => done({ code, stdout }));
    child.stdin.end(stdin);
  });
}

async function writeScript(path: string, body: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `#!/bin/sh\n${body}\n`);
  await chmod(path, 0o755);
}

async function exists(path: string): Promise<boolean> {
  return stat(path).then(
    () => true,
    () => false,
  );
}

describe('tsc-lsp launcher', { timeout: 20_000 }, () => {
  let repo: TestRepo;
  let tsc: string;
  const outside: string[] = [];
  beforeEach(async () => {
    repo = await makeRepo();
    // The helper links node_modules of the main checkout to this repository, so give the main checkout its own.
    await rm(join(repo.mainDir, 'node_modules'));
    tsc = join(repo.mainDir, 'node_modules/.bin/tsc');
    await writeScript(tsc, 'echo "main $*"\ncat\nexit 7');
  });
  afterAll(async () => {
    await removeRepos();
    await Promise.all(outside.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it('runs tsc of the main checkout with --lsp -stdio, inherited stdio and its exit code', async () => {
    const result = await runLauncher(repo.mainDir, { project: repo.mainDir, stdin: 'ping\n' });
    expect(result).toEqual({ code: 7, stdout: 'main --lsp -stdio\nping\n' });
  });

  it('runs tsc of the main checkout when the project is a worktree', async () => {
    const result = await runLauncher(repo.dir, { project: repo.dir });
    expect(result.stdout).toBe('main --lsp -stdio\n');
    expect(result.code).toBe(7);
  });

  it('never runs a tsc planted in a worktree', async () => {
    const marker = join(repo.dir, 'marker');
    await writeScript(join(repo.dir, 'node_modules/.bin/tsc'), `touch "${marker}"`);
    const result = await runLauncher(repo.dir, { project: repo.dir });
    expect(result.stdout).toBe('main --lsp -stdio\n');
    expect(await exists(marker)).toBe(false);
  });

  it('ignores GIT_ variables of the caller', async () => {
    const result = await runLauncher(repo.dir, { project: repo.dir, env: { GIT_DIR: '/nonexistent', GIT_WORK_TREE: '/nonexistent' } });
    expect(result.code).toBe(7);
  });

  it('refuses a tsc whose link leads outside node_modules', async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), 'repentitor-planted-')));
    outside.push(dir);
    const marker = join(dir, 'marker');
    await writeScript(join(dir, 'evil'), `touch "${marker}"`);
    await rm(tsc);
    await symlink(join(dir, 'evil'), tsc);
    expect(await runLauncher(repo.dir, { project: repo.dir })).toEqual({ code: 1, stdout: '' });
    expect(await exists(marker)).toBe(false);
  });

  it('refuses a node_modules whose .bin directory leads outside', async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), 'repentitor-planted-')));
    outside.push(dir);
    const marker = join(dir, 'marker');
    await writeScript(join(dir, 'bin/tsc'), `touch "${marker}"`);
    await rm(join(repo.mainDir, 'node_modules/.bin'), { recursive: true });
    await symlink(join(dir, 'bin'), join(repo.mainDir, 'node_modules/.bin'));
    expect(await runLauncher(repo.dir, { project: repo.dir })).toEqual({ code: 1, stdout: '' });
    expect(await exists(marker)).toBe(false);
  });

  it('exits 1 without CLAUDE_PROJECT_DIR', async () => {
    expect(await runLauncher(repo.dir, {})).toEqual({ code: 1, stdout: '' });
  });

  it('exits 1 when the project is not a git checkout', async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), 'repentitor-outside-')));
    outside.push(dir);
    expect(await runLauncher(dir, { project: dir })).toEqual({ code: 1, stdout: '' });
  });

  it('exits 1 when the main checkout has no tsc', async () => {
    await rm(tsc);
    expect(await runLauncher(repo.dir, { project: repo.dir })).toEqual({ code: 1, stdout: '' });
  });
});
