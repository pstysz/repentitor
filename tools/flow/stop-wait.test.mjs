import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { cli, PrintedError, readLog, readStop, slotsDir, stopPath, usageText, worktreePath } from './flow.mjs';

const flowPath = fileURLToPath(new URL('./flow.mjs', import.meta.url));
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
const unknownLine = 'session state unknown: run outside the sandbox';
const deadPid = /** @type {number} */ (spawnSync(process.execPath, ['-e', '']).pid);
const claimedAt = new Date(Date.now() - 90 * 60000).toISOString();

/**
 * @typedef {{ issue: number, number?: number, phase?: string, head?: string, question?: string, ready?: boolean, reserved?: boolean, resumedAt?: string, claimedAt?: string, worktree?: boolean }} SlotSpec
 * @typedef {{ issue: number, status: string }} SessionSpec
 */

/**
 * @param {SlotSpec[]} slots
 * @param {Record<string, string>} gitAnswers
 * @param {() => SessionSpec[]} sessions
 * @param {() => boolean} [ownListed]
 */
function waitRepo(slots, gitAnswers, sessions, ownListed = () => true) {
  const repo = mkdtempSync(join(tmpdir(), 'flow-stop-'));
  writeFileSync(join(repo, 'flow.config.json'), JSON.stringify(fixture));
  const commonDir = join(repo, '.git');
  const dir = slotsDir(commonDir, stateDir);
  mkdirSync(dir, { recursive: true });
  const worktree = (/** @type {number} */ issue) => worktreePath(repo, `chore/${issue}-x`);
  for (const { worktree: folder = true, ...spec } of slots) {
    if (folder) mkdirSync(worktree(spec.issue), { recursive: true });
    writeFileSync(
      join(dir, `${spec.issue}.json`),
      JSON.stringify({ branch: `chore/${spec.issue}-x`, claimedAt, ready: true, pid: deadPid, ...spec }),
    );
  }
  /** @type {string[]} */
  const reads = [];
  /** @type {Record<string, () => string>} */
  const table = {
    'git rev-parse --path-format=absolute --git-common-dir': () => commonDir,
    'claude agents --json': () =>
      JSON.stringify([
        ...(ownListed() ? [{ pid: 1, cwd: repo, sessionId: 'own', status: 'busy' }] : []),
        ...sessions().map(({ issue, status }) => ({ pid: 100 + issue, cwd: worktree(issue), sessionId: `s${issue}`, status })),
      ]),
    ...Object.fromEntries(Object.entries(gitAnswers).map(([key, answer]) => [key.replaceAll('<wt>', repo), () => answer])),
  };
  const read = (/** @type {string[]} */ command) => {
    const key = command.join(' ');
    reads.push(key);
    const answer = table[key];
    if (answer === undefined) throw new Error(`unexpected read: ${key}`);
    return answer();
  };
  const stateRoot = join(commonDir, stateDir);
  const flow = (/** @type {string[]} */ args, /** @type {Record<string, string>} */ env = { CLAUDE_CODE_SESSION_ID: 'own' }) =>
    cli(['stop', '--wait', ...args, '--root', repo], env, read, 10);
  const log = () => readLog(stateRoot).map(({ action, reason }) => `${action} ${reason}`.replace(/since .*/, 'since'));
  return { flow, reads, log, stop: () => readStop(stopPath(commonDir, stateDir)) };
}

/**
 * @param {() => unknown} run
 * @returns {PrintedError}
 */
function printed(run) {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(PrintedError);
    return /** @type {PrintedError} */ (error);
  }
  throw new Error('no error thrown');
}

const wt = (/** @type {number} */ issue) => `git -C <wt>/.claude/worktrees/chore+${issue}-x`;

