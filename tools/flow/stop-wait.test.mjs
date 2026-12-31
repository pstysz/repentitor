import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { cli, PrintedError, readLog, readStop, slotsDir, stopPath, usageText, worktreePath } from './flow.mjs';

const flowPath = fileURLToPath(new URL('./flow.mjs', import.meta.url));
const fixture = {
  slotCap: 5,
  stateDir: 'state',
  labels: { parked: 'paused', question: 'asks', priority: 'urgent' },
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
  const flow = (/** @type {number | undefined} */ minutes, /** @type {Record<string, string>} */ env = { CLAUDE_CODE_SESSION_ID: 'own' }) =>
    cli(['stop', '--wait', '--root', repo], env, read, 10, undefined, minutes);
  const log = () => readLog(stateRoot).map(({ action, reason }) => `${action} ${reason}`.replace(/since .*/, 'since'));
  return { repo, read, flow, reads, log, stop: () => readStop(stopPath(commonDir, stateDir)) };
}

/**
 * @param {string} outer
 */
function nestedTree(outer) {
  const base = mkdtempSync(join(tmpdir(), 'flow-nested-'));
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const nested = join(outer, 'nested');
  const calls = join(base, 'calls');
  mkdirSync(calls);
  const git = (/** @type {string[]} */ ...args) => {
    const { status, stdout } = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], {
      encoding: 'utf8',
      env,
    });
    expect(status).toBe(0);
    return stdout.trim();
  };
  git('init', '--quiet', '--template=', '--separate-git-dir', join(base, 'outer.git'), outer);
  git('-C', outer, 'commit', '--quiet', '--allow-empty', '-m', 'one');
  git('init', '--quiet', '--template=', '--separate-git-dir', join(base, 'nested.git'), nested);
  writeFileSync(join(nested, '.gitattributes'), 'a.txt filter=own\n');
  writeFileSync(join(nested, 'a.txt'), 'a\n');
  git('-C', nested, 'add', '.');
  git('-C', nested, 'commit', '--quiet', '-m', 'one');
  git('-C', outer, 'add', 'nested');
  const monitor = join(base, 'monitor');
  const filter = join(base, 'filter');
  writeFileSync(monitor, `#!/bin/sh\n: > '${join(calls, 'monitor')}'\nexit 1\n`, { mode: 0o755 });
  writeFileSync(filter, `#!/bin/sh\n: > '${join(calls, 'filter')}'\ncat\n`, { mode: 0o755 });
  git('-C', nested, 'config', 'core.fsmonitor', monitor);
  git('-C', nested, 'config', 'filter.own.clean', filter);
  expect(readdirSync(calls)).toEqual([]);
  let stamp = 1_000_000_000;
  /** @type {{ command: string, status: number | null, calls: string[] }[]} */
  const runs = [];
  return {
    runs,
    read: (/** @type {string[]} */ command) => {
      stamp += 1;
      utimesSync(join(nested, 'a.txt'), stamp, stamp);
      const { status, stdout } = spawnSync(/** @type {string} */ (command[0]), command.slice(1), { encoding: 'utf8', env });
      runs.push({ command: command.join(' '), status, calls: readdirSync(calls) });
      for (const name of readdirSync(calls)) rmSync(join(calls, name));
      return stdout.trim();
    },
    holds: () => ({
      entry: git('-C', outer, 'ls-files', '-s').startsWith('160000 '),
      monitor: git('-C', nested, 'config', '--get', 'core.fsmonitor') === monitor,
      filter: git('-C', nested, 'config', '--get', 'filter.own.clean') === filter,
    }),
    remove: () => rmSync(base, { recursive: true, force: true }),
  };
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

