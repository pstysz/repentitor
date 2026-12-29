import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createHerdrRunner } from './adapters/herdr.mjs';
import { cli, listSlots, PHASES, readLog, readStop, slotsDir, stopPath, worktreePath, writeStop, writingExec } from './flow.mjs';
import {
  claimResume,
  collectFacts,
  formatRow,
  nextStep,
  openTab,
  RESUME_GRACE_MS,
  resume,
  resumePlan,
  sessionsKnown,
  slotState,
  tabName,
} from './resume.mjs';

const now = Date.parse('2026-12-01T12:00:00+01:00');
const minutes = (/** @type {number} */ count) => count * 60 * 1000;
const iso = (/** @type {number} */ time) => new Date(time).toISOString();
const worktree = '/repo/.claude/worktrees/chore+7-x';

/** @type {import('./flow.mjs').Slot} */
const slot = { issue: 7, branch: 'chore/7-x', claimedAt: iso(now - minutes(90)), ready: true, pid: 1 };

describe('RESUME_GRACE_MS', () => {
  it('is five minutes', () => {
    expect(RESUME_GRACE_MS).toBe(minutes(5));
  });
});

describe('nextStep', () => {
  const ready = { ...slot, phase: 'implemented' };
  const facts = { worktree: true, pr: 'none' };

  it('follows the pull request first', () => {
    expect(nextStep(ready, { ...facts, pr: 'MERGED' })).toBe('cleanup');
    expect(nextStep(ready, { ...facts, pr: 'CLOSED' })).toBe('owner');
    expect(nextStep(ready, { ...facts, pr: 'OPEN' })).toBe('checks');
    expect(nextStep({ ...ready, ready: false }, { worktree: false, pr: 'OPEN' })).toBe('checks');
  });

  it('starts a slot that is not ready or is reserved, with or without a worktree', () => {
    for (const worktree of [true, false]) {
      expect(nextStep({ ...ready, ready: false }, { worktree, pr: 'none' })).toBe('start');
      expect(nextStep({ ...ready, reserved: true }, { worktree, pr: 'none' })).toBe('start');
    }
  });

  it('gives the phase step for a slot cut off before ready whose start ended, with a worktree', () => {
    const { pid } = spawnSync(process.execPath, ['-e', '']);
    const cut = { ...ready, ready: false, pid };
    expect(nextStep(cut, facts)).toBe('review');
    expect(nextStep(cut, { worktree: false, pr: 'none' })).toBe('start');
    const { phase: _phase, ...withoutPhase } = cut;
    expect(nextStep(withoutPhase, facts)).toBe('start');
  });

  it('asks the owner when a ready slot has no worktree', () => {
    expect(nextStep(ready, { worktree: false, pr: 'none' })).toBe('owner');
  });

  it.each([
    ['merged', 'cleanup'],
    ['pr-open', 'checks'],
    ['reviewed', 'pr'],
    ['implemented', 'review'],
    ['planned', 'implement'],
    ['started', 'plan'],
  ])('maps the phase %s to %s', (phase, step) => {
    expect(nextStep({ ...slot, phase }, facts)).toBe(step);
  });

  it('plans a slot without a phase', () => {
    expect(nextStep(slot, facts)).toBe('plan');
  });

  it('plans a slot without a phase when the branch has no commit beyond the base', () => {
    expect(nextStep(slot, { ...facts, ahead: 0 })).toBe('plan');
  });

  it('implements a slot without a phase when the branch has commits beyond the base', () => {
    expect(nextStep(slot, { ...facts, ahead: 3 })).toBe('implement');
  });

  it('follows an open pull request over the commits of a slot without a phase', () => {
    expect(nextStep(slot, { ...facts, pr: 'OPEN', ahead: 3 })).toBe('checks');
  });

  it('keeps the phase step over the commits', () => {
    expect(nextStep({ ...slot, phase: 'started' }, { ...facts, ahead: 3 })).toBe('plan');
  });
});

