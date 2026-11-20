import { describe, expect, it } from 'vitest';
import {
  blockerProblem,
  boardProblem,
  branchProblem,
  claimProblem,
  findItemId,
  findProject,
  findStatusOption,
  parseBranch,
  waitingProblem,
} from './start-issue.mjs';

describe('parseBranch', () => {
  it('returns the issue number and the worktree path', () => {
    expect(parseBranch('chore/60-agents-and-workflow-skills', '/repo')).toEqual({
      issue: 60,
      path: '/repo/.claude/worktrees/chore+60-agents-and-workflow-skills',
    });
  });

  it.each(['chore/agents', 'Chore/60-x', 'chore/60', 'chore/60-', 'chore/60-a--b', 'chore/60-A', '60-x', 'chore/sub/60-x'])(
    'rejects %s',
    (branch) => {
      expect(() => parseBranch(branch, '/repo')).toThrow(/branch/);
    },
  );
});

describe('claimProblem', () => {
  it('accepts an open issue without assignees or assigned to the current login', () => {
    expect(claimProblem({ state: 'OPEN', assignees: [] }, 'me')).toBeNull();
    expect(claimProblem({ state: 'OPEN', assignees: [{ login: 'me' }] }, 'me')).toBeNull();
  });

  it('rejects a closed issue', () => {
    expect(claimProblem({ state: 'CLOSED', assignees: [] }, 'me')).toContain('CLOSED');
  });

  it('rejects an issue claimed by another login', () => {
    expect(claimProblem({ state: 'OPEN', assignees: [{ login: 'me' }, { login: 'other' }] }, 'me')).toContain('other');
  });
});

describe('blockerProblem', () => {
  const repository_url = 'https://api.github.com/repos/pstysz/repentitor';
  const closed126 = { number: 126, state: 'closed', html_url: 'https://github.com/pstysz/repentitor/issues/126', repository_url };
  const closed127 = { number: 127, state: 'closed', html_url: 'https://github.com/pstysz/repentitor/issues/127', repository_url };
  const open131 = { number: 131, state: 'open', html_url: 'https://github.com/pstysz/repentitor/issues/131', repository_url };

  it('rejects an issue with an open blocker', () => {
    expect(blockerProblem([closed126, open131])).toContain('https://github.com/pstysz/repentitor/issues/131');
  });

  it('accepts an issue with only closed blockers', () => {
    expect(blockerProblem([closed126, closed127])).toBeNull();
  });

  it('accepts an issue without blockers', () => {
    expect(blockerProblem([])).toBeNull();
  });
});

describe('waitingProblem', () => {
  it('passes an issue without labels', () => {
    expect(waitingProblem([])).toBeNull();
  });

  it('names the waiting label', () => {
    expect(waitingProblem([{ name: 'tools' }, { name: 'waiting' }])).toContain('waiting');
  });

  it('matches the label name exactly', () => {
    expect(waitingProblem([{ name: 'waiting-x' }, { name: 'Waiting' }])).toBeNull();
  });
});

describe('branchProblem', () => {
  const worktrees = [
    'worktree /repo',
    'HEAD abc',
    'branch refs/heads/main',
    '',
    'worktree /repo/.claude/worktrees/feat+12-x',
    'HEAD def',
    'branch refs/heads/feat/12-x',
    '',
    'worktree /repo/.claude/worktrees/detached',
    'HEAD 012',
    'detached',
  ].join('\n');

  it('names the worktree of the issue', () => {
    expect(branchProblem(12, { worktrees, local: '', remote: '' })).toContain('worktree feat/12-x');
  });

  it('names the local branch of the issue', () => {
    expect(branchProblem(12, { worktrees: '', local: 'main\nfix/12-y', remote: '' })).toContain('local branch fix/12-y');
  });

  it('names the origin branch of the issue', () => {
    expect(branchProblem(12, { worktrees: '', local: '', remote: 'origin\norigin/main\norigin/chore/12-z' })).toContain(
      'origin branch origin/chore/12-z',
    );
  });

  it('names every place that carries the issue', () => {
    const problem = branchProblem(12, { worktrees, local: 'main\nfeat/12-x', remote: 'origin/feat/12-x' });
    expect(problem).toContain('worktree feat/12-x');
    expect(problem).toContain('local branch feat/12-x');
    expect(problem).toContain('origin branch origin/feat/12-x');
  });

  it.each([1, 123])('does not match feat/12-x to issue %i', (issue) => {
    expect(branchProblem(issue, { worktrees, local: 'feat/12-x', remote: 'origin/feat/12-x' })).toBeNull();
  });

  it('accepts empty output', () => {
    expect(branchProblem(12, { worktrees: '', local: '', remote: '' })).toBeNull();
  });
});

describe('boardProblem', () => {
  it('rejects an issue In Progress on a board', () => {
    expect(boardProblem([{ title: 'RepENtitor', status: { name: 'In Progress' } }])).toContain('RepENtitor');
  });

  it('accepts an issue in another status or without a status', () => {
    expect(boardProblem([{ title: 'RepENtitor', status: { name: 'Todo' } }])).toBeNull();
    expect(boardProblem([{ title: 'RepENtitor', status: null }, { title: 'Other' }])).toBeNull();
    expect(boardProblem([])).toBeNull();
  });
});

describe('board lookups', () => {
  const projects = { projects: [{ number: 1, id: 'PVT_1', title: 'RepENtitor' }] };
  const items = {
    items: [
      { id: 'I_other_repo', content: { number: 61, repository: 'someone/else' } },
      { id: 'I_draft', content: { title: 'draft' } },
      { id: 'I_61', content: { number: 61, repository: 'pstysz/repentitor' } },
    ],
  };
  const fields = {
    fields: [
      { id: 'F_title', name: 'Title' },
      {
        id: 'F_status',
        name: 'Status',
        options: [
          { id: 'o_todo', name: 'Todo' },
          { id: 'o_progress', name: 'In Progress' },
        ],
      },
    ],
  };

  it('finds the project by title', () => {
    expect(findProject(projects, 'RepENtitor')).toEqual({ number: 1, id: 'PVT_1' });
    expect(() => findProject(projects, 'Other')).toThrow(/Other/);
  });

  it('finds the item of the issue in the repository', () => {
    expect(findItemId(items, 61, 'pstysz/repentitor')).toBe('I_61');
    expect(() => findItemId(items, 62, 'pstysz/repentitor')).toThrow(/62/);
  });

  it('finds the Status field and its In Progress option', () => {
    expect(findStatusOption(fields)).toEqual({ fieldId: 'F_status', optionId: 'o_progress' });
    expect(() => findStatusOption({ fields: [{ id: 'F_status', name: 'Status', options: [] }] })).toThrow(/In Progress/);
    expect(() => findStatusOption({ fields: [] })).toThrow(/Status/);
  });
});
