import { type ExecFileSyncOptionsWithStringEncoding, execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { makeRepo, removeRepos, type TestRepo } from './helpers.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const hook = join(root, '.claude/hooks/format-edited.mjs');
const messy = 'const  a = {b:1,\n      c: "x"}\n';
const formatted = "const a = { b: 1, c: 'x' };\n";

type HookResult = { code: number | null; stdout: string; stderr: string };
type Exec = (file: string, args: string[], options: ExecFileSyncOptionsWithStringEncoding) => string;
type Call = { file: string; args: string[]; options: ExecFileSyncOptionsWithStringEncoding };
type Hook = { formatEdited: (options: { input: string; env: NodeJS.ProcessEnv; exec: Exec }) => string };

const { formatEdited } = (await import(hook)) as Hook;

function cleanEnv(): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_') && key !== 'CLAUDE_PROJECT_DIR'));
}

function format(input: unknown, project: string, calls: Call[] = []): string {
  const exec: Exec = (file, args, options) => {
    calls.push({ file, args, options });
    return execFileSync(file, args, { ...options, timeout: undefined });
  };
  return formatEdited({ input: JSON.stringify(input), env: { ...cleanEnv(), CLAUDE_PROJECT_DIR: project }, exec });
}

function runHook(input: unknown, { cwd, project, env: extra }: { cwd: string; project?: string; env?: NodeJS.ProcessEnv }): Promise<HookResult> {
  const env = cleanEnv();
  if (project) env.CLAUDE_PROJECT_DIR = project;
  Object.assign(env, extra);
  return new Promise((done) => {
    const child = spawn(process.execPath, [hook], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('close', (code) => done({ code, stdout, stderr }));
    child.stdin.end(typeof input === 'string' ? input : JSON.stringify(input));
  });
}

async function plantBiome(dir: string, marker: string): Promise<void> {
  const bin = join(dir, 'node_modules/.bin/biome');
  await mkdir(dirname(bin), { recursive: true });
  await writeFile(bin, `#!/bin/sh\ntouch "${marker}"\n`);
  await chmod(bin, 0o755);
}

async function exists(path: string): Promise<boolean> {
  return stat(path).then(
    () => true,
    () => false,
  );
}

function edited(file: string) {
  return { hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_input: { file_path: file } };
}

describe('format-edited hook', () => {
  let repo: TestRepo;
  const outside: string[] = [];
  beforeEach(async () => {
    repo = await makeRepo();
    await writeFile(join(repo.dir, 'biome.json'), await readFile(join(root, 'biome.json'), 'utf8'));
  });
  afterAll(async () => {
    await removeRepos();
    await Promise.all(outside.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it('formats an edited .ts file with the Biome of the main checkout', async () => {
    const file = join(repo.dir, 'src/a.ts');
    await mkdir(dirname(file));
    await writeFile(file, messy);
    expect(format(edited(file), repo.dir)).toBe('');
    expect(await readFile(file, 'utf8')).toBe(formatted);
  });

  it('gives each git call a 5000 ms timeout and Biome a 20 s timeout with no output', async () => {
    const file = join(repo.dir, 'a.ts');
    await writeFile(file, messy);
    const calls: Call[] = [];
    expect(format(edited(file), repo.dir, calls)).toBe('');
    expect(await readFile(file, 'utf8')).toBe(formatted);
    const git = calls.filter((call) => call.file === 'git');
    const biome = calls.filter((call) => call.file !== 'git');
    expect(git.map((call) => call.options.timeout)).toEqual([5000, 5000, 5000]);
    expect(biome).toHaveLength(1);
    expect(biome[0]?.options).toMatchObject({ timeout: 20_000, stdio: 'ignore' });
  });

  it('formats a .json file', async () => {
    const file = join(repo.dir, 'a.json');
    await writeFile(file, '{"a":1,\n   "b":[1,2]}');
    expect(format(edited(file), repo.dir)).toBe('');
    expect(await readFile(file, 'utf8')).toBe('{ "a": 1, "b": [1, 2] }\n');
  });

  it('formats from the checkout of the file, not the working directory', async () => {
    const file = join(repo.dir, 'a.ts');
    await writeFile(file, messy);
    expect(format(edited(file), repo.dir)).toBe('');
    expect(await readFile(file, 'utf8')).toBe(formatted);
  });

  it('leaves a file that biome.json ignores unchanged', async () => {
    const file = join(repo.dir, 'seed/a.json');
    await mkdir(dirname(file));
    await writeFile(file, '{"a":1}');
    expect(format(edited(file), repo.dir)).toBe('');
    expect(await readFile(file, 'utf8')).toBe('{"a":1}');
  });

  it('ignores a .md file', async () => {
    const file = join(repo.dir, 'a.md');
    await writeFile(file, '#  title\n');
    const result = await runHook(edited(file), { cwd: repo.dir, project: repo.dir });
    expect(result).toEqual({ code: 0, stdout: '', stderr: '' });
    expect(await readFile(file, 'utf8')).toBe('#  title\n');
  });

  it('ignores a deleted file', async () => {
    const result = await runHook(edited(join(repo.dir, 'gone.ts')), { cwd: repo.dir, project: repo.dir });
    expect(result).toEqual({ code: 0, stdout: '', stderr: '' });
  });

  it('ignores a file outside the repository', async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), 'repentitor-outside-')));
    outside.push(dir);
    const file = join(dir, 'a.ts');
    await writeFile(file, messy);
    expect(format(edited(file), repo.dir)).toBe('');
    expect(await readFile(file, 'utf8')).toBe(messy);
  });

  it('ignores a file in an unrelated repository', async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), 'repentitor-unrelated-')));
    outside.push(dir);
    const marker = join(dir, 'marker');
    spawnSync('git', ['init', '-q'], { cwd: dir, env: cleanEnv() });
    await plantBiome(dir, marker);
    const file = join(dir, 'a.ts');
    await writeFile(file, messy);
    expect(format(edited(file), repo.dir)).toBe('');
    expect(await exists(marker)).toBe(false);
    expect(await readFile(file, 'utf8')).toBe(messy);
  });

  it('ignores a biome binary planted in a worktree', async () => {
    const marker = join(repo.dir, 'marker');
    await plantBiome(repo.dir, marker);
    const file = join(repo.dir, 'a.ts');
    await writeFile(file, messy);
    expect(format(edited(file), repo.dir)).toBe('');
    expect(await exists(marker)).toBe(false);
    expect(await readFile(file, 'utf8')).toBe(formatted);
  });

  it('skips formatting when the worktree has another Biome version', async () => {
    const dir = join(repo.dir, 'node_modules/@biomejs/biome');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'package.json'), '{"name":"@biomejs/biome","version":"0.0.1"}');
    const file = join(repo.dir, 'a.ts');
    await writeFile(file, messy);
    expect(format(edited(file), repo.dir)).toBe('');
    expect(await readFile(file, 'utf8')).toBe(messy);
  });

  it('formats when the worktree has the same Biome version', async () => {
    const version = JSON.parse(await readFile(join(root, 'node_modules/@biomejs/biome/package.json'), 'utf8')).version;
    const dir = join(repo.dir, 'node_modules/@biomejs/biome');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'package.json'), JSON.stringify({ name: '@biomejs/biome', version }));
    const file = join(repo.dir, 'a.ts');
    await writeFile(file, messy);
    expect(format(edited(file), repo.dir)).toBe('');
    expect(await readFile(file, 'utf8')).toBe(formatted);
  });

  it('reports a killed Biome on stderr', async () => {
    await unlink(join(repo.mainDir, 'node_modules'));
    const bin = join(repo.mainDir, 'node_modules/.bin/biome');
    await mkdir(dirname(bin), { recursive: true });
    await writeFile(bin, '#!/bin/sh\nkill -KILL $$\n');
    await chmod(bin, 0o755);
    const file = join(repo.dir, 'a.ts');
    await writeFile(file, messy);
    expect(format(edited(file), repo.dir)).toMatch(/^format-edited: .*biome.*\(SIG(KILL|TERM)\)\n$/);
    expect(await readFile(file, 'utf8')).toBe(messy);
  });

  it('reports a Biome exit status above 1 on stderr', async () => {
    await unlink(join(repo.mainDir, 'node_modules'));
    const bin = join(repo.mainDir, 'node_modules/.bin/biome');
    await mkdir(dirname(bin), { recursive: true });
    await writeFile(bin, '#!/bin/sh\nexit 137\n');
    await chmod(bin, 0o755);
    const file = join(repo.dir, 'a.ts');
    await writeFile(file, messy);
    expect(format(edited(file), repo.dir)).toMatch(/^format-edited: .*biome.*\((exit 137|SIGTERM)\)\n$/);
    expect(await readFile(file, 'utf8')).toBe(messy);
  });

  it('stays silent when Biome exits with 1', async () => {
    await unlink(join(repo.mainDir, 'node_modules'));
    const bin = join(repo.mainDir, 'node_modules/.bin/biome');
    await mkdir(dirname(bin), { recursive: true });
    await writeFile(bin, '#!/bin/sh\nexit 1\n');
    await chmod(bin, 0o755);
    const file = join(repo.dir, 'a.ts');
    await writeFile(file, messy);
    expect(format(edited(file), repo.dir)).toMatch(/^(format-edited: .*biome.*\(SIGTERM\)\n)?$/);
    expect(await readFile(file, 'utf8')).toBe(messy);
  });

  it('exits 0 with one stderr line and no stdout when git cannot start', async () => {
    const empty = await realpath(await mkdtemp(join(tmpdir(), 'repentitor-nogit-')));
    outside.push(empty);
    const file = join(repo.dir, 'a.ts');
    await writeFile(file, messy);
    const result = await runHook(edited(file), { cwd: repo.dir, project: repo.dir, env: { PATH: empty } });
    expect(result.code).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toMatch(/^format-edited: [^\n]+\n$/);
    expect(await readFile(file, 'utf8')).toBe(messy);
  });

  it('does nothing without CLAUDE_PROJECT_DIR', async () => {
    const file = join(repo.dir, 'a.ts');
    await writeFile(file, messy);
    const result = await runHook(edited(file), { cwd: repo.dir });
    expect(result).toEqual({ code: 0, stdout: '', stderr: '' });
    expect(await readFile(file, 'utf8')).toBe(messy);
  });

  it.each(['', 'not json', '{}', '{"tool_input":{"file_path":42}}'])('exits 0 on the input %j', async (input) => {
    expect(await runHook(input, { cwd: repo.dir, project: repo.dir })).toEqual({ code: 0, stdout: '', stderr: '' });
  });
});