describe('slotState', () => {
  const session = { pid: 11, cwd: '/elsewhere', status: 'busy' };

  it('gives the status of the session with the slot session id', () => {
    expect(slotState({ ...slot, sessionId: 's1' }, worktree, [{ ...session, sessionId: 's1', status: 'idle' }], now, false)).toBe('idle');
  });

  it('gives the status of a session in the worktree or below it', () => {
    expect(slotState(slot, worktree, [{ ...session, cwd: worktree, status: 'paused' }], now, false)).toBe('paused');
    expect(slotState(slot, worktree, [{ ...session, cwd: `${worktree}/app` }], now, false)).toBe('busy');
  });

  it('does not match a sibling folder with the same prefix', () => {
    expect(slotState(slot, worktree, [{ ...session, cwd: `${worktree}-old` }], now, false)).toBe('orphan');
  });

  it('does not match a session without an id to a slot without one', () => {
    expect(slotState(slot, worktree, [session], now, false)).toBe('orphan');
  });

  it('gives starting while the start runs', () => {
    expect(slotState(slot, worktree, [], now, true)).toBe('starting');
  });

  it('gives starting to a reserved slot inside the grace time and orphan after it', () => {
    const reserved = { ...slot, ready: false, reserved: true };
    expect(slotState({ ...reserved, claimedAt: iso(now - minutes(1)) }, worktree, [], now, false)).toBe('starting');
    expect(slotState({ ...reserved, claimedAt: iso(now - minutes(6)) }, worktree, [], now, false)).toBe('orphan');
  });

  it('gives the session status to a reserved slot inside the grace time', () => {
    const reserved = { ...slot, reserved: true, claimedAt: iso(now - minutes(1)) };
    expect(slotState(reserved, worktree, [{ ...session, cwd: worktree }], now, false)).toBe('busy');
  });

  it('gives resuming inside the grace time and orphan after it', () => {
    expect(slotState({ ...slot, resumedAt: iso(now - minutes(4)) }, worktree, [], now, false)).toBe('resuming');
    expect(slotState({ ...slot, resumedAt: iso(now - minutes(6)) }, worktree, [], now, false)).toBe('orphan');
  });

  it('gives the status of a new session with the tab name of a slot resumed past the grace time', () => {
    const resumed = { ...slot, sessionId: 's1', resumedAt: iso(now - minutes(6)) };
    const fallback = { pid: 12, cwd: '/repo', sessionId: 'new', name: '7-x', status: 'idle' };
    expect(slotState(resumed, worktree, [fallback], now, false)).toBe('idle');
    expect(slotState(resumed, worktree, [{ ...fallback, name: '8-x' }], now, false)).toBe('orphan');
  });

  it('gives ? when the session list is unknown', () => {
    expect(slotState({ ...slot, sessionId: 's1' }, worktree, undefined, now, true)).toBe('?');
  });
});

describe('sessionsKnown', () => {
  it('is false when the own session is missing from the list', () => {
    expect(sessionsKnown([], 's1')).toBe(false);
  });

  it('is true when the own session is listed', () => {
    expect(sessionsKnown([{ pid: 1, cwd: '/', sessionId: 's1', status: 'busy' }], 's1')).toBe(true);
  });

  it('trusts the list without an own session id', () => {
    expect(sessionsKnown([], undefined)).toBe(true);
  });

  it('is false for a failed read', () => {
    expect(sessionsKnown(undefined, undefined)).toBe(false);
  });
});

describe('collectFacts', () => {
  const tracker = { pullRequestState: (/** @type {string} */ branch) => (branch === 'chore/7-x' ? 'OPEN' : 'none') };

  it('reads the commit of an existing worktree and the pull request', () => {
    const folder = mkdtempSync(join(tmpdir(), 'flow-facts-'));
    /** @type {string[][]} */
    const reads = [];
    const read = (/** @type {string[]} */ command) => {
      reads.push(command);
      return 'abc1234 1764586800';
    };
    expect(collectFacts(slot, folder, read, tracker)).toEqual({ worktree: true, pr: 'OPEN', commit: 'abc1234 1764586800' });
    expect(reads).toEqual([['git', '-C', folder, 'log', '-1', '--format=%h %ct']]);
  });

  it('reads nothing for a missing worktree without a tracker', () => {
    const read = () => {
      throw new Error('unexpected read');
    };
    expect(collectFacts(slot, join(tmpdir(), 'flow-facts-missing'), read)).toEqual({ worktree: false, pr: 'none', commit: '' });
  });
});

