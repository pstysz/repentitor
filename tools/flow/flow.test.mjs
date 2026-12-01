import { execFile, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { claim, formatStatus, listSlots, markReady, parseConfig, release, SLOT_CAP, slotsDir, staleLookup, unlock } from './flow.mjs';

const run = promisify(execFile);
const flowPath = fileURLToPath(new URL('./flow.mjs', import.meta.url));
const { stateDir } = parseConfig(readFileSync(new URL('../../flow.config.json', import.meta.url), 'utf8'));
const issues = Array.from({ length: SLOT_CAP }, (_, index) => index + 1);
const extra = SLOT_CAP + 1;

function freshDir() {
  return join(mkdtempSync(join(tmpdir(), 'flow-')), stateDir, 'slots');
}

/**
 * @param {string} dir
 * @param {number} issue
 */
function endStart(dir, issue) {
  const path = join(dir, `${issue}.json`);
  const { pid } = spawnSync(process.execPath, ['-e', '']);
  writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, 'utf8')), pid }));
}

/**
 * @param {string} dir
 * @param {number} issue
 * @param {string} branch
 */
function claimReservedInChild(dir, issue, branch) {
  const script = `
    import { claim } from ${JSON.stringify(flowPath)};
    const [dir, issue, branch] = process.argv.slice(1);
    console.log(claim(dir, Number(issue), branch, () => false, true).status);
  `;
  const { stdout } = spawnSync(process.execPath, ['--input-type=module', '-e', script, dir, String(issue), branch], { encoding: 'utf8' });
  expect(stdout.trim()).toBe('claimed');
}

/**
 * @param {string} worktrees
 * @returns {(command: string[]) => string}
 */
function fakeRead(worktrees) {
  return (command) => {
    const key = command.join(' ');
    if (key === 'git worktree list --porcelain') return worktrees;
    if (/^gh issue view \d+ --json state --jq \.state$/.test(key)) return 'OPEN';
    throw new Error(`unexpected read: ${key}`);
  };
}

/**
 * @param {string} dir
 * @param {[number, string][]} claims
 */
async function claimInParallel(dir, claims) {
  const start = Date.now() + 300;
  const script = `
    import { claim } from ${JSON.stringify(flowPath)};
    const [dir, issue, branch, start] = process.argv.slice(1);
    while (Date.now() < Number(start)) {}
    console.log(claim(dir, Number(issue), branch, () => false).status);
    while (Date.now() < Number(start) + 500) {}
  `;
  const runs = claims.map(([issue, branch]) =>
    run(process.execPath, ['--input-type=module', '-e', script, dir, String(issue), branch, String(start)]),
  );
  return (await Promise.all(runs)).map(({ stdout }) => stdout.trim());
}

describe('slotsDir', () => {
  it('nests the slots in the state dir of the git common dir', () => {
    expect(slotsDir('/repo/.git')).toBe(join('/repo/.git', stateDir, 'slots'));
  });
});

describe('parseConfig', () => {
  it('parses a valid file', () => {
    expect(parseConfig('{ "slotCap": 3, "stateDir": "state" }')).toEqual({ slotCap: 3, stateDir: 'state' });
  });

  it.each([
    ['a missing slotCap', '{ "stateDir": "flow" }', 'slotCap'],
    ['a zero slotCap', '{ "slotCap": 0, "stateDir": "flow" }', 'slotCap'],
    ['a non-integer slotCap', '{ "slotCap": 2.5, "stateDir": "flow" }', 'slotCap'],
    ['an empty stateDir', '{ "slotCap": 5, "stateDir": "" }', 'stateDir'],
    ['an absolute stateDir', '{ "slotCap": 5, "stateDir": "/flow" }', 'stateDir'],
  ])('rejects %s', (_name, text, key) => {
    expect(() => parseConfig(text)).toThrow(key);
  });
});