const folder = (/** @type {number} */ issue) => `<wt>/.claude/worktrees/chore+${issue}-x`;
const wt = (/** @type {number} */ issue) => `git -C ${folder(issue)}`;
const statusOf = (/** @type {number} */ issue) =>
  `git -c core.fsmonitor=false -C ${folder(issue)} status --porcelain --untracked-files=no --ignore-submodules=all`;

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
        [statusOf(2)]: ' M a.txt',
        [statusOf(3)]: '',
        [`${wt(3)} rev-parse HEAD`]: 'h3-later',
        [statusOf(4)]: '',
        [`${wt(4)} rev-list --count trunk..HEAD`]: '1',
      },
      () => [
        { issue: 1, status: 'busy' },
        { issue: 2, status: 'idle' },
        { issue: 3, status: 'idle' },
        { issue: 4, status: 'idle' },
      ],
    );
    const error = printed(() => flow(0));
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
    expect(flow(0).split('\n')).toEqual(['safe to shut down', 'slot - #1 - orphan', 'slot 2 #2 reviewed idle', 'slot 3 #3 - waiting']);
    expect(stop()).toBeDefined();
    expect(log()).toEqual(['stop stopped since', 'stop-wait safe']);
  });

  it('settles a clean idle slot whose HEAD equals the slot head', () => {
    const { flow } = waitRepo([{ issue: 1, head: 'h1' }], { [statusOf(1)]: '', [`${wt(1)} rev-parse HEAD`]: 'h1' }, () => [
      { issue: 1, status: 'idle' },
    ]);
    expect(flow(0)).toBe('safe to shut down\nslot - #1 - idle');
  });

  it('reads the status of a worktree with a nested repository entry only in its own repository', () => {
    const { repo, read } = waitRepo([{ issue: 1, head: 'h1' }], { [`${wt(1)} rev-parse HEAD`]: 'h1-later' }, () => [{ issue: 1, status: 'idle' }]);
    const tree = nestedTree(worktreePath(repo, 'chore/1-x'));
    try {
      const own = (/** @type {string[]} */ command) => (command.includes('status') ? tree.read(command) : read(command));
      printed(() => cli(['stop', '--wait', '--root', repo], { CLAUDE_CODE_SESSION_ID: 'own' }, own, 10, undefined, 0));
      expect(tree.runs.filter(({ status, calls }) => status !== 0 || calls.length > 0)).toEqual([]);
      expect(tree.runs).toHaveLength(1);
      expect(tree.holds()).toEqual({ entry: true, monitor: true, filter: true });
    } finally {
      tree.remove();
    }
  });

  it('keeps a resuming slot with a stored question working', () => {
    const { flow } = waitRepo([{ issue: 1, question: 'Which name?', resumedAt: new Date().toISOString() }], {}, () => []);
    const error = printed(() => flow(0));
    expect(error.message).toBe('still working after 0 min\nworking slot - #1 - resuming');
  });

  it('returns safe once the session turns from busy to idle', () => {
    let calls = 0;
    const { flow, reads, log } = waitRepo([{ issue: 1, worktree: false }], {}, () => {
      calls += 1;
      return [{ issue: 1, status: calls === 1 ? 'busy' : 'idle' }];
    });
    expect(flow(1)).toBe('safe to shut down\nslot - #1 - idle');
    expect(reads.filter((key) => key === 'claude agents --json')).toHaveLength(2);
    expect(log()).toEqual(['stop stopped since', 'stop-wait safe']);
  });

  it('refuses an unknown session state before it writes STOP', () => {
    const { flow, log, stop } = waitRepo([{ issue: 1 }], {}, () => []);
    const error = printed(() => flow(undefined, { CLAUDE_CODE_SESSION_ID: 'other' }));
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
    const error = printed(() => flow(1));
    expect(error.exitCode).toBe(1);
    expect(error.message).toBe(unknownLine);
    expect(stop()).toBeDefined();
    expect(log()).toEqual(['stop stopped since', 'stop-wait unknown']);
  });

  it('exits 0 with the settled slot in a child process', () => {
    const repo = mkdtempSync(join(tmpdir(), 'flow-stop-'));
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_') && name !== 'CLAUDE_CODE_SESSION_ID'));
    spawnSync('git', ['init', '--quiet', repo], { env });
    writeFileSync(join(repo, 'flow.config.json'), JSON.stringify(fixture));
    const dir = slotsDir(join(realpathSync(repo), '.git'), stateDir);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, '7.json'), JSON.stringify({ issue: 7, branch: 'chore/7-x', claimedAt, ready: true, pid: deadPid }));
    const bin = join(repo, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'claude'), "#!/bin/sh\necho '[]'\n", { mode: 0o755 });
    const { status, stdout } = spawnSync(process.execPath, [flowPath, 'stop', '--wait', '--root', repo], {
      encoding: 'utf8',
      env: { ...env, PATH: `${bin}:${env.PATH}` },
    });
    expect(status).toBe(0);
    expect(stdout.trim().split('\n')).toEqual(['safe to shut down', 'slot - #7 - orphan']);
  });
});

describe('stop usage', () => {
  const refuse = (/** @type {string[]} */ args) => () =>
    cli(args, {}, (command) => {
      throw new Error(`unexpected read: ${command.join(' ')}`);
    });

  it('refuses --timeout with the usage of stop', () => {
    expect(refuse(['stop', '--wait', '--timeout', '5'])).toThrow(usageText('stop'));
  });

  it('lists hold add, hold rm and stop with its wait options', () => {
    expect(usageText()).toMatch(/^usage: /);
    expect(usageText()).toContain('| hold add <issue>... | hold rm <issue>... |');
    expect(usageText()).toContain('| stop [--wait] |');
  });
});