describe('formatRow', () => {
  it('formats a full row', () => {
    const full = { ...slot, number: 2, group: 'parent:5', phase: 'planned', heartbeat: iso(now - minutes(3) - 30000) };
    const facts = { worktree: true, pr: 'none', commit: `abc1234 ${(now - minutes(125)) / 1000}` };
    expect(formatRow(full, 'busy', facts, now)).toBe('#7 slot 2 parent:5 chore/7-x planned busy abc1234 2h heartbeat 3m');
  });

  it('formats a row without a worktree, a number or a group', () => {
    expect(formatRow(slot, 'orphan', { worktree: false, pr: 'none', commit: '' }, now)).toBe('#7 slot - - chore/7-x - orphan - heartbeat -');
  });

  it('adds the queued mark to a queued slot row', () => {
    expect(formatRow({ ...slot, queued: true }, 'orphan', { worktree: false, pr: 'none', commit: '' }, now)).toBe(
      '#7 slot - - chore/7-x - orphan - heartbeat - queued',
    );
  });

  it('marks the row of the slot the caller holds', () => {
    expect(formatRow(slot, 'orphan', { worktree: false, pr: 'none', commit: '' }, now, true)).toBe(
      '#7 slot - - chore/7-x - orphan - heartbeat - this-session',
    );
  });

  it('keeps the queued mark last on the own row', () => {
    expect(formatRow({ ...slot, queued: true }, 'orphan', { worktree: false, pr: 'none', commit: '' }, now, true)).toBe(
      '#7 slot - - chore/7-x - orphan - heartbeat - this-session queued',
    );
  });
});

describe('resumePlan', () => {
  it('opens the orphan slots and skips the rest with their state', () => {
    const other = { ...slot, issue: 8, branch: 'chore/8-x' };
    expect(resumePlan([slot, other], ['orphan', 'busy'])).toEqual({ open: [slot], skip: [{ slot: other, state: 'busy' }] });
  });
});

/** @typedef {ReturnType<import('./adapters/index.mjs').Sessions['list']>} SessionList */
/** @typedef {{ name: string, folder: string, prompt: string, resume?: string }} Worker */

/**
 * @param {Partial<import('./flow.mjs').Slot>[]} slots
 */
function resumeRepo(slots) {
  const mainRoot = mkdtempSync(join(tmpdir(), 'flow-resume-'));
  const commonDir = join(mainRoot, '.git');
  const dir = slotsDir(commonDir, 'state');
  const stopFile = stopPath(commonDir, 'state');
  mkdirSync(dir, { recursive: true });
  const { pid } = spawnSync(process.execPath, ['-e', '']);
  for (const fields of slots) {
    const issue = fields.issue ?? 7;
    const full = { issue, branch: `chore/${issue}-x`, claimedAt: iso(now - minutes(90)), ready: true, pid, ...fields };
    writeFileSync(join(dir, `${issue}.json`), JSON.stringify(full));
  }
  writeStop(stopFile);
  /** @type {SessionList} */
  const own = [{ pid: 1, cwd: mainRoot, sessionId: 'own', status: 'busy' }];
  /** @type {(Worker & { stopped: boolean, resumedAt: string | undefined })[]} */
  const starts = [];
  /** @type {string[]} */
  const printed = [];
  /** @type {Record<number, () => void>} */
  const beforeStart = {};
  const runner = {
    start: (/** @type {Parameters<import('./adapters/index.mjs').Runner['start']>[0]} */ input) => {
      const worker = /** @type {Worker} */ (input);
      const issue = Number(worker.prompt.split(' ').at(-1));
      beforeStart[issue]?.();
      starts.push({ ...worker, stopped: existsSync(stopFile), resumedAt: listSlots(dir).find((held) => held.issue === issue)?.resumedAt });
      return undefined;
    },
    send() {},
    kill() {},
    foreground: () => undefined,
    self: () => undefined,
    disableRevive() {},
    rename() {},
  };
  /**
   * @param {{ list?: SessionList, at?: number, dryRun?: boolean, sessions?: import('./adapters/index.mjs').Sessions }} [options]
   */
  const run = ({ list = own, at = now, dryRun = false, sessions = { list: () => list, loginExpiresAt: () => undefined } } = {}) =>
    resume({ dir, stopFile, mainRoot, runner, sessions, ownId: 'own', now: at, dryRun, print: (line) => printed.push(line) });
  return { mainRoot, dir, stopFile, own, starts, printed, beforeStart, run };
}