describe('claim', () => {
  it('claims a free issue', () => {
    const dir = freshDir();
    expect(claim(dir, 12, 'chore/12-x', () => false)).toEqual({ status: 'claimed' });
    const slots = listSlots(dir);
    expect(slots).toHaveLength(1);
    expect(slots[0]).toMatchObject({ issue: 12, branch: 'chore/12-x', ready: false });
  });

  it('refuses the issue over the cap', () => {
    const dir = freshDir();
    for (const issue of issues) claim(dir, issue, `chore/${issue}-x`, () => false);
    const result = claim(dir, extra, `chore/${extra}-x`, () => false);
    expect(result).toMatchObject({ status: 'refused' });
    expect(/** @type {{ reason: string }} */ (result).reason).toBe(`${SLOT_CAP} of ${SLOT_CAP} slots are held`);
    expect(listSlots(dir)).toHaveLength(SLOT_CAP);
  });

  it('continues a rerun of the same branch before ready', () => {
    const dir = freshDir();
    claim(dir, 12, 'chore/12-x', () => false);
    endStart(dir, 12);
    expect(claim(dir, 12, 'chore/12-x', () => false)).toEqual({ status: 'rerun' });
    expect(listSlots(dir)).toMatchObject([{ issue: 12, pid: process.pid }]);
  });

  it('refuses a same-branch claim while its start runs', () => {
    const dir = freshDir();
    claim(dir, 12, 'chore/12-x', () => false);
    const result = claim(dir, 12, 'chore/12-x', () => false);
    expect(result).toMatchObject({ status: 'refused' });
    expect(/** @type {{ reason: string }} */ (result).reason).toContain('starting');
  });

  it('refuses another branch', () => {
    const dir = freshDir();
    claim(dir, 12, 'chore/12-x', () => false);
    const result = claim(dir, 12, 'feat/12-y', () => false);
    expect(result).toMatchObject({ status: 'refused' });
    expect(/** @type {{ reason: string }} */ (result).reason).toContain('chore/12-x');
  });

  it('refuses a started issue', () => {
    const dir = freshDir();
    claim(dir, 12, 'chore/12-x', () => false);
    markReady(dir, 12);
    const result = claim(dir, 12, 'chore/12-x', () => false);
    expect(result).toMatchObject({ status: 'refused' });
    expect(/** @type {{ reason: string }} */ (result).reason).toContain('ready');
  });

  it('reaps closed issues', () => {
    const dir = freshDir();
    for (const issue of issues) claim(dir, issue, `chore/${issue}-x`, () => false);
    expect(claim(dir, extra, `chore/${extra}-x`, (slot) => slot.issue === 3)).toEqual({ status: 'claimed' });
    expect(listSlots(dir).map((slot) => slot.issue)).toEqual([...issues.filter((issue) => issue !== 3), extra]);
  });

  it('reaps a slot without a worktree whose start is gone', () => {
    const dir = freshDir();
    claim(dir, 1, 'chore/1-x', () => false);
    endStart(dir, 1);
    expect(claim(dir, 2, 'chore/2-x', staleLookup(fakeRead('')))).toEqual({ status: 'claimed' });
    expect(listSlots(dir).map((slot) => slot.issue)).toEqual([2]);
  });

  it('keeps a slot without a worktree whose start runs', () => {
    const dir = freshDir();
    claim(dir, 1, 'chore/1-x', () => false);
    expect(claim(dir, 2, 'chore/2-x', staleLookup(fakeRead('')))).toEqual({ status: 'claimed' });
    expect(listSlots(dir).map((slot) => slot.issue)).toEqual([1, 2]);
  });

  it('keeps a reserved slot without a worktree', () => {
    const dir = freshDir();
    claimReservedInChild(dir, 1, 'chore/1-x');
    expect(listSlots(dir)).toMatchObject([{ issue: 1, reserved: true }]);
    expect(claim(dir, 2, 'chore/2-x', staleLookup(fakeRead('')))).toEqual({ status: 'claimed' });
    expect(listSlots(dir).map((slot) => slot.issue)).toEqual([1, 2]);
  });

  it('frees a reserved slot of a closed issue', () => {
    const dir = freshDir();
    claimReservedInChild(dir, 1, 'chore/1-x');
    /** @param {string[]} command */
    const read = (command) => (command[0] === 'gh' && command[3] === '1' ? 'CLOSED' : fakeRead('')(command));
    expect(claim(dir, 2, 'chore/2-x', staleLookup(read))).toEqual({ status: 'claimed' });
    expect(listSlots(dir).map((slot) => slot.issue)).toEqual([2]);
  });

  it('a start takes over a reserved slot', () => {
    const dir = freshDir();
    claimReservedInChild(dir, 12, 'chore/12-x');
    expect(claim(dir, 12, 'chore/12-x', staleLookup(fakeRead('')))).toEqual({ status: 'claimed' });
    const [slot] = listSlots(dir);
    expect(slot).toMatchObject({ issue: 12, pid: process.pid });
    expect(slot).not.toHaveProperty('reserved');
  });

  it('refuses another branch on a reserved slot', () => {
    const dir = freshDir();
    claimReservedInChild(dir, 12, 'chore/12-x');
    const result = claim(dir, 12, 'feat/12-y', staleLookup(fakeRead('')));
    expect(result).toMatchObject({ status: 'refused' });
    expect(/** @type {{ reason: string }} */ (result).reason).toBe('issue 12 is held by chore/12-x, starting');
  });

  it('restarts an abandoned issue', () => {
    const dir = freshDir();
    claim(dir, 12, 'chore/12-x', () => false);
    markReady(dir, 12);
    endStart(dir, 12);
    expect(claim(dir, 12, 'chore/12-x', staleLookup(fakeRead('')))).toEqual({ status: 'claimed' });
    expect(listSlots(dir)).toMatchObject([{ issue: 12, ready: false, pid: process.pid }]);
  });

  it('keeps a stale slot changed since the snapshot', () => {
    const dir = freshDir();
    claim(dir, 1, 'chore/1-x', () => false);
    const path = join(dir, '1.json');
    const isStale = () => {
      writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, 'utf8')), claimedAt: 'later' }));
      return true;
    };
    expect(claim(dir, 2, 'chore/2-x', isStale)).toEqual({ status: 'claimed' });
    expect(listSlots(dir).map((slot) => slot.issue)).toEqual([1, 2]);
  });

  it('keeps a slot whose branch has a worktree', () => {
    const dir = freshDir();
    claim(dir, 1, 'chore/1-x', () => false);
    endStart(dir, 1);
    const worktrees = 'worktree /repo/.claude/worktrees/chore+1-x\nHEAD abc\nbranch refs/heads/chore/1-x';
    expect(claim(dir, 2, 'chore/2-x', staleLookup(fakeRead(worktrees)))).toEqual({ status: 'claimed' });
    expect(listSlots(dir).map((slot) => slot.issue)).toEqual([1, 2]);
  });

  it('keeps a slot whose worktree is detached in a rebase', () => {
    const dir = freshDir();
    claim(dir, 1, 'chore/1-x', () => false);
    markReady(dir, 1);
    endStart(dir, 1);
    const worktrees = 'worktree /repo/.claude/worktrees/chore+1-x\nHEAD abc\ndetached';
    expect(claim(dir, 2, 'chore/2-x', staleLookup(fakeRead(worktrees)))).toEqual({ status: 'claimed' });
    expect(listSlots(dir).map((slot) => slot.issue)).toEqual([1, 2]);
  });
});

