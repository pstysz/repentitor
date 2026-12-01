import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { collectFacts, formatRow, nextStep, RESUME_GRACE_MS, sessionsKnown, slotState } from './resume.mjs';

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
    expect(nextStep(ready, { ...facts, pr: 'OPEN' })).toBe('report');
    expect(nextStep({ ...ready, ready: false }, { worktree: false, pr: 'OPEN' })).toBe('report');
  });

  it('starts a slot that is not ready or is reserved, with or without a worktree', () => {
    for (const worktree of [true, false]) {
      expect(nextStep({ ...ready, ready: false }, { worktree, pr: 'none' })).toBe('start');
      expect(nextStep({ ...ready, reserved: true }, { worktree, pr: 'none' })).toBe('start');
    }
  });

  it('asks the owner when a ready slot has no worktree', () => {
    expect(nextStep(ready, { worktree: false, pr: 'none' })).toBe('owner');
  });

  it.each([
    ['merged', 'cleanup'],
    ['pr-open', 'report'],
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

  it('gives resuming inside the grace time and orphan after it', () => {
    expect(slotState({ ...slot, resumedAt: iso(now - minutes(4)) }, worktree, [], now, false)).toBe('resuming');
    expect(slotState({ ...slot, resumedAt: iso(now - minutes(6)) }, worktree, [], now, false)).toBe('orphan');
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
    const full = { ...slot, phase: 'planned', heartbeat: iso(now - minutes(3) - 30000) };
    const facts = { worktree: true, pr: 'none', commit: `abc1234 ${(now - minutes(125)) / 1000}` };
    expect(formatRow(full, 'busy', facts, now)).toBe('#7 chore/7-x planned busy abc1234 2h heartbeat 3m');
  });

  it('formats a row without a worktree', () => {
    expect(formatRow(slot, 'orphan', { worktree: false, pr: 'none', commit: '' }, now)).toBe('#7 chore/7-x - orphan - heartbeat -');
  });
});