describe('claimResume', () => {
  it('lets one run own a slot inside the grace time', () => {
    const { dir } = resumeRepo([{ issue: 7 }]);
    expect(claimResume(dir, 7, now)).toBe(true);
    expect(listSlots(dir)[0]?.resumedAt).toBe(iso(now));
    expect(claimResume(dir, 7, now + minutes(1))).toBe(false);
    expect(listSlots(dir)[0]?.resumedAt).toBe(iso(now));
    expect(claimResume(dir, 7, now + minutes(6))).toBe(true);
  });

  it('refuses a slot that is no longer held', () => {
    const { dir } = resumeRepo([]);
    expect(claimResume(dir, 7, now)).toBe(false);
    expect(listSlots(dir)).toEqual([]);
  });
});

describe('tabName', () => {
  it('drops the type of the branch', () => {
    expect(tabName('feat/3-a')).toBe('3-a');
  });
});

describe('openTab', () => {
  it('starts the tab of a slot once inside the grace time', () => {
    const { mainRoot, dir, starts, run } = resumeRepo([{ issue: 7, sessionId: 's7' }]);
    run();
    expect(starts).toHaveLength(1);
    const runner = { start: vi.fn(), send() {}, kill() {}, foreground: () => undefined, self: () => undefined, disableRevive() {}, rename() {} };
    const held = /** @type {import('./flow.mjs').Slot} */ (listSlots(dir)[0]);
    expect(openTab({ dir, mainRoot, runner, now: now + minutes(1) }, held)).toBe(false);
    expect(runner.start).not.toHaveBeenCalled();
  });

  it('stores the terminal of the new tab in the slot', () => {
    const { mainRoot, dir } = resumeRepo([{ issue: 7, terminal: 't-old' }]);
    const runner = {
      start: () => 't-new',
      send() {},
      kill() {},
      foreground: () => undefined,
      self: () => undefined,
      disableRevive() {},
      rename() {},
    };
    const held = /** @type {import('./flow.mjs').Slot} */ (listSlots(dir)[0]);
    expect(openTab({ dir, mainRoot, runner, now }, held)).toBe(true);
    expect(listSlots(dir)[0]?.terminal).toBe('t-new');
  });

  it('passes the group of the slot with the name from groups.json', () => {
    const { mainRoot, dir } = resumeRepo([{ issue: 7 }]);
    writeFileSync(join(dirname(dir), 'groups.json'), JSON.stringify({ 'parent:5': { name: 'Feature' } }));
    const start = vi.fn();
    const runner = { start, send() {}, kill() {}, foreground: () => undefined, self: () => undefined, disableRevive() {}, rename() {} };
    const held = /** @type {import('./flow.mjs').Slot} */ (listSlots(dir)[0]);
    openTab({ dir, mainRoot, runner, now }, { ...held, group: 'parent:5' });
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ group: { key: 'parent:5', name: 'Feature' } }));
  });

  it('passes the key as the name when groups.json has no name for it', () => {
    const { mainRoot, dir } = resumeRepo([{ issue: 7 }]);
    const start = vi.fn();
    const runner = { start, send() {}, kill() {}, foreground: () => undefined, self: () => undefined, disableRevive() {}, rename() {} };
    const held = /** @type {import('./flow.mjs').Slot} */ (listSlots(dir)[0]);
    openTab({ dir, mainRoot, runner, now }, { ...held, group: 'parent:5' });
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ group: { key: 'parent:5', name: 'parent:5' } }));
  });

  it('passes the args to the runner start', () => {
    const { mainRoot, dir } = resumeRepo([{ issue: 7 }]);
    const start = vi.fn();
    const runner = { start, send() {}, kill() {}, foreground: () => undefined, self: () => undefined, disableRevive() {}, rename() {} };
    const held = /** @type {import('./flow.mjs').Slot} */ (listSlots(dir)[0]);
    openTab({ dir, mainRoot, runner, now, args: ['--model', 'm-1'] }, held);
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ args: ['--model', 'm-1'] }));
  });

  it('starts the tab with a passed answer after the issue number', () => {
    const { mainRoot, dir } = resumeRepo([{ issue: 7, sessionId: 's7' }]);
    const start = vi.fn();
    const runner = { start, send() {}, kill() {}, foreground: () => undefined, self: () => undefined, disableRevive() {}, rename() {} };
    const held = /** @type {import('./flow.mjs').Slot} */ (listSlots(dir)[0]);
    openTab({ dir, mainRoot, runner, now }, held, 'Take "A" {x} $HOME');
    expect(start).toHaveBeenCalledWith(
      expect.objectContaining({ resume: 's7', prompt: '/flow:flow-resume 7 Owner answer to the stored question: Take "A" {x} $HOME' }),
    );
  });

  it('starts the tab of a slot record with an answer field with no answer in the prompt', () => {
    const fields = { answer: 'Take A', answerAt: iso(now - minutes(20)) };
    const { mainRoot, dir } = resumeRepo([{ issue: 7, sessionId: 's7', ...fields }]);
    const start = vi.fn();
    const runner = { start, send() {}, kill() {}, foreground: () => undefined, self: () => undefined, disableRevive() {}, rename() {} };
    const held = /** @type {import('./flow.mjs').Slot} */ (listSlots(dir)[0]);
    expect(held).toMatchObject(fields);
    openTab({ dir, mainRoot, runner, now }, held);
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ resume: 's7', prompt: '/flow:flow-resume 7' }));
  });

  it('passes no group for a slot without one', () => {
    const { mainRoot, dir } = resumeRepo([{ issue: 7 }]);
    const start = vi.fn();
    const runner = { start, send() {}, kill() {}, foreground: () => undefined, self: () => undefined, disableRevive() {}, rename() {} };
    const held = /** @type {import('./flow.mjs').Slot} */ (listSlots(dir)[0]);
    openTab({ dir, mainRoot, runner, now }, held);
    expect(start.mock.calls[0]?.[0]).not.toHaveProperty('group');
  });
});