describe('stop --wait', () => {
  it('times out with a working line per working slot and exit code 2', () => {
    const now = new Date().toISOString();
    const { flow, log, stop } = waitRepo(
      [
        { issue: 1, number: 1, phase: 'implemented', head: 'h1' },
        { issue: 2, number: 2, phase: 'implemented', head: 'h2' },
        { issue: 3, number: 3, phase: 'planned', head: 'h3' },
        { issue: 4 },
        { issue: 5, ready: false, reserved: true, claimedAt: now, worktree: false },
      ],
      {
        [`${wt(2)} status --porcelain --untracked-files=no`]: ' M a.txt',
        [`${wt(3)} status --porcelain --untracked-files=no`]: '',
        [`${wt(3)} rev-parse HEAD`]: 'h3-later',
        [`${wt(4)} status --porcelain --untracked-files=no`]: '',
        [`${wt(4)} rev-list --count trunk..HEAD`]: '1',
      },
      () => [
        { issue: 1, status: 'busy' },
        { issue: 2, status: 'idle' },
        { issue: 3, status: 'idle' },
        { issue: 4, status: 'idle' },
      ],
    );
    const error = printed(() => flow(['--timeout', '0']));
    expect(error.exitCode).toBe(2);
    expect(error.message.split('\n')).toEqual([
      'still working after 0 min',
      'working slot 1 #1 implemented busy',
      'working slot 2 #2 implemented uncommitted',
      'working slot 3 #3 planned commit after phase',
      'working slot - #4 - commit after phase',
      'working slot - #5 - starting',
    ]);
    expect(stop()).toBeDefined();
    expect(log()).toEqual(['stop stopped since', 'stop-wait timeout']);
  });

  it('settles an orphan, a slot without a worktree and a waiting slot with a stored question', () => {
    const { flow, log, stop } = waitRepo(
      [{ issue: 1 }, { issue: 2, number: 2, phase: 'reviewed', worktree: false }, { issue: 3, number: 3, question: 'Which name?' }],
      {},
      () => [
        { issue: 2, status: 'idle' },
        { issue: 3, status: 'waiting' },
      ],
    );
    expect(flow(['--timeout', '0']).split('\n')).toEqual([
      'safe to shut down',
      'slot - #1 - orphan',
      'slot 2 #2 reviewed idle',
      'slot 3 #3 - waiting',
    ]);
    expect(stop()).toBeDefined();
    expect(log()).toEqual(['stop stopped since', 'stop-wait safe']);
  });

  it('settles a clean idle slot whose HEAD equals the slot head', () => {
    const { flow } = waitRepo(
      [{ issue: 1, head: 'h1' }],
      { [`${wt(1)} status --porcelain --untracked-files=no`]: '', [`${wt(1)} rev-parse HEAD`]: 'h1' },
      () => [{ issue: 1, status: 'idle' }],
    );
    expect(flow(['--timeout', '0'])).toBe('safe to shut down\nslot - #1 - idle');
  });

  it('keeps a resuming slot with a stored question working', () => {
    const { flow } = waitRepo([{ issue: 1, question: 'Which name?', resumedAt: new Date().toISOString() }], {}, () => []);
    const error = printed(() => flow(['--timeout', '0']));
    expect(error.message).toBe('still working after 0 min\nworking slot - #1 - resuming');
  });

  it('returns safe once the session turns from busy to idle', () => {
    let calls = 0;
    const { flow, reads, log } = waitRepo([{ issue: 1, worktree: false }], {}, () => {
      calls += 1;
      return [{ issue: 1, status: calls === 1 ? 'busy' : 'idle' }];
    });
    expect(flow(['--timeout', '1'])).toBe('safe to shut down\nslot - #1 - idle');
    expect(reads.filter((key) => key === 'claude agents --json')).toHaveLength(2);
    expect(log()).toEqual(['stop stopped since', 'stop-wait safe']);
  });

  it('refuses an unknown session state before it writes STOP', () => {
    const { flow, log, stop } = waitRepo([{ issue: 1 }], {}, () => []);
    const error = printed(() => flow([], { CLAUDE_CODE_SESSION_ID: 'other' }));
    expect(error.exitCode).toBe(1);
    expect(error.message).toBe(unknownLine);
    expect(stop()).toBeUndefined();
    expect(log()).toEqual([]);
  });

  it('exits 1 and keeps STOP when the session state turns unknown during the wait', () => {
    let calls = 0;
    const { flow, log, stop } = waitRepo(
      [{ issue: 1 }],
      {},
      () => [{ issue: 1, status: 'busy' }],
      () => {
        calls += 1;
        return calls === 1;
      },
    );
    const error = printed(() => flow(['--timeout', '1']));
    expect(error.exitCode).toBe(1);
    expect(error.message).toBe(unknownLine);
    expect(stop()).toBeDefined();
    expect(log()).toEqual(['stop stopped since', 'stop-wait unknown']);
  });

  it('exits 2 with the working line in a child process', () => {
    const repo = mkdtempSync(join(tmpdir(), 'flow-stop-'));
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_') && name !== 'CLAUDE_CODE_SESSION_ID'));
    spawnSync('git', ['init', '--quiet', repo], { env });
    writeFileSync(join(repo, 'flow.config.json'), JSON.stringify(fixture));
    const dir = slotsDir(join(realpathSync(repo), '.git'), stateDir);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, '7.json'), JSON.stringify({ issue: 7, branch: 'chore/7-x', claimedAt, ready: true, pid: deadPid }));
    const bin = join(repo, 'bin');
    mkdirSync(bin);
    const sessions = JSON.stringify([{ pid: 1, cwd: worktreePath(realpathSync(repo), 'chore/7-x'), sessionId: 's7', status: 'busy' }]);
    writeFileSync(join(bin, 'claude'), `#!/bin/sh\necho '${sessions}'\n`, { mode: 0o755 });
    const { status, stdout } = spawnSync(process.execPath, [flowPath, 'stop', '--wait', '--timeout', '0', '--root', repo], {
      encoding: 'utf8',
      env: { ...env, PATH: `${bin}:${env.PATH}` },
    });
    expect(status).toBe(2);
    expect(stdout.trim().split('\n')).toEqual(['still working after 0 min', 'working slot - #7 - busy']);
  });
});

describe('stop usage', () => {
  const refuse = (/** @type {string[]} */ args) => () =>
    cli(args, {}, (command) => {
      throw new Error(`unexpected read: ${command.join(' ')}`);
    });

  it('refuses --timeout without --wait', () => {
    expect(refuse(['stop', '--timeout', '5'])).toThrow(/^usage:/);
  });

  it('refuses a timeout that is not a number of minutes of at least 0', () => {
    expect(refuse(['stop', '--wait', '--timeout', 'x'])).toThrow(/^usage:/);
    expect(refuse(['stop', '--wait', '--timeout', '-1'])).toThrow(/^usage:/);
    expect(refuse(['stop', '--wait', '--timeout=-1'])).toThrow(/^usage:/);
    expect(refuse(['stop', '--wait', '--timeout', ''])).toThrow(/^usage:/);
  });

  it('lists hold add, hold rm and stop with its wait options', () => {
    expect(usageText()).toMatch(/^usage: /);
    expect(usageText()).toContain('| hold add <issue>... | hold rm <issue>... |');
    expect(usageText()).toContain('| stop [--wait] [--timeout <minutes>] |');
  });
});
