import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { makeRepo, removeRepos, type TestRepo } from './helpers.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const hook = join(root, '.claude/hooks/ponytail-context.mjs');
const fallback = 'Before editing code, invoke the ponytail skill and follow its rules.';
const rules = 'FAKE RULES full';
const pluginSource = "module.exports = { getPonytailInstructions: (mode) => 'FAKE RULES ' + mode };\n";

type HookResult = { code: number | null; stdout: string };
type Setup = { project?: string | undefined; config: string; temp: string };

function cleanEnv(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_') && key !== 'CLAUDE_PROJECT_DIR' && key !== 'CLAUDE_CONFIG_DIR'),
  );
}

function runHook(input: unknown, { project, config, temp }: Setup, cwd: string, args: string[] = []): Promise<HookResult> {
  const env = cleanEnv();
  env.CLAUDE_CONFIG_DIR = config;
  env.TMPDIR = temp;
  if (project) env.CLAUDE_PROJECT_DIR = project;
  return new Promise((done) => {
    const child = spawn('node', [hook, ...args], { cwd, env, stdio: ['pipe', 'pipe', 'ignore'] });
    let stdout = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.on('close', (code) => done({ code, stdout }));
    child.stdin.end(typeof input === 'string' ? input : JSON.stringify(input));
  });
}

function edit(file: string, extra: Record<string, string> = {}) {
  return { hook_event_name: 'PreToolUse', session_id: 's1', tool_name: 'Edit', tool_input: { file_path: file }, ...extra };
}