describe('staleLookup', () => {
  it('reads the worktree list once for two slots', () => {
    /** @type {string[]} */
    const reads = [];
    const isStale = staleLookup((command) => {
      reads.push(command.join(' '));
      return fakeRead('')(command);
    });
    const { pid } = spawnSync(process.execPath, ['-e', '']);
    const slot = { claimedAt: '', ready: false, pid };
    expect(isStale({ ...slot, issue: 1, branch: 'chore/1-x' })).toBe(true);
    expect(isStale({ ...slot, issue: 2, branch: 'chore/2-x' })).toBe(true);
    expect(reads).toEqual(['git worktree list --porcelain']);
  });
});

describe('claim failure', () => {
  it('holds nothing when the stale lookup throws', () => {
    const dir = freshDir();
    claim(dir, 1, 'chore/1-x', () => false);
    expect(() =>
      claim(dir, 2, 'chore/2-x', () => {
        throw new Error('gh failed');
      }),
    ).toThrow('gh failed');
    expect(listSlots(dir).map((slot) => slot.issue)).toEqual([1]);
    expect(existsSync(join(dir, '.lock'))).toBe(false);
  });
});

describe('lock', () => {
  it('waits for the lock and then claims', () => {
    const dir = freshDir();
    mkdirSync(dir, { recursive: true });
    const lock = join(dir, '.lock');
    const holder = `
      const fs = require('node:fs');
      fs.writeFileSync(process.argv[1], JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
      setTimeout(() => fs.unlinkSync(process.argv[1]), 300);
    `;
    spawn(process.execPath, ['-e', holder, lock], { stdio: 'ignore' });
    const deadline = Date.now() + 5000;
    while (!existsSync(lock) && Date.now() < deadline) {}
    expect(existsSync(lock)).toBe(true);
    const startedAt = Date.now();
    expect(claim(dir, 12, 'chore/12-x', () => false)).toEqual({ status: 'claimed' });
    expect(Date.now() - startedAt).toBeGreaterThan(100);
    expect(existsSync(lock)).toBe(false);
  });

  it('refuses with the unlock hint when the lock stays held', { timeout: 8000 }, () => {
    const dir = freshDir();
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, '.lock'), JSON.stringify({ pid: process.ppid, at: '2026-11-27T10:00:00.000Z' }));
    expect(() => claim(dir, 12, 'chore/12-x', () => false)).toThrow(
      `flow lock held by pid ${process.ppid} since 2026-11-27T10:00:00.000Z. If that process is gone, run node tools/flow/flow.mjs unlock`,
    );
    expect(listSlots(dir)).toEqual([]);
  });

  it('unlock removes the lock and accepts a missing one', () => {
    const dir = freshDir();
    mkdirSync(dir, { recursive: true });
    const lock = join(dir, '.lock');
    writeFileSync(lock, '{}');
    expect(unlock(dir)).toBe(true);
    expect(existsSync(lock)).toBe(false);
    expect(unlock(dir)).toBe(false);
  });
});

