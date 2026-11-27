import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { claim, formatStatus, listSlots, markReady, release, slotsDir } from './flow.mjs';

const run = promisify(execFile);
const flowPath = fileURLToPath(new URL('./flow.mjs', import.meta.url));

function freshDir() {
  return join(mkdtempSync(join(tmpdir(), 'flow-')), 'flow', 'slots');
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
  `;
  const runs = claims.map(([issue, branch]) =>
    run(process.execPath, ['--input-type=module', '-e', script, dir, String(issue), branch, String(start)]),
  );
  return (await Promise.all(runs)).map(({ stdout }) => stdout.trim());
}

describe('slotsDir', () => {
  it('nests the slots in the git common dir', () => {
    expect(slotsDir('/repo/.git')).toBe('/repo/.git/flow/slots');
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

  it('refuses the sixth issue', () => {
    const dir = freshDir();
    for (const issue of [1, 2, 3, 4, 5]) claim(dir, issue, `chore/${issue}-x`, () => false);
    const result = claim(dir, 6, 'chore/6-x', () => false);
    expect(result).toMatchObject({ status: 'refused' });
    expect(/** @type {{ reason: string }} */ (result).reason).toContain('5 of 5');
    expect(listSlots(dir)).toHaveLength(5);
  });

  it('continues a rerun of the same branch before ready', () => {
    const dir = freshDir();
    claim(dir, 12, 'chore/12-x', () => false);
    expect(claim(dir, 12, 'chore/12-x', () => false)).toEqual({ status: 'rerun' });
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
    for (const issue of [1, 2, 3, 4, 5]) claim(dir, issue, `chore/${issue}-x`, () => false);
    expect(claim(dir, 6, 'chore/6-x', (issue) => issue === 3)).toEqual({ status: 'claimed' });
    expect(listSlots(dir).map((slot) => slot.issue)).toEqual([1, 2, 4, 5, 6]);
  });
});

describe('claim failure', () => {
  it('releases its own slot when the closed lookup throws', () => {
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
});

describe('formatStatus', () => {
  it('formats the status', () => {
    const dir = freshDir();
    claim(dir, 1, 'chore/1-x', () => false);
    claim(dir, 2, 'chore/2-x', () => false);
    markReady(dir, 2);
    const lines = formatStatus(listSlots(dir)).split('\n');
    expect(lines[0]).toBe('2 of 5 slots');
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

  it('caps parallel claims at 5', async () => {
    const dir = freshDir();
    const results = await claimInParallel(
      dir,
      [1, 2, 3, 4, 5, 6].map((issue) => [issue, `chore/${issue}-x`]),
    );
    const claimed = results.filter((status) => status === 'claimed').length;
    expect(claimed).toBeLessThanOrEqual(5);
    expect(listSlots(dir)).toHaveLength(claimed);
  });
});
