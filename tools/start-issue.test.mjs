import { describe, expect, it } from 'vitest';
import { claimProblem, findItemId, findProject, findStatusOption, parseBranch } from './start-issue.mjs';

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
