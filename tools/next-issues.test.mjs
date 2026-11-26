import { describe, expect, it } from 'vitest';
import { byPlan, formatIssue, startable, waitingIssues } from './next-issues.mjs';

/**
 * @param {Partial<import('./next-issues.mjs').Issue>} [overrides]
 * @returns {import('./next-issues.mjs').Issue}
 */
function issue(overrides = {}) {
  return {
    number: 12,
    title: 'Title',
    state: 'OPEN',
    milestone: { title: 'Stage 5: Delivery' },
    assignees: [],
    labels: [],
    blockedBy: { nodes: [] },
    projectItems: [{ title: 'RepENtitor', status: { name: 'Todo' } }],
    subIssuesSummary: { total: 0 },
    ...overrides,
  };
}

const noRefs = { worktrees: '', local: '', remote: '' };

describe('startable', () => {
  it('keeps a free issue', () => {
    expect(startable([issue()], noRefs)).toEqual([issue()]);
  });

  it('excludes an issue assigned to anyone', () => {
    expect(startable([issue({ assignees: [{ login: 'me' }] })], noRefs)).toEqual([]);
  });

  it('excludes an issue with an open blocker', () => {
    const blockedBy = {
      nodes: [
        { state: 'CLOSED', url: 'https://github.com/o/r/issues/1' },
        { state: 'OPEN', url: 'https://github.com/o/r/issues/2' },
      ],
    };
    expect(startable([issue({ blockedBy })], noRefs)).toEqual([]);
  });

  it('keeps an issue with only closed blockers', () => {
    const kept = issue({ blockedBy: { nodes: [{ state: 'CLOSED', url: 'https://github.com/o/r/issues/1' }] } });
    expect(startable([kept], noRefs)).toEqual([kept]);
  });

  it('excludes an issue In Progress on a board', () => {
    expect(startable([issue({ projectItems: [{ title: 'RepENtitor', status: { name: 'In Progress' } }] })], noRefs)).toEqual([]);
  });

  it.each([
    ['a worktree', { ...noRefs, worktrees: 'worktree /repo/.claude/worktrees/feat+12-x\nHEAD abc\nbranch refs/heads/feat/12-x' }],
    ['a local branch', { ...noRefs, local: 'main\nfeat/12-x' }],
    ['an origin branch', { ...noRefs, remote: 'origin/main\norigin/feat/12-x' }],
  ])('excludes an issue with %s', (_place, refs) => {
    expect(startable([issue()], refs)).toEqual([]);
  });

  it('keeps an issue whose number only prefixes a branch number', () => {
    const refs = { worktrees: 'branch refs/heads/feat/123-x', local: 'feat/123-x', remote: 'origin/feat/123-x' };
    expect(startable([issue()], refs)).toEqual([issue()]);
  });

  it('excludes a parent issue', () => {
    expect(startable([issue({ subIssuesSummary: { total: 2 } })], noRefs)).toEqual([]);
  });

  it('excludes an issue with the waiting label', () => {
    expect(startable([issue({ labels: [{ name: 'waiting' }] })], noRefs)).toEqual([]);
  });
});

describe('waitingIssues', () => {
  it('returns only issues with the waiting label, whatever else blocks them', () => {
    const waiting = issue({ number: 13, labels: [{ name: 'waiting' }], assignees: [{ login: 'me' }] });
    expect(waitingIssues([issue(), waiting])).toEqual([waiting]);
  });
});

describe('byPlan', () => {
  it('splits issues by milestone', () => {
    expect(byPlan([issue({ number: 5, milestone: null }), issue({ number: 3 })])).toEqual({
      stage: [issue({ number: 3 })],
      backlog: [issue({ number: 5, milestone: null })],
    });
  });

  it('sorts each list by number ascending', () => {
    const { stage, backlog } = byPlan([
      issue({ number: 20 }),
      issue({ number: 9, milestone: null }),
      issue({ number: 4 }),
      issue({ number: 2, milestone: null }),
    ]);
    expect(stage.map((item) => item.number)).toEqual([4, 20]);
    expect(backlog.map((item) => item.number)).toEqual([2, 9]);
  });

  it('keeps harness work without a milestone in the stage list', () => {
    const harness = issue({ number: 7, milestone: null, labels: [{ name: 'harness' }] });
    expect(byPlan([harness])).toEqual({ stage: [harness], backlog: [] });
  });
});

describe('formatIssue', () => {
  it('names the milestone or no milestone', () => {
    expect(formatIssue(issue())).toBe('#12 [Stage 5: Delivery] Title');
    expect(formatIssue(issue({ milestone: null }))).toBe('#12 [no milestone] Title');
  });
});