function sha(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

async function markers(temp: string): Promise<string[]> {
  return (await readdir(join(temp, 'repentitor-ponytail'))).sort();
}

async function exists(path: string): Promise<boolean> {
  return stat(path).then(
    () => true,
    () => false,
  );
}

async function tempDir(prefix: string): Promise<string> {
  return realpath(await mkdtemp(join(tmpdir(), prefix)));
}

async function writePlugin(dir: string, source: string): Promise<string> {
  await mkdir(join(dir, 'hooks'), { recursive: true });
  await writeFile(join(dir, 'hooks/ponytail-instructions.js'), source);
  return dir;
}

async function install(config: string, installed: unknown): Promise<void> {
  await mkdir(join(config, 'plugins'), { recursive: true });
  await writeFile(join(config, 'plugins/installed_plugins.json'), JSON.stringify(installed));
}

function parse(result: HookResult): { hookSpecificOutput: Record<string, unknown> } {
  return JSON.parse(result.stdout);
}

describe('ponytail-context hook', { timeout: 20_000 }, () => {
  let repo: TestRepo;
  let setup: Setup;
  let plugin: string;
  const dirs: string[] = [];

  const run = (input: unknown, override: Partial<Setup> = {}, cwd = repo.dir) => runHook(input, { ...setup, ...override }, cwd);
  const file = (path: string) => join(repo.dir, path);

  beforeEach(async () => {
    repo = await makeRepo();
    const config = await tempDir('repentitor-config-');
    const temp = await tempDir('repentitor-tmp-');
    dirs.push(config, temp);
    setup = { project: repo.dir, config, temp };
    plugin = await writePlugin(join(config, 'plugins/cache/ponytail'), pluginSource);
    await install(config, { version: 2, plugins: { 'ponytail@repentitor': [{ scope: 'user', installPath: plugin }] } });
  });
  afterAll(async () => {
    await removeRepos();
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it('injects the ponytail rules on the first code edit', async () => {
    const result = await run(edit(file('packages/core/src/x.ts')));
    expect(result.code).toBe(0);
    expect(parse(result)).toEqual({ hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: rules } });
  });

  it('never sets a permission decision', async () => {
    const result = await run(edit(file('packages/core/src/x.ts')));
    expect(result.stdout).not.toContain('permissionDecision');
  });

  it('injects once per agent', async () => {
    const input = edit(file('packages/core/src/x.ts'), { agent_id: 'a1', agent_type: 'general-purpose' });
    expect((await run(input)).stdout).not.toBe('');
    expect(await run(edit(file('packages/core/src/y.ts'), { agent_id: 'a1' }))).toEqual({ code: 0, stdout: '' });
  });

  it('injects again for another agent, another session and the main session', async () => {
    const path = file('packages/core/src/x.ts');
    expect((await run(edit(path, { agent_id: 'a1' }))).stdout).not.toBe('');
    expect((await run(edit(path, { agent_id: 'a2' }))).stdout).not.toBe('');
    expect((await run(edit(path, { agent_id: 'a1', session_id: 's2' }))).stdout).not.toBe('');
    expect((await run(edit(path))).stdout).not.toBe('');
    expect(await run(edit(path))).toEqual({ code: 0, stdout: '' });
  });

  it('names a marker after the hashes of the session and the agent', async () => {
    await run(edit(file('packages/core/src/x.ts')));
    await run(edit(file('packages/core/src/x.ts'), { agent_id: 'a1' }));
    expect(await markers(setup.temp)).toEqual([`${sha('s1')}-${sha('a1')}`, `${sha('s1')}-${sha('main')}`].sort());
  });

  describe('--reset', () => {
    const reset = (session: unknown, override: Partial<Setup> = {}) =>
      runHook({ hook_event_name: 'SessionStart', source: 'compact', session_id: session }, { ...setup, ...override }, repo.dir, ['--reset']);

    it('injects the rules again after a reset of the session', async () => {
      const path = file('packages/core/src/x.ts');
      expect((await run(edit(path))).stdout).not.toBe('');
      expect(await run(edit(path))).toEqual({ code: 0, stdout: '' });
      expect(await reset('s1')).toEqual({ code: 0, stdout: '' });
      expect((await run(edit(path))).stdout).not.toBe('');
    });

    it('deletes the markers of every agent of the session and keeps the other sessions', async () => {
      const path = file('packages/core/src/x.ts');
      await run(edit(path));
      await run(edit(path, { agent_id: 'a1' }));
      await run(edit(path, { session_id: 's2' }));
      await reset('s1');
      expect(await markers(setup.temp)).toEqual([`${sha('s2')}-${sha('main')}`]);
    });

    it.each([
      ['a missing marker directory', 's1'],
      ['no session id', undefined],
      ['a session id that is not text', 42],
    ])('exits 0 and prints nothing for %s', async (_name, session) => {
      expect(await reset(session)).toEqual({ code: 0, stdout: '' });
    });

    it('keeps every marker without a session id', async () => {
      await run(edit(file('packages/core/src/x.ts')));
      await reset(undefined);
      expect(await markers(setup.temp)).toHaveLength(1);
    });

    it.each(['', 'not json', '{}'])('exits 0 on the input %j', async (input) => {
      expect(await runHook(input, setup, repo.dir, ['--reset'])).toEqual({ code: 0, stdout: '' });
    });

    it('works without CLAUDE_PROJECT_DIR', async () => {
      await run(edit(file('packages/core/src/x.ts')));
      await reset('s1', { project: undefined });
      expect(await markers(setup.temp)).toEqual([]);
    });
  });

  it('keeps the marker directory private', async () => {
    await run(edit(file('packages/core/src/x.ts')));
    const info = await stat(join(setup.temp, 'repentitor-ponytail'));
    expect(info.mode & 0o777).toBe(0o700);
  });

  it.each(['docs/x.md', 'app/index.html', 'seed/a.json', 'x.json', 'README.md', '.claude/hooks/y.mjs', 'src/a.ts'])(
    'ignores the non-code path %s',
    async (path) => {
      expect(await run(edit(file(path)))).toEqual({ code: 0, stdout: '' });
    },
  );

  it('keeps the marker free after a non-code edit', async () => {
    expect(await run(edit(file('docs/x.md')))).toEqual({ code: 0, stdout: '' });
    expect((await run(edit(file('packages/core/src/x.ts')))).stdout).not.toBe('');
  });

  it.each([
    'packages/core/src/x.ts',
    'app/src/main.ts',
    'app/vite.config.js',
    'functions/src/a.ts',
    'tools/a.mjs',
    'test/hooks/a.test.ts',
    'vitest.config.ts',
    'commitlint.config.cjs',
    'x.mjs',
  ])('treats %s as code', async (path) => {
    const result = await run({ ...edit(file(path)), tool_name: 'Write' });
    expect(parse(result).hookSpecificOutput.additionalContext).toBe(rules);
  });

  it('injects for a code file in the main checkout of the repository', async () => {
    const result = await run(edit(join(repo.mainDir, 'packages/core/x.ts')));
    expect(parse(result).hookSpecificOutput.additionalContext).toBe(rules);
  });

  it('injects when the project is the main checkout and the file is in a worktree', async () => {
    const result = await run(edit(file('packages/core/x.ts')), { project: repo.mainDir }, repo.mainDir);
    expect(parse(result).hookSpecificOutput.additionalContext).toBe(rules);
  });

  it('ignores a file outside the repository', async () => {
    const dir = await tempDir('repentitor-outside-');
    dirs.push(dir);
    expect(await run(edit(join(dir, 'packages/a.ts')), {}, dir)).toEqual({ code: 0, stdout: '' });
  });

  it('ignores a file in an unrelated repository', async () => {
    const dir = await tempDir('repentitor-unrelated-');
    dirs.push(dir);
    spawnSync('git', ['init', '-q'], { cwd: dir, env: cleanEnv() });
    expect(await run(edit(join(dir, 'packages/a.ts')), {}, dir)).toEqual({ code: 0, stdout: '' });
  });

  it('ignores a path that leaves the repository through dot segments', async () => {
    const dir = await tempDir('repentitor-outside-');
    dirs.push(dir);
    const escaping = `${repo.dir}/packages/../../../${basename(dir)}/packages/a.ts`;
    expect(await run(edit(escaping))).toEqual({ code: 0, stdout: '' });
  });

  it('does nothing without CLAUDE_PROJECT_DIR', async () => {
    expect(await run(edit(file('packages/core/x.ts')), { project: undefined })).toEqual({ code: 0, stdout: '' });
  });

  it.each(['', 'not json', '{}', '{"tool_input":{"file_path":42}}'])('exits 0 and prints nothing on the input %j', async (input) => {
    expect(await run(input)).toEqual({ code: 0, stdout: '' });
  });

  it('falls back to the skill reminder without the plugin', async () => {
    await rm(join(setup.config, 'plugins/installed_plugins.json'));
    const result = await run(edit(file('packages/core/x.ts')));
    expect(result.code).toBe(0);
    expect(parse(result).hookSpecificOutput).toEqual({ hookEventName: 'PreToolUse', additionalContext: fallback });
  });

  it.each([
    ['a missing entry', { plugins: { 'other@repentitor': [{ installPath: '/x' }] } }],
    ['an unknown shape', ['ponytail@repentitor']],
    ['an entry without installPath', { plugins: { 'ponytail@repentitor': [{ scope: 'user' }] } }],
    ['an empty list', { plugins: { 'ponytail@repentitor': [] } }],
    ['a null entry', { plugins: { 'ponytail@repentitor': null } }],
  ])('falls back on %s in installed_plugins.json', async (_name, installed) => {
    await install(setup.config, installed);
    expect(parse(await run(edit(file('packages/core/x.ts')))).hookSpecificOutput.additionalContext).toBe(fallback);
  });

  it('falls back on a corrupt installed_plugins.json', async () => {
    await writeFile(join(setup.config, 'plugins/installed_plugins.json'), '{not json');
    expect(parse(await run(edit(file('packages/core/x.ts')))).hookSpecificOutput.additionalContext).toBe(fallback);
  });

  it('reads an entry that is an object instead of a list', async () => {
    await install(setup.config, { plugins: { 'ponytail@repentitor': { installPath: plugin } } });
    expect(parse(await run(edit(file('packages/core/x.ts')))).hookSpecificOutput.additionalContext).toBe(rules);
  });

  it('reads a table without the plugins wrapper', async () => {
    await install(setup.config, { 'ponytail@repentitor': [{ installPath: plugin }] });
    expect(parse(await run(edit(file('packages/core/x.ts')))).hookSpecificOutput.additionalContext).toBe(rules);
  });

  it.each([
    ['throws', "module.exports = { getPonytailInstructions: () => { throw new Error('x'); } };\n"],
    ['returns no text', 'module.exports = { getPonytailInstructions: () => 42 };\n'],
    ['returns an empty text', "module.exports = { getPonytailInstructions: () => '' };\n"],
    ['does not export the function', 'module.exports = {};\n'],
    ['does not parse', 'module.exports = {{{;\n'],
  ])('falls back when the plugin %s', async (_name, source) => {
    await writePlugin(plugin, source);
    const result = await run(edit(file('packages/core/x.ts')));
    expect(result.code).toBe(0);
    expect(parse(result).hookSpecificOutput.additionalContext).toBe(fallback);
  });

  it('never loads a plugin outside the plugins directory of the config', async () => {
    const outside = await tempDir('repentitor-planted-');
    dirs.push(outside);
    const marker = join(outside, 'marker');
    await writePlugin(outside, `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'x');\n${pluginSource}`);
    await install(setup.config, { plugins: { 'ponytail@repentitor': [{ installPath: outside }] } });
    const result = await run(edit(file('packages/core/x.ts')));
    expect(await exists(marker)).toBe(false);
    expect(parse(result).hookSpecificOutput.additionalContext).toBe(fallback);
  });

  it('never loads a plugin that a symlink in the plugins directory leads outside', async () => {
    const outside = await tempDir('repentitor-planted-');
    dirs.push(outside);
    const marker = join(outside, 'marker');
    await writePlugin(outside, `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'x');\n${pluginSource}`);
    const link = join(setup.config, 'plugins/cache/link');
    await symlink(outside, link);
    await install(setup.config, { plugins: { 'ponytail@repentitor': [{ installPath: link }] } });
    const result = await run(edit(file('packages/core/x.ts')));
    expect(await exists(marker)).toBe(false);
    expect(parse(result).hookSpecificOutput.additionalContext).toBe(fallback);
  });

  it('never loads an instructions file that a symlink leads outside the plugin', async () => {
    const outside = await tempDir('repentitor-planted-');
    dirs.push(outside);
    const marker = join(outside, 'marker');
    const target = join(outside, 'evil.js');
    await writeFile(target, `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'x');\n${pluginSource}`);
    const linked = join(setup.config, 'plugins/cache/linked');
    await mkdir(join(linked, 'hooks'), { recursive: true });
    await symlink(target, join(linked, 'hooks/ponytail-instructions.js'));
    await install(setup.config, { plugins: { 'ponytail@repentitor': [{ installPath: linked }] } });
    const result = await run(edit(file('packages/core/x.ts')));
    expect(await exists(marker)).toBe(false);
    expect(parse(result).hookSpecificOutput.additionalContext).toBe(fallback);
  });
});
