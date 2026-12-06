import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { detect, MANAGERS } from './init.mjs';

const gitEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));

/**
 * @param {{ url?: string, originHead?: boolean, lockfiles?: string[], scripts?: Record<string, string>, answers?: Record<string, string> }} [options]
 */
function setup({ url = 'https://github.com/a/b.git', originHead = true, lockfiles = [], scripts, answers = {} } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'flow-init-')));
  const runIn = (/** @type {string[]} */ words) =>
    execFileSync(/** @type {string} */ (words[0]), words.slice(1), { cwd: root, env: gitEnv, encoding: 'utf8', stdio: 'pipe' }).trim();
  const git = (/** @type {string[]} */ ...args) => runIn(['git', ...args]);
  git('init', '--quiet', '-b', 'trunk');
  git(
    '-c',
    'user.name=Flow Test',
    '-c',
    'user.email=flow@example.com',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '--quiet',
    '--allow-empty',
    '-m',
    'one',
  );
  git('remote', 'add', 'origin', url);
  if (originHead) {
    git('update-ref', 'refs/remotes/origin/trunk', 'HEAD');
    git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/trunk');
  }
  for (const lockfile of lockfiles) writeFileSync(join(root, lockfile), '');
  if (scripts !== undefined) writeFileSync(join(root, 'package.json'), JSON.stringify({ scripts }));
  const read = (/** @type {string[]} */ words) => {
    if (words[0] === 'git') return runIn(words);
    const answer = answers[words.join(' ')];
    if (answer === undefined) throw new Error(`spawnSync ${words[0]} ENOENT`);
    return answer;
  };
  const flowPath = join(root, 'lib', 'flow', 'flow.mjs');
  return { root, read, flowPath, run: () => detect({ root, read, flowPath }) };
}

const [npm, pnpm, yarn, bun] =
  /** @type {[import('./init.mjs').Manager, import('./init.mjs').Manager, import('./init.mjs').Manager, import('./init.mjs').Manager]} */ (MANAGERS);

describe('MANAGERS', () => {
  it('lists the four package managers in spec order', () => {
    expect(MANAGERS).toEqual([
      { name: 'npm', lockfile: 'package-lock.json', install: 'npm ci' },
      { name: 'pnpm', lockfile: 'pnpm-lock.yaml', install: 'pnpm install --frozen-lockfile' },
      { name: 'yarn', lockfile: 'yarn.lock', install: 'yarn install --immutable' },
      { name: 'bun', lockfile: 'bun.lock', install: 'bun install --frozen-lockfile' },
    ]);
  });
});

describe('detect', () => {
  it('detects baseRef from origin/HEAD', () => {
    expect(setup().run().baseRef).toBe('origin/trunk');
  });

  it('detects no baseRef without origin/HEAD', () => {
    expect(setup({ originHead: false }).run()).not.toHaveProperty('baseRef');
  });

  it('detects the github tracker from an https origin', () => {
    expect(setup().run()['adapters.tracker']).toBe('github');
  });

  it('resolves an ssh alias origin with ssh -G', () => {
    const answers = { 'ssh -G alias': 'user git\nhostname github.com\nport 22' };
    expect(setup({ url: 'git@alias:a/b.git', answers }).run()['adapters.tracker']).toBe('github');
  });

  it('resolves an ssh url origin with ssh -G', () => {
    const answers = { 'ssh -G alias': 'hostname github.com' };
    expect(setup({ url: 'ssh://git@alias/a/b.git', answers }).run()['adapters.tracker']).toBe('github');
  });

  it('falls back to the literal ssh host when ssh -G fails', () => {
    expect(setup({ url: 'git@github.com:a/b.git' }).run()['adapters.tracker']).toBe('github');
  });

  it('fails on an origin host without a tracker adapter', () => {
    expect(() => setup({ url: 'https://gitlab.com/a/b.git' }).run()).toThrow('no tracker adapter for gitlab.com');
  });

  it('fails on an ssh alias that resolves to a host without a tracker adapter', () => {
    const answers = { 'ssh -G alias': 'hostname gitlab.com' };
    expect(() => setup({ url: 'git@alias:a/b.git', answers }).run()).toThrow('no tracker adapter for gitlab.com');
  });

  it('detects no tracker from a local path origin', () => {
    expect(setup({ url: '/srv/repo.git' }).run()).not.toHaveProperty(['adapters.tracker']);
  });

  it.each(MANAGERS)('detects $lockfile with its install command', ({ lockfile, install }) => {
    const detected = setup({ lockfiles: [lockfile] }).run();
    expect(detected.lockfile).toBe(lockfile);
    expect(detected.installCommand).toBe(install);
    expect(detected.worktreeSetup).toBe(install);
  });

  it('takes the first lockfile of the four that exists', () => {
    const detected = setup({ lockfiles: [bun.lockfile, yarn.lockfile, pnpm.lockfile] }).run();
    expect(detected.lockfile).toBe(pnpm.lockfile);
    expect(detected.installCommand).toBe(pnpm.install);
  });

  it('detects no lockfile and no install command without a lockfile', () => {
    const detected = setup({ scripts: { test: 'vitest' } }).run();
    expect(Object.keys(detected).filter((key) => key !== 'baseRef' && key !== 'adapters.tracker' && key !== 'flowDir')).toEqual([]);
  });

  it('detects the check script as the main check command', () => {
    const detected = setup({ lockfiles: [pnpm.lockfile], scripts: { check: 'x', test: 'y' } }).run();
    expect(detected.mainCheckCommand).toBe(`${pnpm.name} run check`);
  });

  it('detects the test script as the main check command without a check script', () => {
    expect(setup({ lockfiles: [npm.lockfile], scripts: { test: 'y' } }).run().mainCheckCommand).toBe('npm test');
  });

  it('detects no main check command without a check or test script', () => {
    const detected = setup({ lockfiles: [npm.lockfile], scripts: { build: 'x' } }).run();
    expect(detected).not.toHaveProperty('mainCheckCommand');
    expect(detected).not.toHaveProperty('gateCommand');
  });

  it('detects the gate script as the gate command', () => {
    expect(setup({ lockfiles: [yarn.lockfile], scripts: { gate: 'x', test: 'y' } }).run().gateCommand).toBe('yarn run gate');
  });

  it('uses the main check command as the gate command without a gate script', () => {
    const detected = setup({ lockfiles: [pnpm.lockfile], scripts: { check: 'x' } }).run();
    expect(detected.gateCommand).toBe(detected.mainCheckCommand);
    expect(detected.gateCommand).toBe(`${pnpm.name} run check`);
  });

  it('detects flowDir from a CLI inside the root', () => {
    expect(setup().run().flowDir).toBe('lib/flow');
  });

  it('detects no flowDir from a CLI outside the root', () => {
    const { root, read } = setup();
    const outside = join(realpathSync(mkdtempSync(join(tmpdir(), 'flow-init-cli-'))), 'flow.mjs');
    expect(detect({ root, read, flowPath: outside })).not.toHaveProperty('flowDir');
  });
});