describe('resume failures and races', () => {
  it('keeps going after a failed tab, clears its resumedAt and throws at the end', () => {
    const { dir, starts, printed, beforeStart, run } = resumeRepo([{ issue: 7 }, { issue: 8 }, { issue: 9 }]);
    beforeStart[8] = () => {
      throw new Error('boom');
    };
    expect(() => run()).toThrow('tabs failed: 1, tabs opened: 2');
    expect(starts.map((start) => start.name)).toEqual(['7-x', '9-x']);
    expect(printed).toEqual(['failed #8: boom']);
    expect(listSlots(dir).map((held) => held.resumedAt)).toEqual([iso(now), undefined, iso(now)]);
  });

  it('retries a failed slot on the next run at once', () => {
    const { starts, beforeStart, run } = resumeRepo([{ issue: 8 }]);
    beforeStart[8] = () => {
      throw new Error('boom');
    };
    expect(() => run()).toThrow('tabs failed: 1, tabs opened: 0');
    delete beforeStart[8];
    expect(run()).toBe(1);
    expect(starts.map((start) => start.name)).toEqual(['8-x']);
  });

  it('counts a herdr tab.new error as a failed tab and clears its resumedAt', () => {
    const { dir, stopFile, mainRoot, own, printed } = resumeRepo([{ issue: 7 }]);
    const exec = {
      read: () => JSON.stringify({ labels: { space: 's' } }),
      write: () => JSON.stringify({ error: 'space s is gone' }),
    };
    const runner = createHerdrRunner(exec, 'space', 't-1');
    const options = {
      dir,
      stopFile,
      mainRoot,
      runner,
      sessions: { list: () => own, loginExpiresAt: () => undefined },
      ownId: 'own',
      now,
      dryRun: false,
    };
    expect(() => resume({ ...options, print: (line) => printed.push(line) })).toThrow('tabs failed: 1, tabs opened: 0');
    expect(printed).toEqual(['failed #7: herdr runner: tab.new failed: "space s is gone"']);
    expect(listSlots(dir)[0]).not.toHaveProperty('resumedAt');
  });

  it('opens one tab per slot when a second run starts while the first runs', () => {
    const { starts, printed, beforeStart, run } = resumeRepo([{ issue: 7 }, { issue: 8 }]);
    /** @type {number[]} */
    const inner = [];
    beforeStart[7] = () => {
      delete beforeStart[7];
      inner.push(run());
    };
    expect(run()).toBe(1);
    expect(inner).toEqual([1]);
    expect(starts.map((start) => start.name).sort()).toEqual(['7-x', '8-x']);
    expect(printed).toEqual(['skip #7 resuming', 'skip #8 resuming']);
  });
});

