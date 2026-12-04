import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';

const hook = vi.hoisted(() => ({ path: '', reads: 0, at: 3, change: /** @type {(path: string) => void} */ (() => {}) }));

vi.mock('node:fs', async (importOriginal) => {
  const fs = /** @type {typeof import('node:fs')} */ (await importOriginal());
  return {
    ...fs,
    /**
     * @param {string} path
     * @param {...any} rest
     */
    readFileSync: (path, ...rest) => {
      if (path !== hook.path) return fs.readFileSync(path, ...rest);
      hook.reads += 1;
      const text = fs.readFileSync(path, ...rest);
      if (hook.reads === hook.at) hook.change(path);
      return text;
    },
  };
});

const { claim, cli, pausePath, withNamedLock, writePause } = await import('./flow.mjs');

const fixture = {
  slotCap: 5,
  stateDir: 'state',
  labels: { waiting: 'paused', needsOwner: 'asks', priority: 'urgent' },
  board: { statusField: 'Phase', inProgress: 'Doing' },
  baseRef: 'trunk',
  worktreeSetup: 'make setup',
  orderCommand: 'make order',
  milestoneCommand: 'make milestone',
  startCommand: 'make start',
  gateCommand: 'make gate',
  installCommand: 'make install',
  mainCheckCommand: 'make check',
  lockfile: 'deps.lock',
  planDir: '.plans',
  questionSkill: 'ask',
  commitSkill: 'commit',
  flowDir: 'lib/flow',
};
const { stateDir } = fixture;

afterEach(() => {
  vi.restoreAllMocks();
  hook.path = '';
});

/**
 * @param {string} path
 * @param {(path: string) => void} change
 * @param {number} [at]
 */
function arm(path, change, at = 3) {
  hook.path = path;
  hook.reads = 0;
  hook.at = at;
  hook.change = change;
}

/** @param {number} pid */
function slotsLock(pid) {
  const dir = join(mkdtempSync(join(tmpdir(), 'flow-wait-')), 'state', 'slots');
  mkdirSync(dir, { recursive: true });
  const lock = join(dir, '.lock');
  writeFileSync(lock, JSON.stringify({ pid, at: '2026-11-27T10:00:00.000Z' }));
  return { dir, lock };
}

it('a live holder past any wait does not make claim throw', () => {
  const { dir, lock } = slotsLock(process.pid);
  arm(lock, unlinkSync);
  vi.spyOn(Date, 'now').mockReturnValueOnce(0).mockReturnValue(Number.MAX_SAFE_INTEGER);
  expect(claim(dir, 12, 'chore/12-x', () => false, 5)).toEqual({ status: 'claimed' });
  expect(existsSync(lock)).toBe(false);
});

it('waits for a live holder of the flow lock and then claims', () => {
  const { dir, lock } = slotsLock(process.pid);
  arm(lock, unlinkSync);
  expect(claim(dir, 12, 'chore/12-x', () => false, 5)).toEqual({ status: 'claimed' });
  expect(hook.reads).toBe(3);
  expect(existsSync(lock)).toBe(false);
});

it('claims when a dead holder releases the flow lock before the recheck', () => {
  const { dir, lock } = slotsLock(/** @type {number} */ (spawnSync(process.execPath, ['-e', '']).pid));
  arm(lock, unlinkSync, 1);
  expect(claim(dir, 12, 'chore/12-x', () => false, 5)).toEqual({ status: 'claimed' });
  expect(hook.reads).toBe(2);
  expect(existsSync(lock)).toBe(false);
});

it('waits for a live holder of a named lock to release', () => {
  const root = mkdtempSync(join(tmpdir(), 'flow-wait-'));
  mkdirSync(join(root, 'locks'));
  const path = join(root, 'locks', 'main.json');
  writeFileSync(path, JSON.stringify({ issue: 3, branch: 'chore/3-x', pid: process.pid, at: '2026-11-27T10:00:00.000Z' }));
  arm(path, unlinkSync);
  expect(withNamedLock(root, 'main', { issue: 7, branch: 'chore/7-x' }, () => 'ran', { waitMs: Number.POSITIVE_INFINITY, pollMs: 10 })).toBe('ran');
  expect(hook.reads).toBe(3);
});

function pausedRepo() {
  const repo = mkdtempSync(join(tmpdir(), 'flow-cli-'));
  writeFileSync(join(repo, 'flow.config.json'), JSON.stringify(fixture));
  const commonDir = join(repo, '.git');
  const read = (/** @type {string[]} */ command) => {
    if (command.join(' ') === 'git rev-parse --path-format=absolute --git-common-dir') return commonDir;
    throw new Error(`unexpected read: ${command.join(' ')}`);
  };
  const path = pausePath(commonDir, stateDir);
  const record = writePause(path, 'main red');
  const wait = (/** @type {string} */ issue) => cli(['paused', issue, '--wait', '--root', repo], {}, read, 10);
  return { path, record, wait };
}

it('paused --wait returns once the pause is removed', () => {
  const { path, wait } = pausedRepo();
  arm(path, unlinkSync);
  expect(wait('-')).toBe('not paused');
  expect(hook.reads).toBe(4);
});

it('paused --wait returns once the pause allows the issue', () => {
  const { path, record, wait } = pausedRepo();
  arm(path, () => writeFileSync(path, JSON.stringify({ ...record, allow: 9 })));
  expect(wait('9')).toBe('allowed #9');
  expect(hook.reads).toBe(4);
});
