import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.mjs';
import { claim, listSlots, slotsDir } from './flow.mjs';
import {
  blockerProblem,
  boardProblem,
  branchProblem,
  claimProblem,
  findItemId,
  findProject,
  findStatusOption,
  parseBranch,
  start,
  waitingProblem,
} from './start-issue.mjs';

const configPath = join(mkdtempSync(join(tmpdir(), 'start-issue-config-')), 'flow.config.json');
writeFileSync(
  configPath,
  JSON.stringify({
    slotCap: 5,
    stateDir: 'state',
    labels: { waiting: 'paused', needsOwner: 'asks', priority: 'urgent' },
    board: { statusField: 'Phase', inProgress: 'Doing' },
    baseRef: 'trunk',
    worktreeSetup: 'make setup',
    orderCommand: 'make order',
    milestoneCommand: 'make milestone',
  }),
);
const { slotCap, stateDir } = loadConfig(configPath);

/**
 * @param {string} dir
 * @param {number} issue
 */
function endStart(dir, issue) {
  const path = join(dir, `${issue}.json`);
  const { pid } = spawnSync(process.execPath, ['-e', '']);
  writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, 'utf8')), pid }));
}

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

  it('ignores its own branch', () => {
    expect(branchProblem(12, { worktrees, local: 'feat/12-x', remote: '' }, 'feat/12-x')).toBeNull();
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

describe('start', () => {
  function fake() {
    const gitDir = mkdtempSync(join(tmpdir(), 'start-issue-'));
    const path = join(gitDir, '..', '.claude/worktrees/chore+12-x');
    const dir = slotsDir(gitDir, stateDir);
    const env = {
      worktrees: '',
      local: '',
      labels: [{ name: 'tools' }],
      board: 'Todo',
      failNpm: false,
      exists: false,
      /** @type {number[] | null} */
      heldAtCheck: null,
    };
    /** @type {string[][]} */
    const writes = [];
    /** @type {Record<string, string>} */
    const answers = {
      'git rev-parse --path-format=absolute --git-common-dir': gitDir,
      'gh repo view --json nameWithOwner,owner': JSON.stringify({ nameWithOwner: 'o/r', owner: { login: 'o' } }),
      'gh api user --jq .login': 'me',
      'gh api repos/o/r/issues/12/dependencies/blocked_by?per_page=100': '[]',
      'git branch -r --format=%(refname:short)': '',
      'gh project list --owner o --format json': JSON.stringify({ projects: [{ number: 1, id: 'PVT_1', title: 'Board' }] }),
      'gh project item-list 1 --owner o --format json --limit 1000': JSON.stringify({
        items: [{ id: 'I_12', content: { number: 12, repository: 'o/r' } }],
      }),
      'gh project field-list 1 --owner o --format json': JSON.stringify({
        fields: [{ id: 'F_status', name: 'Status', options: [{ id: 'o_progress', name: 'In Progress' }] }],
      }),
    };
    const io = {
      read: (/** @type {string[]} */ command) => {
        const key = command.join(' ');
        if (key === 'gh issue view 12 --json state,assignees,labels,url,projectItems') {
          return JSON.stringify({
            state: 'OPEN',
            assignees: [],
            labels: env.labels,
            url: 'https://github.com/o/r/issues/12',
            projectItems: [{ title: 'Board', status: { name: env.board } }],
          });
        }
        if (/^gh issue view \d+ --json state --jq \.state$/.test(key)) return 'OPEN';
        if (key === 'git worktree list --porcelain') {
          env.heldAtCheck = listSlots(dir).map((slot) => slot.issue);
          return env.worktrees;
        }
        if (key === 'git branch --format=%(refname:short)') return env.local;
        const answer = answers[key];
        if (answer !== undefined) return answer;
        throw new Error(`unexpected read: ${key}`);
      },
      write: (/** @type {string[]} */ command) => {
        if (env.failNpm && command[0] === 'npm') throw new Error('npm ci failed');
        writes.push(command);
      },
      exists: () => env.exists,
    };
    return { io, env, writes, path, dir };
  }

  it('continues after a failed npm ci', () => {
    const { io, env, writes, path, dir } = fake();
    env.failNpm = true;
    expect(() => start(['--config', configPath, 'chore/12-x'], io)).toThrow('npm ci failed');
    expect(listSlots(dir)).toMatchObject([{ issue: 12, branch: 'chore/12-x', ready: false }]);
    endStart(dir, 12);
    env.failNpm = false;
    env.exists = true;
    env.local = 'main\nchore/12-x';
    env.worktrees = `worktree ${path}\nHEAD abc\nbranch refs/heads/chore/12-x`;
    writes.length = 0;
    expect(start(['--config', configPath, 'chore/12-x'], io)).toBe(path);
    expect(writes.some((command) => command.join(' ').startsWith('git worktree add'))).toBe(false);
    expect(listSlots(dir)).toMatchObject([{ issue: 12, ready: true, pid: process.pid }]);
  });

  it('refuses a second start', () => {
    const { io } = fake();
    start(['--config', configPath, 'chore/12-x'], io);
    expect(() => start(['--config', configPath, 'chore/12-x'], io)).toThrow(/ready/);
  });

  it('releases a fresh claim refused by a branch check', () => {
    const { io, env, dir } = fake();
    env.local = 'chore/12-other';
    expect(() => start(['--config', configPath, 'chore/12-x'], io)).toThrow(/already carried/);
    expect(env.heldAtCheck).toEqual([12]);
    expect(listSlots(dir)).toEqual([]);
  });

  it('releases a fresh claim refused by the board check', () => {
    const { io, env, dir } = fake();
    env.board = 'In Progress';
    expect(() => start(['--config', configPath, 'chore/12-x'], io)).toThrow(/already In Progress/);
    expect(listSlots(dir)).toEqual([]);
  });

  it('skips the board check on a rerun', () => {
    const { io, env, path, dir } = fake();
    env.failNpm = true;
    expect(() => start(['--config', configPath, 'chore/12-x'], io)).toThrow('npm ci failed');
    endStart(dir, 12);
    env.failNpm = false;
    env.exists = true;
    env.worktrees = `worktree ${path}\nHEAD abc\nbranch refs/heads/chore/12-x`;
    env.board = 'In Progress';
    expect(start(['--config', configPath, 'chore/12-x'], io)).toBe(path);
    expect(listSlots(dir)).toMatchObject([{ issue: 12, ready: true, pid: process.pid }]);
  });

  it('runs every check on a reserved slot', () => {
    const { io, env, dir } = fake();
    mkdirSync(dir, { recursive: true });
    const { pid } = spawnSync(process.execPath, ['-e', '']);
    writeFileSync(
      join(dir, '12.json'),
      JSON.stringify({ issue: 12, branch: 'chore/12-x', claimedAt: new Date().toISOString(), ready: false, pid, reserved: true }),
    );
    env.board = 'In Progress';
    expect(() => start(['--config', configPath, 'chore/12-x'], io)).toThrow(/already In Progress/);
    expect(listSlots(dir)).toEqual([]);
  });

  it('writes no slot on dry run', () => {
    const { io, writes, path, dir } = fake();
    expect(start(['--config', configPath, 'chore/12-x', '--dry-run'], io)).toBe(path);
    expect(listSlots(dir)).toEqual([]);
    expect(writes).toEqual([]);
  });

  it('plans a rerun on dry run without writing', () => {
    const { io, env, writes, path, dir } = fake();
    env.failNpm = true;
    expect(() => start(['--config', configPath, 'chore/12-x'], io)).toThrow('npm ci failed');
    endStart(dir, 12);
    env.failNpm = false;
    env.exists = true;
    env.local = 'main\nchore/12-x';
    env.worktrees = `worktree ${path}\nHEAD abc\nbranch refs/heads/chore/12-x`;
    writes.length = 0;
    expect(start(['--config', configPath, 'chore/12-x', '--dry-run'], io)).toBe(path);
    expect(writes).toEqual([]);
    expect(listSlots(dir)).toMatchObject([{ issue: 12, ready: false }]);
  });

  it('refuses a dry run over the cap without writing', () => {
    const { io, writes, dir } = fake();
    for (let issue = 100; issue < 100 + slotCap; issue++) claim(dir, issue, `chore/${issue}-x`, () => false, slotCap);
    const before = listSlots(dir);
    expect(() => start(['--config', configPath, 'chore/12-x', '--dry-run'], io)).toThrow('slots are held');
    expect(writes).toEqual([]);
    expect(listSlots(dir)).toEqual(before);
  });

  it('refuses a dry run on an abandoned own slot In Progress', () => {
    const { io, env, dir } = fake();
    env.failNpm = true;
    expect(() => start(['--config', configPath, 'chore/12-x'], io)).toThrow('npm ci failed');
    endStart(dir, 12);
    env.failNpm = false;
    env.board = 'In Progress';
    expect(() => start(['--config', configPath, 'chore/12-x', '--dry-run'], io)).toThrow(/already In Progress/);
    expect(listSlots(dir)).toMatchObject([{ issue: 12, ready: false }]);
  });

  it('writes no slot when the issue waits', () => {
    const { io, env, dir } = fake();
    env.labels = [{ name: 'waiting' }];
    expect(() => start(['--config', configPath, 'chore/12-x'], io)).toThrow(/waiting/);
    expect(listSlots(dir)).toEqual([]);
  });
});