describe('resume', () => {
  it('throws before it removes STOP or opens a tab when the own session is not listed', () => {
    const { dir, stopFile, starts, run } = resumeRepo([{ issue: 7 }]);
    expect(() => run({ list: [] })).toThrow('session state unknown: run outside the sandbox');
    expect(existsSync(stopFile)).toBe(true);
    expect(starts).toEqual([]);
    expect(listSlots(dir)[0]).not.toHaveProperty('resumedAt');
  });

  it('throws before it removes STOP when the session list fails', () => {
    const { stopFile, starts, run } = resumeRepo([{ issue: 7 }]);
    const sessions = {
      list: () => {
        throw new Error('spawnSync claude ENOENT');
      },
      loginExpiresAt: () => undefined,
    };
    expect(() => run({ sessions })).toThrow('session state unknown: run outside the sandbox');
    expect(existsSync(stopFile)).toBe(true);
    expect(starts).toEqual([]);
  });

  it('removes STOP before the first tab', () => {
    const { stopFile, starts, run } = resumeRepo([{ issue: 7 }]);
    expect(run()).toBe(1);
    expect(existsSync(stopFile)).toBe(false);
    expect(starts.map((start) => start.stopped)).toEqual([false]);
  });

  it('removes STOP when no slot is held', () => {
    const { stopFile, run } = resumeRepo([]);
    expect(run()).toBe(0);
    expect(readStop(stopFile)).toBeUndefined();
  });

  it('records resumedAt and then opens a tab in the main root per orphan', () => {
    const { mainRoot, dir, starts, run } = resumeRepo([{ issue: 7, sessionId: 's7' }, { issue: 8 }]);
    expect(run()).toBe(2);
    expect(listSlots(dir).map((held) => held.resumedAt)).toEqual([iso(now), iso(now)]);
    expect(starts).toStrictEqual([
      { name: '7-x', folder: mainRoot, prompt: '/flow:flow-resume 7', resume: 's7', stopped: false, resumedAt: iso(now) },
      { name: '8-x', folder: mainRoot, prompt: '/flow:flow-resume 8', stopped: false, resumedAt: iso(now) },
    ]);
  });

  /** @type {[string, Partial<import('./flow.mjs').Slot>][]} */
  const killed = [
    ...PHASES.map((phase) => /** @type {[string, Partial<import('./flow.mjs').Slot>]} */ ([phase, { phase }])),
    ['reserved', { ready: false, reserved: true }],
  ];

  it.each(killed)('opens one tab for a killed %s slot until its session is back or the grace time ends', (_name, fields) => {
    const { mainRoot, starts, own, run } = resumeRepo([{ issue: 7, sessionId: 's7', ...fields }]);
    expect(run()).toBe(1);
    expect(run()).toBe(0);
    const back = { pid: 2, cwd: worktreePath(mainRoot, 'chore/7-x'), sessionId: 's7', status: 'busy' };
    expect(run({ at: now + minutes(6), list: [...own, back] })).toBe(0);
    expect(run({ at: now + minutes(6) })).toBe(1);
    expect(starts.map((start) => start.prompt)).toEqual(['/flow:flow-resume 7', '/flow:flow-resume 7']);
  });

  it('finds a returned session without an id by its worktree', () => {
    const { mainRoot, own, run } = resumeRepo([{ issue: 7, ready: false, reserved: true }]);
    expect(run()).toBe(1);
    const back = { pid: 2, cwd: worktreePath(mainRoot, 'chore/7-x'), status: 'idle' };
    expect(run({ at: now + minutes(6), list: [...own, back] })).toBe(0);
  });

  it('opens no tab while the fallback session of a resumed slot has not recorded itself', () => {
    const { mainRoot, starts, own, printed, run } = resumeRepo([{ issue: 7, sessionId: 's7' }]);
    expect(run()).toBe(1);
    const fallback = { pid: 2, cwd: mainRoot, sessionId: 'new', name: '7-x', status: 'busy' };
    expect(run({ at: now + minutes(6), list: [...own, fallback] })).toBe(0);
    expect(printed).toEqual(['skip #7 busy']);
    expect(starts.map((start) => start.name)).toEqual(['7-x']);
  });

  it('skips live, starting and resuming slots and prints them', () => {
    const { mainRoot, starts, own, printed, run } = resumeRepo([
      { issue: 7 },
      { issue: 8, ready: false, pid: process.pid },
      { issue: 9, resumedAt: iso(now - minutes(1)) },
      { issue: 10 },
    ]);
    const live = { pid: 2, cwd: worktreePath(mainRoot, 'chore/7-x'), status: 'busy' };
    expect(run({ list: [...own, live] })).toBe(1);
    expect(printed).toEqual(['skip #7 busy', 'skip #8 starting', 'skip #9 resuming']);
    expect(starts.map((start) => start.name)).toEqual(['10-x']);
  });

  it('prints the plan on a dry run and changes nothing', () => {
    const { mainRoot, dir, stopFile, starts, printed, run } = resumeRepo([{ issue: 7 }, { issue: 9, resumedAt: iso(now - minutes(1)) }]);
    const before = listSlots(dir);
    expect(run({ dryRun: true })).toBe(0);
    expect(printed).toEqual([`would open #7 ${mainRoot}`, 'skip #9 resuming']);
    expect(listSlots(dir)).toEqual(before);
    expect(existsSync(stopFile)).toBe(true);
    expect(starts).toEqual([]);
  });
});