describe('markReady', () => {
  it('marks its own slot ready', () => {
    const dir = freshDir();
    claim(dir, 12, 'chore/12-x', () => false);
    markReady(dir, 12);
    expect(listSlots(dir)).toMatchObject([{ issue: 12, ready: true }]);
  });

  it('markReady refuses a slot held by another process', () => {
    const dir = freshDir();
    claim(dir, 12, 'chore/12-x', () => false);
    endStart(dir, 12);
    expect(() => markReady(dir, 12)).toThrow('slot of issue 12 is not held by this process');
    expect(listSlots(dir)).toMatchObject([{ issue: 12, ready: false }]);
  });

  it('refuses a missing slot', () => {
    expect(() => markReady(freshDir(), 12)).toThrow('slot of issue 12 is not held by this process');
  });
});

describe('listSlots', () => {
  it('ignores temp files', () => {
    const dir = freshDir();
    claim(dir, 1, 'chore/1-x', () => false);
    writeFileSync(join(dir, '.7.1.abc.tmp'), '{}');
    expect(listSlots(dir).map((slot) => slot.issue)).toEqual([1]);
  });

  it('gives an empty list for a missing dir', () => {
    expect(listSlots(freshDir())).toEqual([]);
  });

  it('sorts by issue', () => {
    const dir = freshDir();
    mkdirSync(dir, { recursive: true });
    for (const issue of [10, 9, 100]) claim(dir, issue, `chore/${issue}-x`, () => false);
    expect(listSlots(dir).map((slot) => slot.issue)).toEqual([9, 10, 100]);
  });
});

describe('release', () => {
  it('releases a slot and accepts a missing one', () => {
    const dir = freshDir();
    claim(dir, 12, 'chore/12-x', () => false);
    expect(release(dir, 12)).toBe(true);
    expect(release(dir, 12)).toBe(false);
  });
});

describe('cli', () => {
  it('claims a reserved slot in the git common dir of the cwd', () => {
    const repo = mkdtempSync(join(tmpdir(), 'flow-cli-'));
    // A git hook sets GIT_DIR, which would point both commands at the real repository.
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
    spawnSync('git', ['init', '--quiet', repo], { env });
    const { status, stdout } = spawnSync(process.execPath, [flowPath, 'claim', '7', 'chore/7-x'], { cwd: repo, encoding: 'utf8', env });
    expect(status).toBe(0);
    expect(stdout.trim()).toBe('claimed');
    const dir = slotsDir(join(realpathSync(repo), '.git'));
    expect(listSlots(dir)).toMatchObject([{ issue: 7, branch: 'chore/7-x', reserved: true }]);
    expect(claim(dir, 8, 'chore/8-x', staleLookup(fakeRead('')))).toEqual({ status: 'claimed' });
    expect(listSlots(dir).map((slot) => slot.issue)).toEqual([7, 8]);
  });
});

