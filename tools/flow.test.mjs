import { execFile, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { claim, formatStatus, listSlots, markReady, parseConfig, release, SLOT_CAP, slotsDir, staleLookup } from './flow.mjs';

const run = promisify(execFile);
const flowPath = fileURLToPath(new URL('./flow.mjs', import.meta.url));
const { stateDir } = parseConfig(readFileSync(new URL('../flow.config.json', import.meta.url), 'utf8'));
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
    expect(/** @type {{ reason: string }} */ (result).reason).toBe(`${extra} of ${SLOT_CAP} slots are held`);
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

  it('keeps a slot whose branch has a worktree', () => {
    const dir = freshDir();
    claim(dir, 1, 'chore/1-x', () => false);
    endStart(dir, 1);
    const worktrees = 'worktree /repo/.claude/worktrees/chore+1-x\nHEAD abc\nbranch refs/heads/chore/1-x';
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
  it('releases its own slot when the stale lookup throws', () => {
    const dir = freshDir();
    claim(dir, 1, 'chore/1-x', () => false);
    expect(() =>
      claim(dir, 2, 'chore/2-x', () => {
        throw new Error('gh failed');
      }),
    ).toThrow('gh failed');
    expect(listSlots(dir).map((slot) => slot.issue)).toEqual([1]);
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

  it('release removes a left rerun lock', () => {
    const dir = freshDir();
    mkdirSync(dir, { recursive: true });
    const lock = join(dir, '.9.rerun');
    writeFileSync(lock, '');
    release(dir, 9);
    expect(existsSync(lock)).toBe(false);
  });
});

describe('formatStatus', () => {
  it('formats the status', () => {
    const dir = freshDir();
    claim(dir, 1, 'chore/1-x', () => false);
    claim(dir, 2, 'chore/2-x', () => false);
    markReady(dir, 2);
    const lines = formatStatus(listSlots(dir)).split('\n');
    expect(lines[0]).toBe(`2 of ${SLOT_CAP} slots`);
    expect(lines[1]).toMatch(/^#1 chore\/1-x claimed \S+ starting$/);
    expect(lines[2]).toMatch(/^#2 chore\/2-x claimed \S+ ready$/);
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