describe('cli orchestrate with a running orchestrator', () => {
  const cliFixture = {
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

  function cliRepo() {
    const repo = mkdtempSync(join(tmpdir(), 'flow-cli-resume-'));
    const commonDir = join(repo, '.git');
    writeFileSync(join(repo, 'flow.config.json'), JSON.stringify(cliFixture));
    const dir = slotsDir(commonDir, cliFixture.stateDir);
    mkdirSync(dir, { recursive: true });
    const { pid } = spawnSync(process.execPath, ['-e', '']);
    writeFileSync(join(dir, '7.json'), JSON.stringify({ issue: 7, branch: 'chore/7-x', claimedAt: iso(now), ready: true, pid, sessionId: 's7' }));
    const stopFile = stopPath(commonDir, cliFixture.stateDir);
    writeStop(stopFile);
    /** @type {Record<string, string>} */
    const table = {
      'git rev-parse --path-format=absolute --git-common-dir': commonDir,
      'claude agents --json': JSON.stringify([
        { pid: 12, cwd: repo, sessionId: 'own', status: 'busy' },
        { pid: 13, cwd: repo, sessionId: 'orch', name: 'flow-orchestrator', status: 'idle' },
      ]),
    };
    const read = (/** @type {string[]} */ command) => {
      const answer = table[command.join(' ')];
      if (answer === undefined) throw new Error(`unexpected read: ${command.join(' ')}`);
      return answer;
    };
    const flow = (/** @type {string[]} */ args, /** @type {Record<string, string>} */ env = { CLAUDE_CODE_SESSION_ID: 'own' }) =>
      cli([...args, '--root', repo], env, read);
    const logged = () => readLog(join(commonDir, cliFixture.stateDir)).map((entry) => [entry.action, entry.issue, entry.reason, entry.evidence]);
    return { repo, dir, stopFile, flow, logged };
  }

  it('prints the plan on a dry run, keeps STOP and logs nothing', () => {
    const { repo, stopFile, flow, logged } = cliRepo();
    expect(flow(['orchestrate', '--dry-run']).split('\n').at(-1)).toBe(`would open #7 ${repo}`);
    expect(existsSync(stopFile)).toBe(true);
    expect(logged()).toEqual([]);
  });

  it('clears STOP, starts the tab through the runner and logs resume', () => {
    const { repo, dir, stopFile, flow, logged } = cliRepo();
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      expect(flow(['orchestrate']).split('\n').at(-1)).toBe('resumed, tabs opened: 1');
      expect(log.mock.calls.map(([line]) => String(line).startsWith(`cd ${repo} && sh -c `))).toEqual([false, true]);
    } finally {
      log.mockRestore();
    }
    expect(existsSync(stopFile)).toBe(false);
    expect(listSlots(dir)[0]?.resumedAt).toBeDefined();
    expect(logged()).toEqual([
      ['loop-tab', null, 'opened', '-'],
      ['resume', null, 'tabs opened: 1', ''],
    ]);
  });

  it('starts the tab with the model of workerModel', () => {
    const { repo, flow } = cliRepo();
    writeFileSync(join(repo, 'flow.config.json'), JSON.stringify({ ...cliFixture, workerModel: 'm-1' }));
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      flow(['orchestrate']);
      expect(log.mock.calls.map(([line]) => String(line).includes(' sh s7 --model m-1 -n 7-x --settings '))).toEqual([false, true]);
    } finally {
      log.mockRestore();
    }
  });

  it('fails with the failed slot named when a tab does not open and logs the failure', () => {
    const { repo, dir, stopFile, flow, logged } = cliRepo();
    writeFileSync(join(repo, 'flow.config.json'), JSON.stringify({ ...cliFixture, adapters: { runner: 'herdr' }, herdr: { spaceLabel: 'space' } }));
    expect(() => flow(['orchestrate'])).toThrow('failed #7: herdr runner: HC_TERMINAL_ID is not set\ntabs failed: 1, tabs opened: 0');
    expect(listSlots(dir)[0]).not.toHaveProperty('resumedAt');
    expect(existsSync(stopFile)).toBe(false);
    expect(logged()).toEqual([
      ['loop-tab', null, 'failed herdr runner: HC_TERMINAL_ID is not set', '-'],
      ['resume', null, 'tabs failed: 1, tabs opened: 0', ''],
    ]);
  });

  it('refuses the removed resume command with the usage', () => {
    const { stopFile, flow } = cliRepo();
    expect(() => flow(['resume'])).toThrow(/^usage: /);
    expect(existsSync(stopFile)).toBe(true);
  });

  it('reads the own session id from CLAUDE_CODE_SESSION_ID and logs nothing on an unknown session state', () => {
    const { stopFile, flow, logged } = cliRepo();
    expect(() => flow(['orchestrate'], { CLAUDE_CODE_SESSION_ID: 'other' })).toThrow('session state unknown: run outside the sandbox');
    expect(existsSync(stopFile)).toBe(true);
    expect(logged()).toEqual([]);
  });
});

describe('writingExec', () => {
  it('runs the command and returns its stdout', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'flow-exec-')));
    const exec = writingExec(() => '', root);
    const printCwd = [process.execPath, '-e', 'process.stdout.write(process.cwd())'];
    expect(exec.write(printCwd)).toBe(root);
    expect(exec.write(printCwd, tmpdir())).toBe(realpathSync(tmpdir()));
  });
});