describe('formatStatus', () => {
  it('formats the status', () => {
    const dir = freshDir();
    claim(dir, 1, 'chore/1-x', () => false);
    claim(dir, 2, 'chore/2-x', () => false);
    markReady(dir, 2);
    claim(dir, 3, 'chore/3-x', () => false, true);
    const lines = formatStatus(listSlots(dir)).split('\n');
    expect(lines[0]).toBe(`3 of ${SLOT_CAP} slots`);
    expect(lines[1]).toMatch(/^#1 chore\/1-x claimed \S+ starting$/);
    expect(lines[2]).toMatch(/^#2 chore\/2-x claimed \S+ ready$/);
    expect(lines[3]).toMatch(/^#3 chore\/3-x claimed \S+ reserved$/);
  });
});

describe('parallel claims', () => {
  it('gives one winner among parallel claims of one issue', async () => {
    const dir = freshDir();
    const results = await claimInParallel(dir, [
      [9, 'chore/9-a'],
      [9, 'chore/9-b'],
    ]);
    expect(results.filter((status) => status === 'claimed')).toHaveLength(1);
  });

  it('gives one winner among parallel claims of one branch', async () => {
    const dir = freshDir();
    const results = await claimInParallel(dir, [
      [9, 'chore/9-a'],
      [9, 'chore/9-a'],
    ]);
    expect(results.sort()).toEqual(['claimed', 'refused']);
  });

  it('gives one winner among parallel reruns of one branch', async () => {
    const dir = freshDir();
    claim(dir, 9, 'chore/9-a', () => false);
    endStart(dir, 9);
    const results = await claimInParallel(dir, [
      [9, 'chore/9-a'],
      [9, 'chore/9-a'],
    ]);
    expect(results.sort()).toEqual(['refused', 'rerun']);
  });

  it('caps parallel claims at the slot cap', async () => {
    const dir = freshDir();
    const results = await claimInParallel(
      dir,
      [...issues, extra].map((issue) => [issue, `chore/${issue}-x`]),
    );
    const claimed = results.filter((status) => status === 'claimed').length;
    expect(claimed).toBeLessThanOrEqual(SLOT_CAP);
    expect(listSlots(dir)).toHaveLength(claimed);
  });
});

/** @typedef {{ op: string, issue: number, branch: string }} ProbeOp */
/** @typedef {ProbeOp & { pid: number, result?: { status?: string, reason?: string, released?: boolean }, error?: { code?: string, message: string } }} ProbeResult */
/** @typedef {{ wt: string[], ops: ProbeOp[], expectClaimed?: number }} ProbeSetup */
/** @typedef {(dir: string, cleanup: (() => void)[]) => ProbeSetup} ProbeScenario */

const probeChild = `
const cfg = JSON.parse(process.env.PROBE_CFG);
const m = await import(cfg.mod);
const isStale = (slot) => {
  let dead = false;
  try { process.kill(slot.pid, 0); } catch (e) { dead = e.code === 'ESRCH'; }
  return dead && !cfg.wt.includes(slot.branch);
};
while (Date.now() < cfg.t0) {}
const out = { op: cfg.op, issue: cfg.issue, branch: cfg.branch, pid: process.pid };
try {
  if (cfg.op === 'release') out.result = { released: m.release(cfg.dir, cfg.issue) };
  else out.result = m.claim(cfg.dir, cfg.issue, cfg.branch, isStale);
} catch (e) {
  out.error = { code: e && e.code, message: String(e && e.message) };
}
console.log(JSON.stringify(out));
setTimeout(() => {}, 500);
`;

/** @param {number} issue */
const branchOf = (issue) => `chore/${issue}-x`;

/**
 * @param {number} issue
 * @returns {ProbeOp}
 */
const claimOp = (issue) => ({ op: 'claim', issue, branch: branchOf(issue) });

/**
 * @param {string} dir
 * @param {number} issue
 * @param {number} pid
 * @param {boolean} [ready]
 */
function probeSlot(dir, issue, pid, ready = false) {
  writeFileSync(join(dir, `${issue}.json`), JSON.stringify({ issue, branch: branchOf(issue), claimedAt: new Date().toISOString(), ready, pid }));
}

function deadPid() {
  return spawnSync(process.execPath, ['-e', '']).pid;
}

/** @param {(() => void)[]} cleanup */
function livePid(cleanup) {
  const helper = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
  cleanup.push(() => helper.kill('SIGKILL'));
  return /** @type {number} */ (helper.pid);
}

/** @type {[string, ProbeScenario][]} */
const probeScenarios = [
  ['six fresh claims', () => ({ wt: [], ops: [1, 2, 3, 4, 5, 6].map(claimOp), expectClaimed: Math.min(SLOT_CAP, 6) })],
  [
    'four live, two claim',
    (dir, cleanup) => {
      for (const issue of [101, 102, 103, 104]) probeSlot(dir, issue, livePid(cleanup));
      return { wt: [], ops: [201, 202].map(claimOp), expectClaimed: Math.min(Math.max(SLOT_CAP - 4, 0), 2) };
    },
  ],
  [
    'two reruns same',
    (dir) => {
      probeSlot(dir, 31, deadPid());
      return { wt: [branchOf(31)], ops: [claimOp(31), claimOp(31)] };
    },
  ],
  [
    'rerun vs reaper',
    (dir) => {
      probeSlot(dir, 41, deadPid());
      return { wt: [], ops: [claimOp(41), claimOp(42)] };
    },
  ],
  [
    'mixed',
    (dir, cleanup) => {
      for (const issue of [51, 52, 53]) probeSlot(dir, issue, deadPid());
      probeSlot(dir, 54, livePid(cleanup));
      return {
        wt: [],
        ops: [claimOp(51), claimOp(52), claimOp(61), claimOp(62), { op: 'release', issue: 53, branch: branchOf(53) }],
      };
    },
  ],
  [
    'abandoned ready',
    (dir) => {
      probeSlot(dir, 71, deadPid(), true);
      return { wt: [], ops: [claimOp(71)] };
    },
  ],
];

/**
 * @param {Record<string, unknown>} cfg
 * @returns {Promise<ProbeResult>}
 */
async function probeRun(cfg) {
  const { stdout } = await run(process.execPath, ['--input-type=module', '-e', probeChild], {
    env: { ...process.env, PROBE_CFG: JSON.stringify(cfg) },
  });
  return JSON.parse(/** @type {string} */ (stdout.trim().split('\n').pop()));
}

/**
 * @param {string} name
 * @param {string} dir
 * @param {ProbeResult[]} results
 * @param {number} [expectClaimed]
 * @returns {string[]}
 */
function probeBreaks(name, dir, results, expectClaimed) {
  const files = readdirSync(dir).filter((file) => /^\d+\.json$/.test(file));
  const slots = listSlots(dir);
  const breaks = [];
  if (files.length > SLOT_CAP) breaks.push(`I1 ${files.length} slot files over the cap`);
  const won = results.filter((result) => result.result?.status === 'claimed' || result.result?.status === 'rerun');
  for (const issue of new Set(won.map((result) => result.issue))) {
    const count = won.filter((result) => result.issue === issue).length;
    if (count > 1) breaks.push(`I2 issue ${issue} won by ${count} children`);
  }
  const released = new Set(results.filter((result) => result.op === 'release').map((result) => result.issue));
  for (const result of won.filter((candidate) => !released.has(candidate.issue))) {
    const slot = slots.find((candidate) => candidate.issue === result.issue);
    if (slot?.pid !== result.pid) breaks.push(`I3 issue ${result.issue} won by pid ${result.pid}, slot pid ${slot?.pid}`);
  }
  for (const result of results.filter((candidate) => candidate.error)) {
    breaks.push(`I4 ${result.op} ${result.issue}: ${result.error?.message}`);
  }
  const claimed = results.filter((result) => result.result?.status === 'claimed').length;
  if (expectClaimed !== undefined && claimed !== expectClaimed) breaks.push(`I5 claimed ${claimed}, expected ${expectClaimed}`);
  const first = results[0];
  if (name === 'abandoned ready' && (first?.result?.status === 'refused' || first?.error)) breaks.push('I6 abandoned issue refused');
  return breaks;
}

/**
 * @param {string} name
 * @param {ProbeScenario} setup
 * @returns {Promise<string[]>}
 */
async function probeOnce(name, setup) {
  const dir = freshDir();
  mkdirSync(dir, { recursive: true });
  /** @type {(() => void)[]} */
  const cleanup = [];
  try {
    const { wt, ops, expectClaimed } = setup(dir, cleanup);
    const t0 = Date.now() + 1000;
    const mod = pathToFileURL(flowPath).href;
    const results = await Promise.all(ops.map((op) => probeRun({ ...op, dir, mod, t0, wt })));
    return probeBreaks(name, dir, results, expectClaimed);
  } finally {
    for (const done of cleanup) done();
  }
}

describe('parallel invariants', () => {
  it.each(probeScenarios)('%s holds I1 to I6 in 3 runs', { timeout: 20000 }, async (name, setup) => {
    const runs = await Promise.all([1, 2, 3].map(() => probeOnce(name, setup)));
    expect(runs.flat()).toEqual([]);
  });
});
