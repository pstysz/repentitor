import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { PROJECT_ITEM_QUERY } from './adapters/github.mjs';
import { loadLayers } from './config.mjs';
import { claim, listSlots, listTabs, pausePath, slotsDir, updateSlot, writePause } from './flow.mjs';
import {
  authorProblem,
  blockerProblem,
  boardProblem,
  branchProblem,
  claimProblem,
  parkedProblem,
  parseBranch,
  rootIo,
  start,
  startProblem,
} from './start-issue.mjs';

const configPath = join(mkdtempSync(join(tmpdir(), 'start-issue-config-')), 'flow.config.json');
writeFileSync(
  configPath,
  JSON.stringify({
    slotCap: 5,
    stateDir: 'state',
    labels: { parked: 'paused', question: 'asks', priority: 'urgent' },
    board: { statusField: 'Stage', inProgress: 'Doing' },
    baseRef: 'origin/trunk',
    worktreeSetup: 'pnpm install',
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
  }),
);
const { slotCap, stateDir } = loadLayers({ project: configPath });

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
  const repository_url = 'https://api.github.com/repos/acme/widgets';
  const closed126 = { number: 126, state: 'closed', html_url: 'https://github.com/acme/widgets/issues/126', repository_url };
  const closed127 = { number: 127, state: 'closed', html_url: 'https://github.com/acme/widgets/issues/127', repository_url };
  const open131 = { number: 131, state: 'open', html_url: 'https://github.com/acme/widgets/issues/131', repository_url };

  it('rejects an issue with an open blocker', () => {
    expect(blockerProblem([closed126, open131])).toContain('https://github.com/acme/widgets/issues/131');
  });

  it('accepts an issue with only closed blockers', () => {
    expect(blockerProblem([closed126, closed127])).toBeNull();
  });

  it('accepts an issue without blockers', () => {
    expect(blockerProblem([])).toBeNull();
  });
});

describe('parkedProblem', () => {
  it('passes an issue without labels', () => {
    expect(parkedProblem([], 'paused')).toBeNull();
  });

  it('names the configured label', () => {
    expect(parkedProblem([{ name: 'tools' }, { name: 'paused' }], 'paused')).toBe('issue is parked: label paused');
  });

  it('matches the label name exactly', () => {
    expect(parkedProblem([{ name: 'paused-x' }, { name: 'Paused' }], 'paused')).toBeNull();
  });
});

describe('authorProblem', () => {
  it.each(['OWNER', 'COLLABORATOR', 'trusted-bot'])('passes the role %s', (role) => {
    expect(authorProblem(role)).toBeNull();
  });

  it.each(['NONE', 'CONTRIBUTOR', 'MEMBER'])('names the role %s', (role) => {
    expect(authorProblem(role)).toBe(`author ${role}`);
  });

  it('names a missing role as unknown', () => {
    expect(authorProblem(undefined)).toBe('author unknown');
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
    expect(branchProblem(12, { worktrees: '', local: '', remote: 'origin\norigin/trunk\norigin/chore/12-z' })).toContain(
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
  it('rejects an issue Doing on a board', () => {
    const problem = boardProblem([{ title: 'Roadmap', status: { name: 'Doing' } }], 'Doing');
    expect(problem).toContain('Roadmap');
    expect(problem).toContain('Doing');
  });

  it('accepts an issue in another status or without a status', () => {
    expect(boardProblem([{ title: 'Roadmap', status: { name: 'Todo' } }], 'Doing')).toBeNull();
    expect(boardProblem([{ title: 'Roadmap', status: null }, { title: 'Other' }], 'Doing')).toBeNull();
    expect(boardProblem([], 'Doing')).toBeNull();
  });
});

describe('startProblem', () => {
  const refs = { worktrees: '', local: '', remote: '' };
  const names = { parked: 'paused', question: 'asks', inProgress: 'Doing' };
  const clean = {
    number: 12,
    role: 'OWNER',
    labels: ['tools'],
    blockedBy: [],
    assigned: false,
    projectItems: [{ title: 'Board', status: { name: 'Todo' } }],
  };

  it('passes a clean issue', () => {
    expect(startProblem(clean, refs, names)).toBeNull();
  });

  it('names the role of a foreign author', () => {
    expect(startProblem({ ...clean, role: 'NONE' }, refs, names)).toBe('author NONE');
  });

  it('names a missing role as unknown', () => {
    expect(startProblem({ ...clean, role: undefined }, refs, names)).toBe('author unknown');
  });

  it.each(['paused', 'asks'])('names the label %s', (label) => {
    expect(startProblem({ ...clean, labels: ['tools', label] }, refs, names)).toBe(`label ${label}`);
  });

  it('names every open blocker', () => {
    expect(startProblem({ ...clean, blockedBy: [7, 9] }, refs, names)).toBe('blocked by #7 #9');
  });

  it('names a branch of the issue as claimed', () => {
    expect(startProblem(clean, { ...refs, local: 'feat/12-x' }, names)).toBe('claimed');
  });

  it('names the configured board status as claimed', () => {
    expect(startProblem({ ...clean, projectItems: [{ title: 'Board', status: { name: 'Doing' } }] }, refs, names)).toBe('claimed');
  });

  it('treats missing board items as none', () => {
    expect(startProblem({ ...clean, projectItems: undefined }, refs, names)).toBeNull();
  });

  it('names an assignee', () => {
    expect(startProblem({ ...clean, assigned: true }, refs, names)).toBe('assigned');
  });

  it('puts the author before every other cause', () => {
    const all = { ...clean, role: 'NONE', labels: ['paused'], blockedBy: [7], assigned: true };
    expect(startProblem(all, { ...refs, local: 'feat/12-x' }, names)).toBe('author NONE');
  });

  it('puts the label before the blockers', () => {
    expect(startProblem({ ...clean, labels: ['paused'], blockedBy: [7], assigned: true }, refs, names)).toBe('label paused');
  });

  it('puts the blockers before the claim', () => {
    expect(startProblem({ ...clean, blockedBy: [7], assigned: true }, { ...refs, local: 'feat/12-x' }, names)).toBe('blocked by #7');
  });

  it('puts the claim before the assignee', () => {
    expect(startProblem({ ...clean, assigned: true }, { ...refs, local: 'feat/12-x' }, names)).toBe('claimed');
  });
});

describe('rootIo', () => {
  it('reads and writes in the root folder and in a given write folder', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'start-issue-root-')));
    const other = realpathSync(mkdtempSync(join(tmpdir(), 'start-issue-other-')));
    const io = rootIo(root);
    expect(io.read(['pwd'])).toBe(root);
    io.write(['touch', 'in-root']);
    io.write(['touch', 'in-other'], other);
    expect(io.exists(join(root, 'in-root'))).toBe(true);
    expect(io.exists(join(other, 'in-other'))).toBe(true);
  });

  const record = '{"address":"t1"}';
  const emit = ['node', '-e', `process.stdout.write('${record}')`];

  it('captures the output of a command', () => {
    expect(rootIo(tmpdir()).capture(emit)).toBe(record);
  });

  it('keeps the captured output off stderr', () => {
    const script = `import { rootIo } from ${JSON.stringify(new URL('./start-issue.mjs', import.meta.url).href)};\nrootIo(process.cwd()).capture(${JSON.stringify(emit)});`;
    const captured = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' });
    expect(captured.status).toBe(0);
    expect(captured.stderr).toBe('');
    const streamed = spawnSync(process.execPath, ['--input-type=module', '-e', script.replace('.capture(', '.write(')], { encoding: 'utf8' });
    expect(streamed.stderr).toContain(record);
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
      remote: '',
      /** @type {string | undefined} */
      sessions: '[]',
      failHc: false,
      labels: [{ name: 'tools' }],
      board: 'Todo',
      roles: '12\tOWNER\tfalse\t1\tUser',
      failSetup: false,
      exists: false,
      /** @type {number[] | null} */
      heldAtCheck: null,
      /** @type {Record<string, string>} */
      captured: {},
    };
    /** @type {string[][]} */
    const writes = [];
    /** @type {string[]} */
    const setupCwds = [];
    /** @type {Record<string, string>} */
    const answers = {
      'git rev-parse --path-format=absolute --git-common-dir': gitDir,
      'git remote': 'origin\n',
      'git remote get-url origin': 'git@github-personal:o/r.git',
      'gh api user --jq .login': 'me',
      'gh api repos/o/r/issues/12/dependencies/blocked_by?per_page=100': '[]',
      [`gh api graphql -f query=${PROJECT_ITEM_QUERY} -f owner=o -f name=r -F number=12 -f field=Stage`]: JSON.stringify({
        data: {
          repository: {
            issue: {
              projectItems: {
                nodes: [
                  { id: 'I_12', project: { id: 'PVT_1', title: 'Board', field: { id: 'F_stage', options: [{ id: 'o_doing', name: 'Doing' }] } } },
                ],
              },
            },
          },
        },
      }),
    };
    /** @type {Record<string, () => string>} */
    const live = {
      'gh issue view -R o/r 12 --json title,state,assignees,labels,url,projectItems,parent': () =>
        JSON.stringify({
          state: 'OPEN',
          assignees: [],
          labels: env.labels,
          url: 'https://github.com/o/r/issues/12',
          projectItems: [{ title: 'Board', status: { name: env.board } }],
        }),
      'gh api --paginate repos/o/r/issues?state=open&per_page=100 --jq .[] | [.number, .author_association, (.pull_request != null), .user.id, .user.type] | @tsv':
        () => env.roles,
      'git worktree list --porcelain': () => {
        env.heldAtCheck = listSlots(dir).map((slot) => slot.issue);
        return env.worktrees;
      },
      'git branch --format=%(refname:short)': () => env.local,
      'git branch -r --format=%(refname:short)': () => env.remote,
      'claude agents --json': () => {
        if (env.sessions === undefined) throw new Error('spawnSync claude ENOENT');
        return env.sessions;
      },
    };
    const io = {
      read: (/** @type {string[]} */ command) => {
        const key = command.join(' ');
        if (/^gh issue view -R o\/r \d+ --json state --jq \.state$/.test(key)) return 'OPEN';
        const current = live[key];
        if (current) return current();
        const answer = answers[key];
        if (answer !== undefined) return answer;
        throw new Error(`unexpected read: ${key}`);
      },
      write: (/** @type {string[]} */ command, /** @type {string | undefined} */ cwd) => {
        if (env.failSetup && command[0] === 'env') throw new Error('pnpm install failed');
        if (env.failHc && command[0] === 'hc') throw new Error('hc failed');
        writes.push(command);
        if (command[0] === 'env' && cwd !== undefined) setupCwds.push(cwd);
        return '';
      },
      capture: (/** @type {string[]} */ command) => {
        if (env.failHc && command[0] === 'hc') throw new Error('hc failed');
        writes.push(command);
        return env.captured[command.join(' ')] ?? '';
      },
      exists: () => env.exists,
    };
    return { io, env, writes, setupCwds, path, dir };
  }

  it('continues after a failed pnpm install', () => {
    const { io, env, writes, path, dir } = fake();
    env.failSetup = true;
    expect(() => start(['--config', configPath, 'chore/12-x'], io, {})).toThrow('pnpm install failed');
    expect(listSlots(dir)).toMatchObject([{ issue: 12, branch: 'chore/12-x', ready: false }]);
    endStart(dir, 12);
    env.failSetup = false;
    env.exists = true;
    env.local = 'main\nchore/12-x';
    env.worktrees = `worktree ${path}\nHEAD abc\nbranch refs/heads/chore/12-x`;
    writes.length = 0;
    expect(start(['--config', configPath, 'chore/12-x'], io, {})).toBe(path);
    expect(writes.some((command) => command.join(' ').startsWith('git worktree add'))).toBe(false);
    expect(listSlots(dir)).toMatchObject([{ issue: 12, ready: true, pid: process.pid }]);
  });

  it('writes the session id at the claim and the started phase at markReady', () => {
    const { io, dir } = fake();
    start(['--config', configPath, 'chore/12-x'], io, { CLAUDE_CODE_SESSION_ID: 's1' });
    expect(listSlots(dir)).toMatchObject([{ issue: 12, ready: true, sessionId: 's1', phase: 'started' }]);
  });

  it('keeps an existing phase at markReady', () => {
    const { io, env, path, dir } = fake();
    env.failSetup = true;
    expect(() => start(['--config', configPath, 'chore/12-x'], io, {})).toThrow('pnpm install failed');
    updateSlot(dir, 12, { phase: 'planned' });
    endStart(dir, 12);
    env.failSetup = false;
    env.exists = true;
    env.local = 'main\nchore/12-x';
    env.worktrees = `worktree ${path}\nHEAD abc\nbranch refs/heads/chore/12-x`;
    start(['--config', configPath, 'chore/12-x'], io, {});
    expect(listSlots(dir)).toMatchObject([{ issue: 12, ready: true, phase: 'planned' }]);
  });

  it('gives the setup the home number of the group of the issue', () => {
    const { io, writes, dir } = fake();
    mkdirSync(dirname(dir), { recursive: true });
    writeFileSync(join(dirname(dir), 'groups.json'), JSON.stringify({ 'issue:12': { name: 'x', home: 2 } }));
    start(['--config', configPath, 'chore/12-x'], io, {});
    expect(writes).toContainEqual(expect.arrayContaining(['env', 'FLOW_SLOT=2']));
    expect(listSlots(dir)).toMatchObject([{ issue: 12, number: 2, group: 'issue:12' }]);
  });

  it('keeps a priority issue out of its group', () => {
    const { io, env, writes, dir } = fake();
    env.labels = [{ name: 'urgent' }];
    mkdirSync(dirname(dir), { recursive: true });
    writeFileSync(join(dirname(dir), 'groups.json'), JSON.stringify({ 'issue:12': { name: 'x', home: 2, turnAt: '2026-12-02T12:00:00+01:00' } }));
    start(['--config', configPath, 'chore/12-x'], io, {});
    expect(listSlots(dir)[0]).not.toHaveProperty('group');
    expect(JSON.parse(readFileSync(join(dirname(dir), 'groups.json'), 'utf8'))).toEqual({
      'issue:12': { name: 'x', home: 2, turnAt: '2026-12-02T12:00:00+01:00' },
    });
    expect(writes).toContainEqual(expect.arrayContaining(['env', 'FLOW_SLOT=1']));
  });

  it('keeps a queued issue out of its group', () => {
    const { io, dir } = fake();
    mkdirSync(dirname(dir), { recursive: true });
    writeFileSync(join(dirname(dir), 'QUEUE'), JSON.stringify({ issues: [12] }));
    start(['--config', configPath, 'chore/12-x'], io, {});
    expect(listSlots(dir)[0]).not.toHaveProperty('group');
    expect(existsSync(join(dirname(dir), 'groups.json'))).toBe(false);
  });

  it('gives a dry run the same home number', () => {
    const { io, dir } = fake();
    mkdirSync(dirname(dir), { recursive: true });
    writeFileSync(join(dirname(dir), 'groups.json'), JSON.stringify({ 'issue:12': { name: 'x', home: 2 } }));
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      start(['--config', configPath, 'chore/12-x', '--dry-run'], io, {});
      expect(error.mock.calls.map((call) => String(call[0]))).toContainEqual(expect.stringContaining('FLOW_SLOT=2'));
    } finally {
      error.mockRestore();
    }
    expect(listSlots(dir)).toEqual([]);
  });

  it('omits the session id when the environment has none', () => {
    const { io, dir } = fake();
    start(['--config', configPath, 'chore/12-x'], io, {});
    expect(listSlots(dir)[0]).not.toHaveProperty('sessionId');
  });

  it('assigns the issue and sets the configured board status', () => {
    const { io, writes } = fake();
    start(['--config', configPath, 'chore/12-x'], io, {});
    expect(writes).toContainEqual(['gh', 'issue', 'edit', '-R', 'o/r', '12', '--add-assignee', '@me']);
    expect(writes).toContainEqual([
      'gh',
      'project',
      'item-edit',
      '--id',
      'I_12',
      '--project-id',
      'PVT_1',
      '--field-id',
      'F_stage',
      '--single-select-option-id',
      'o_doing',
    ]);
  });

  it('refuses a second start', () => {
    const { io } = fake();
    start(['--config', configPath, 'chore/12-x'], io, {});
    expect(() => start(['--config', configPath, 'chore/12-x'], io, {})).toThrow(/ready/);
  });

  it('releases a fresh claim refused by a branch check', () => {
    const { io, env, dir } = fake();
    env.local = 'chore/12-other';
    expect(() => start(['--config', configPath, 'chore/12-x'], io, {})).toThrow(/already carried/);
    expect(env.heldAtCheck).toEqual([12]);
    expect(listSlots(dir)).toEqual([]);
  });

  it('releases a fresh claim refused by the board check', () => {
    const { io, env, dir } = fake();
    env.board = 'Doing';
    expect(() => start(['--config', configPath, 'chore/12-x'], io, {})).toThrow(/already Doing/);
    expect(listSlots(dir)).toEqual([]);
  });

  it('skips the board check on a rerun', () => {
    const { io, env, path, dir } = fake();
    env.failSetup = true;
    expect(() => start(['--config', configPath, 'chore/12-x'], io, {})).toThrow('pnpm install failed');
    endStart(dir, 12);
    env.failSetup = false;
    env.exists = true;
    env.worktrees = `worktree ${path}\nHEAD abc\nbranch refs/heads/chore/12-x`;
    env.board = 'Doing';
    expect(start(['--config', configPath, 'chore/12-x'], io, {})).toBe(path);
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
    env.board = 'Doing';
    expect(() => start(['--config', configPath, 'chore/12-x'], io, {})).toThrow(/already Doing/);
    expect(listSlots(dir)).toEqual([]);
  });

  it('loads the config of the main checkout without --config', () => {
    const { io, writes } = fake();
    const main = realpathSync(mkdtempSync(join(tmpdir(), 'start-issue-main-')));
    mkdirSync(join(main, '.git'));
    writeFileSync(join(main, 'flow.config.json'), readFileSync(configPath, 'utf8'));
    const read = (/** @type {string[]} */ command) =>
      command.join(' ') === 'git rev-parse --path-format=absolute --git-common-dir' ? join(main, '.git') : io.read(command);
    const path = start(['chore/12-x'], { ...io, read }, {});
    expect(path).toBe(join(main, '.claude/worktrees/chore+12-x'));
    expect(writes).toContainEqual(['git', 'worktree', 'add', '-b', 'chore/12-x', path, 'origin/trunk']);
  });

  it('writes no slot on dry run', () => {
    const { io, writes, path, dir } = fake();
    expect(start(['--config', configPath, 'chore/12-x', '--dry-run'], io, {})).toBe(path);
    expect(listSlots(dir)).toEqual([]);
    expect(writes).toEqual([]);
  });

  it('plans a rerun on dry run without writing', () => {
    const { io, env, writes, path, dir } = fake();
    env.failSetup = true;
    expect(() => start(['--config', configPath, 'chore/12-x'], io, {})).toThrow('pnpm install failed');
    endStart(dir, 12);
    env.failSetup = false;
    env.exists = true;
    env.local = 'main\nchore/12-x';
    env.worktrees = `worktree ${path}\nHEAD abc\nbranch refs/heads/chore/12-x`;
    writes.length = 0;
    expect(start(['--config', configPath, 'chore/12-x', '--dry-run'], io, {})).toBe(path);
    expect(writes).toEqual([]);
    expect(listSlots(dir)).toMatchObject([{ issue: 12, ready: false }]);
  });

  it('refuses a dry run over the cap without writing', () => {
    const { io, writes, dir } = fake();
    for (let issue = 100; issue < 100 + slotCap; issue++) claim(dir, issue, `chore/${issue}-x`, () => false, slotCap);
    const before = listSlots(dir);
    expect(() => start(['--config', configPath, 'chore/12-x', '--dry-run'], io, {})).toThrow('slots are held');
    expect(writes).toEqual([]);
    expect(listSlots(dir)).toEqual(before);
  });

  describe('full cap', () => {
    /**
     * @param {ReturnType<typeof fake>} found
     * @param {string | undefined} sessions
     */
    function fill(found, sessions) {
      for (let issue = 100; issue < 100 + slotCap; issue++) {
        claim(found.dir, issue, `chore/${issue}-x`, () => false, slotCap, true);
        updateSlot(found.dir, issue, { claimedAt: new Date(Date.now() - 6 * 60 * 1000).toISOString() });
      }
      const read = found.io.read;
      found.io.read = (command) => {
        if (command.join(' ') !== 'claude agents --json') return read(command);
        if (sessions === undefined) throw new Error('spawnSync claude ENOENT');
        return sessions;
      };
    }

    it('lists each reserved slot without a session as an orphan with its release command', () => {
      const found = fake();
      fill(found, JSON.stringify([]));
      expect(() => start(['--config', configPath, 'chore/12-x'], found.io, {})).toThrow(
        new RegExp(
          `^https://github.com/o/r/issues/12: ${slotCap} of ${slotCap} slots are held\\n#100 chore/100-x claimed \\S+: node \\S+flow\\.mjs release 100\\n`,
        ),
      );
    });

    it('adds session state unknown and no lines when the sessions cannot be read', () => {
      const found = fake();
      fill(found, undefined);
      expect(() => start(['--config', configPath, 'chore/12-x'], found.io, {})).toThrow(
        `${slotCap} of ${slotCap} slots are held\nsession state unknown: run outside the sandbox`,
      );
    });

    it('lists no stale slot in a dry run refusal', () => {
      const found = fake();
      fill(found, JSON.stringify([]));
      claim(found.dir, 99, 'chore/99-x', () => false, slotCap + 1);
      endStart(found.dir, 99);
      let message = '';
      try {
        start(['--config', configPath, 'chore/12-x', '--dry-run'], found.io, {});
      } catch (error) {
        message = error instanceof Error ? error.message : '';
      }
      expect(message).toContain(`${slotCap} of ${slotCap} slots are held`);
      expect(message).toContain('#100 chore/100-x');
      expect(message).not.toContain('#99 ');
    });

    it('reads no sessions below the cap', () => {
      const found = fake();
      const read = found.io.read;
      found.io.read = (command) => {
        if (command.join(' ') === 'claude agents --json') throw new Error('sessions read below the cap');
        return read(command);
      };
      expect(start(['--config', configPath, 'chore/12-x'], found.io, {})).toBe(found.path);
    });
  });

  describe('reaped slot', () => {
    /**
     * @param {string} state
     * @param {string[]} labels
     * @param {boolean} [failRead]
     */
    function withReaped(state, labels, failRead = false) {
      const found = fake();
      claim(found.dir, 99, 'chore/99-x', () => false, slotCap);
      endStart(found.dir, 99);
      const read = found.io.read;
      found.io.read = (command) => {
        if (command.join(' ') !== 'gh issue view -R o/r 99 --json title,state,assignees,labels,url,projectItems,parent') return read(command);
        if (failRead) throw new Error('gh down');
        return JSON.stringify({
          title: 'Old',
          state,
          assignees: [],
          labels: labels.map((name) => ({ name })),
          url: '',
          projectItems: [],
          parent: null,
        });
      };
      return found;
    }

    it('loses the question label of a closed issue with one write', () => {
      const found = withReaped('CLOSED', ['asks']);
      start(['--config', configPath, 'chore/12-x'], found.io, {});
      expect(listSlots(found.dir).map((slot) => slot.issue)).toEqual([12]);
      expect(found.writes.filter((command) => command.includes('99'))).toEqual([
        ['gh', 'issue', 'edit', '-R', 'o/r', '99', '--remove-label', 'asks'],
      ]);
    });

    it('keeps the question label of an open issue', () => {
      const found = withReaped('OPEN', ['asks']);
      start(['--config', configPath, 'chore/12-x'], found.io, {});
      expect(found.writes.filter((command) => command.includes('99'))).toEqual([]);
    });

    it('still starts when the label read fails', () => {
      const found = withReaped('CLOSED', ['asks'], true);
      expect(start(['--config', configPath, 'chore/12-x'], found.io, {})).toBe(found.path);
      expect(listSlots(found.dir).map((slot) => slot.issue)).toEqual([12]);
    });
  });

  it('refuses a dry run on an abandoned own slot Doing', () => {
    const { io, env, dir } = fake();
    env.failSetup = true;
    expect(() => start(['--config', configPath, 'chore/12-x'], io, {})).toThrow('pnpm install failed');
    endStart(dir, 12);
    env.failSetup = false;
    env.board = 'Doing';
    expect(() => start(['--config', configPath, 'chore/12-x', '--dry-run'], io, {})).toThrow(/already Doing/);
    expect(listSlots(dir)).toMatchObject([{ issue: 12, ready: false }]);
  });

  it('writes no slot when the issue is parked', () => {
    const { io, env, dir } = fake();
    env.labels = [{ name: 'paused' }];
    expect(() => start(['--config', configPath, 'chore/12-x'], io, {})).toThrow(/issue is parked: label paused/);
    expect(listSlots(dir)).toEqual([]);
  });

  it('refuses an issue whose author is no collaborator', () => {
    const { io, env, writes, dir } = fake();
    env.roles = '12\tNONE\tfalse\t9\tUser';
    expect(() => start(['--config', configPath, 'chore/12-x'], io, {})).toThrow('https://github.com/o/r/issues/12: author NONE');
    expect(listSlots(dir)).toEqual([]);
    expect(writes).toEqual([]);
  });

  it('refuses an issue with no author role', () => {
    const { io, env, writes, dir } = fake();
    env.roles = '';
    expect(() => start(['--config', configPath, 'chore/12-x'], io, {})).toThrow('https://github.com/o/r/issues/12: author unknown');
    expect(listSlots(dir)).toEqual([]);
    expect(writes).toEqual([]);
  });

  it('starts an issue of the trusted bot', () => {
    const { io, env, path } = fake();
    const botPath = join(mkdtempSync(join(tmpdir(), 'start-issue-bot-')), 'flow.config.json');
    writeFileSync(botPath, JSON.stringify({ ...JSON.parse(readFileSync(configPath, 'utf8')), trustedBotId: 700 }));
    env.roles = '12\tNONE\tfalse\t700\tBot';
    expect(start(['--config', botPath, 'chore/12-x'], io, {})).toBe(path);
  });

  it('refuses while paused', () => {
    const { io, writes, dir } = fake();
    const pause = writePause(pausePath(dirname(dirname(dir)), stateDir), 'main red');
    expect(() => start(['--config', configPath, 'chore/12-x'], io, {})).toThrow(
      `https://github.com/o/r/issues/12: paused since ${pause.at}: main red`,
    );
    expect(listSlots(dir)).toEqual([]);
    expect(writes).toEqual([]);
  });

  it('refuses a dry run while paused and writes nothing', () => {
    const { io, writes, dir } = fake();
    const pause = writePause(pausePath(dirname(dirname(dir)), stateDir), 'main red');
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      expect(() => start(['--config', configPath, 'chore/12-x', '--dry-run'], io, {})).toThrow(
        `https://github.com/o/r/issues/12: paused since ${pause.at}: main red`,
      );
      expect(error.mock.calls.map((call) => String(call[0]))).not.toContainEqual(expect.stringContaining('would claim'));
    } finally {
      error.mockRestore();
    }
    expect(listSlots(dir)).toEqual([]);
    expect(writes).toEqual([]);
  });

  it('plans a dry run for the issue the pause allows', () => {
    const { io, path, dir } = fake();
    const file = pausePath(dirname(dirname(dir)), stateDir);
    writeFileSync(file, JSON.stringify({ ...writePause(file, 'main red'), allow: 12 }));
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      expect(start(['--config', configPath, 'chore/12-x', '--dry-run'], io, {})).toBe(path);
    } finally {
      error.mockRestore();
    }
  });

  it('creates the worktree from the base ref and runs the setup in it', () => {
    const { io, writes, path } = fake();
    start(['--config', configPath, 'chore/12-x'], io, {});
    expect(writes).toContainEqual(['git', 'worktree', 'add', '-b', 'chore/12-x', path, 'origin/trunk']);
    expect(writes).toContainEqual(['env', 'FLOW_SLOT=1', 'sh', '-c', 'pnpm install']);
    expect(writes.findIndex((command) => command[0] === 'env')).toBeGreaterThan(writes.findIndex((command) => command[1] === 'worktree'));
  });

  it('runs worktreeSetup through sh with FLOW_SLOT', () => {
    const { io, writes, setupCwds, path } = fake();
    start(['--config', configPath, 'chore/12-x'], io, {});
    expect(writes).toContainEqual(['env', 'FLOW_SLOT=1', 'sh', '-c', 'pnpm install']);
    expect(setupCwds).toEqual([path]);
  });

  it('passes worktreeSetup to sh as written', () => {
    const { io, writes } = fake();
    const spacedPath = join(mkdtempSync(join(tmpdir(), 'start-issue-spaced-')), 'flow.config.json');
    writeFileSync(spacedPath, JSON.stringify({ ...JSON.parse(readFileSync(configPath, 'utf8')), worktreeSetup: 'pnpm  install && make ports' }));
    start(['--config', spacedPath, 'chore/12-x'], io, {});
    expect(writes).toContainEqual(['env', 'FLOW_SLOT=1', 'sh', '-c', 'pnpm  install && make ports']);
  });

  it('prints the slot number in the dry run', () => {
    const { io } = fake();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      start(['--config', configPath, 'chore/12-x', '--dry-run'], io, {});
      expect(error.mock.calls.map((call) => String(call[0]))).toContainEqual(
        expect.stringContaining('would run: env FLOW_SLOT=1 sh -c pnpm install'),
      );
    } finally {
      error.mockRestore();
    }
  });
  describe('continue', () => {
    /**
     * @param {ReturnType<typeof fake>} found
     * @param {string} [branch]
     */
    function withWorktree(found, branch = 'chore/12-x') {
      found.env.exists = true;
      found.env.local = `main\n${branch}`;
      found.env.remote = `origin/trunk\norigin/${branch}`;
      found.env.worktrees = `worktree ${found.path}\nHEAD abc\nbranch refs/heads/${branch}`;
      found.env.board = 'Doing';
    }

    /**
     * @param {ReturnType<typeof fake>} found
     * @param {string | undefined} sessionId
     */
    function reserve(found, sessionId) {
      claim(found.dir, 12, 'chore/12-x', () => false, slotCap, true, sessionId);
      endStart(found.dir, 12);
    }

    /**
     * @param {ReturnType<typeof fake>} found
     * @param {string | undefined} sessionId
     */
    function ready(found, sessionId) {
      mkdirSync(found.dir, { recursive: true });
      const { pid } = spawnSync(process.execPath, ['-e', '']);
      writeFileSync(
        join(found.dir, '12.json'),
        JSON.stringify({
          issue: 12,
          branch: 'chore/12-x',
          claimedAt: '2026-11-30T09:00:00.000Z',
          ready: true,
          pid,
          phase: 'implemented',
          head: 'abc123',
          phaseAt: '2026-11-30T10:00:00.000Z',
          ...(sessionId && { sessionId }),
        }),
      );
    }

    /** @type {Record<string, (found: ReturnType<typeof fake>, sessionId: string | undefined) => void>} */
    const setups = { 'no slot': () => {}, 'a reserved slot': reserve, 'a ready slot': ready };

    /**
     * @param {ReturnType<typeof fake>} found
     * @param {Record<string, string | undefined>} env
     * @returns {{ path: string, stderr: string }}
     */
    function run(found, env) {
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      try {
        const path = start(['--config', configPath, 'chore/12-x'], found.io, env);
        return { path, stderr: error.mock.calls.map((call) => String(call[0])).join('\n') };
      } finally {
        error.mockRestore();
      }
    }

    it('continues in the worktree without a slot', () => {
      const found = fake();
      withWorktree(found);
      const { path, stderr } = run(found, {});
      expect(path).toBe(found.path);
      expect(stderr.split('\n')).toContain('continued');
      expect(found.writes.some((command) => command.join(' ').startsWith('git worktree add'))).toBe(false);
      expect(found.writes).toContainEqual(['env', 'FLOW_SLOT=1', 'sh', '-c', 'pnpm install']);
      expect(found.writes).toContainEqual(['gh', 'issue', 'edit', '-R', 'o/r', '12', '--add-assignee', '@me']);
      expect(listSlots(found.dir)).toMatchObject([{ issue: 12, branch: 'chore/12-x', ready: true, pid: process.pid, phase: 'started' }]);
    });

    it('prints continued and then the worker line', () => {
      const found = fake();
      withWorktree(found);
      const lines = run(found, {}).stderr.split('\n');
      expect(lines[lines.indexOf('continued') + 1]).toBe(`This session is the worker of #12. It continues in ${found.path}.`);
    });

    it('continues a reserved slot and clears the reservation', () => {
      const found = fake();
      withWorktree(found);
      reserve(found, undefined);
      expect(run(found, {}).stderr.split('\n')).toContain('continued');
      const [slot] = listSlots(found.dir);
      expect(slot).toMatchObject({ issue: 12, ready: true, pid: process.pid, phase: 'started' });
      expect(slot).not.toHaveProperty('reserved');
    });

    it('continues a ready slot whose start ended and takes the caller session id', () => {
      const found = fake();
      withWorktree(found);
      ready(found, 'old');
      found.env.sessions = JSON.stringify([{ pid: 1, cwd: '/elsewhere', sessionId: 's1', status: 'busy' }]);
      expect(run(found, { CLAUDE_CODE_SESSION_ID: 's1' }).stderr.split('\n')).toContain('continued');
      expect(listSlots(found.dir)).toMatchObject([{ issue: 12, ready: true, pid: process.pid, sessionId: 's1' }]);
    });

    it('keeps the phase, head and phase time of a continued slot', () => {
      const found = fake();
      withWorktree(found);
      ready(found, undefined);
      run(found, {});
      expect(listSlots(found.dir)).toMatchObject([
        { issue: 12, ready: true, phase: 'implemented', head: 'abc123', phaseAt: '2026-11-30T10:00:00.000Z', claimedAt: '2026-11-30T09:00:00.000Z' },
      ]);
    });

    it('continues when only the own session works in the worktree', () => {
      const found = fake();
      withWorktree(found);
      ready(found, 'old');
      found.env.sessions = JSON.stringify([{ pid: 1, cwd: found.path, sessionId: 's1', status: 'busy' }]);
      expect(run(found, { CLAUDE_CODE_SESSION_ID: 's1' }).stderr.split('\n')).toContain('continued');
      expect(listSlots(found.dir)).toMatchObject([{ issue: 12, ready: true, sessionId: 's1' }]);
    });

    it('continues when the slot was resumed a moment ago', () => {
      const found = fake();
      withWorktree(found);
      ready(found, undefined);
      updateSlot(found.dir, 12, { resumedAt: new Date().toISOString() });
      expect(run(found, {}).stderr.split('\n')).toContain('continued');
    });

    describe.each(Object.keys(setups))('with %s', (setup) => {
      /** @param {ReturnType<typeof fake>} found */
      function prepare(found) {
        withWorktree(found);
        setups[setup]?.(found, 'other');
        return listSlots(found.dir);
      }

      it('refuses when another session works under the worktree', () => {
        const found = fake();
        const before = prepare(found);
        found.env.sessions = JSON.stringify([{ pid: 1, cwd: `${found.path}/app`, sessionId: 'x', status: 'idle' }]);
        expect(() => start(['--config', configPath, 'chore/12-x'], found.io, {})).toThrow(`a live session works in ${found.path}`);
        expect(listSlots(found.dir)).toEqual(before);
      });

      it('refuses when the sessions cannot be read', () => {
        const found = fake();
        const before = prepare(found);
        found.env.sessions = undefined;
        expect(() => start(['--config', configPath, 'chore/12-x'], found.io, {})).toThrow('session state unknown: run outside the sandbox');
        expect(listSlots(found.dir)).toEqual(before);
      });

      it('refuses when the own session is missing from the list', () => {
        const found = fake();
        const before = prepare(found);
        expect(() => start(['--config', configPath, 'chore/12-x'], found.io, { CLAUDE_CODE_SESSION_ID: 's1' })).toThrow(
          'session state unknown: run outside the sandbox',
        );
        expect(listSlots(found.dir)).toEqual(before);
      });
    });

    it.each(['a reserved slot', 'a ready slot'])('refuses when the session of %s is live elsewhere', (setup) => {
      const found = fake();
      withWorktree(found);
      setups[setup]?.(found, 'other');
      const before = listSlots(found.dir);
      found.env.sessions = JSON.stringify([{ pid: 1, cwd: '/elsewhere', sessionId: 'other', status: 'busy' }]);
      expect(() => start(['--config', configPath, 'chore/12-x'], found.io, {})).toThrow(`a live session works in ${found.path}`);
      expect(listSlots(found.dir)).toEqual(before);
    });

    it('refuses when a session with the tab name of the branch is live elsewhere', () => {
      const found = fake();
      withWorktree(found);
      ready(found, 'old');
      const before = listSlots(found.dir);
      found.env.sessions = JSON.stringify([{ pid: 1, cwd: '/elsewhere', sessionId: 'new', name: '12-x', status: 'busy' }]);
      expect(() => start(['--config', configPath, 'chore/12-x'], found.io, {})).toThrow(`a live session works in ${found.path}`);
      expect(listSlots(found.dir)).toEqual(before);
    });

    it('refuses a worktree of another branch of the issue', () => {
      const found = fake();
      withWorktree(found, 'chore/12-other');
      expect(() => start(['--config', configPath, 'chore/12-x'], found.io, {})).toThrow(/already carried by worktree chore\/12-other/);
      expect(listSlots(found.dir)).toEqual([]);
    });

    it.each(['a reserved slot', 'a ready slot'])('writes back %s byte-equal when a branch check refuses the continue', (setup) => {
      const found = fake();
      withWorktree(found);
      setups[setup]?.(found, 'old');
      const slotFile = join(found.dir, '12.json');
      const before = readFileSync(slotFile, 'utf8');
      found.env.local = 'main\nchore/12-x\nchore/12-other';
      found.env.sessions = JSON.stringify([{ pid: 1, cwd: '/elsewhere', sessionId: 's1', status: 'busy' }]);
      expect(() => start(['--config', configPath, 'chore/12-x'], found.io, { CLAUDE_CODE_SESSION_ID: 's1' })).toThrow(
        /already carried by local branch chore\/12-other/,
      );
      expect(readFileSync(slotFile, 'utf8')).toBe(before);
    });

    it('continues a continued start cut off before markReady and checks the live sessions again', () => {
      const found = fake();
      withWorktree(found);
      ready(found, 'old');
      found.env.failSetup = true;
      expect(() => start(['--config', configPath, 'chore/12-x'], found.io, {})).toThrow('pnpm install failed');
      expect(listSlots(found.dir)).toMatchObject([{ issue: 12, ready: false, phase: 'implemented' }]);
      endStart(found.dir, 12);
      found.env.failSetup = false;
      found.env.sessions = undefined;
      expect(() => start(['--config', configPath, 'chore/12-x'], found.io, {})).toThrow('session state unknown: run outside the sandbox');
      found.env.sessions = JSON.stringify([{ pid: 1, cwd: found.path, sessionId: 'x', status: 'idle' }]);
      expect(() => start(['--config', configPath, 'chore/12-x'], found.io, {})).toThrow(`a live session works in ${found.path}`);
      found.env.sessions = '[]';
      expect(run(found, {}).stderr.split('\n')).toContain('continued');
      expect(listSlots(found.dir)).toMatchObject([{ issue: 12, ready: true, pid: process.pid, phase: 'implemented', head: 'abc123' }]);
    });

    it('releases a continue without a slot refused by a branch check', () => {
      const found = fake();
      withWorktree(found);
      found.env.local = 'main\nchore/12-x\nchore/12-other';
      expect(() => start(['--config', configPath, 'chore/12-x'], found.io, {})).toThrow(/already carried by local branch chore\/12-other/);
      expect(listSlots(found.dir)).toEqual([]);
    });

    it('reads no sessions on a rerun in an existing worktree', () => {
      const found = fake();
      found.env.failSetup = true;
      expect(() => start(['--config', configPath, 'chore/12-x'], found.io, {})).toThrow('pnpm install failed');
      endStart(found.dir, 12);
      found.env.failSetup = false;
      withWorktree(found);
      found.env.sessions = undefined;
      expect(run(found, {}).stderr.split('\n')).not.toContain('continued');
      expect(listSlots(found.dir)).toMatchObject([{ issue: 12, ready: true, pid: process.pid }]);
    });

    it('plans a continue on dry run without writing', () => {
      const found = fake();
      withWorktree(found);
      ready(found, undefined);
      const before = listSlots(found.dir);
      expect(start(['--config', configPath, 'chore/12-x', '--dry-run'], found.io, {})).toBe(found.path);
      expect(found.writes).toEqual([]);
      expect(listSlots(found.dir)).toEqual(before);
    });
  });

  describe('Revive', () => {
    const herdrConfig = join(mkdtempSync(join(tmpdir(), 'start-issue-herdr-')), 'flow.config.json');
    writeFileSync(
      herdrConfig,
      JSON.stringify({
        ...JSON.parse(readFileSync(configPath, 'utf8')),
        adapters: { runner: 'herdr' },
        herdr: { spaceLabel: 'space' },
      }),
    );

    it('turns Revive off for the own terminal', () => {
      const { io, writes } = fake();
      start(['--config', herdrConfig, 'chore/12-x'], io, { HC_TERMINAL_ID: 't1' });
      expect(writes).toContainEqual(['hc', 'label', 't1', 'revive.auto=off']);
    });

    it('marks the slot ready with the own terminal', () => {
      const { io, dir } = fake();
      start(['--config', herdrConfig, 'chore/12-x'], io, { HC_TERMINAL_ID: 't5' });
      expect(listSlots(dir)).toMatchObject([{ issue: 12, ready: true, terminal: 't5' }]);
    });

    it('leaves no tab record when the start is refused', () => {
      const { io, env, dir } = fake();
      env.local = 'chore/12-other';
      expect(() => start(['--config', herdrConfig, 'chore/12-x'], io, { HC_TERMINAL_ID: 't5' })).toThrow(/already carried/);
      expect(listSlots(dir)).toEqual([]);
      expect(listTabs(join(dirname(dir), 'tabs'))).toEqual([]);
    });

    it('goes on when the label fails', () => {
      const { io, env, path, dir } = fake();
      env.failHc = true;
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      try {
        expect(start(['--config', herdrConfig, 'chore/12-x'], io, { HC_TERMINAL_ID: 't1' })).toBe(path);
      } finally {
        error.mockRestore();
      }
      expect(listSlots(dir)).toMatchObject([{ issue: 12, ready: true }]);
    });

    it('labels nothing when the claim is refused', () => {
      const { io, writes } = fake();
      start(['--config', herdrConfig, 'chore/12-x'], io, {});
      writes.length = 0;
      expect(() => start(['--config', herdrConfig, 'chore/12-x'], io, { HC_TERMINAL_ID: 't1' })).toThrow(/ready/);
      expect(writes.some((command) => command[0] === 'hc')).toBe(false);
    });

    it('labels nothing on dry run', () => {
      const { io } = fake();
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      try {
        start(['--config', herdrConfig, 'chore/12-x', '--dry-run'], io, { HC_TERMINAL_ID: 't1' });
        expect(error.mock.calls.some((call) => String(call[0]).includes('hc label'))).toBe(false);
      } finally {
        error.mockRestore();
      }
    });

    it('names the calling session as the worker and hides the tab record', () => {
      const { io, env, path } = fake();
      env.captured['hc label t1 revive.auto=off'] = JSON.stringify({ address: 't1', labels: ['revive.auto=off'] });
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      try {
        expect(start(['--config', herdrConfig, 'chore/12-x'], io, { HC_TERMINAL_ID: 't1' })).toBe(path);
        const lines = error.mock.calls.map((call) => String(call[0]));
        expect(lines).toContain(`This session is the worker of #12. It continues in ${path}.`);
        expect(lines.some((line) => line.includes('"address"'))).toBe(false);
      } finally {
        error.mockRestore();
      }
    });

    it('prints no worker line on dry run', () => {
      const { io } = fake();
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      try {
        start(['--config', herdrConfig, 'chore/12-x', '--dry-run'], io, { HC_TERMINAL_ID: 't1' });
        expect(error.mock.calls.some((call) => String(call[0]).includes('This session is the worker'))).toBe(false);
      } finally {
        error.mockRestore();
      }
    });

    it('labels nothing without a terminal id', () => {
      const { io, writes } = fake();
      start(['--config', herdrConfig, 'chore/12-x'], io, {});
      expect(writes.some((command) => command[0] === 'hc')).toBe(false);
    });

    it('makes a second start from the holding session a no-op', () => {
      const { io, env, writes, path, dir } = fake();
      const own = { CLAUDE_CODE_SESSION_ID: 's1', HC_TERMINAL_ID: 't1' };
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      try {
        start(['--config', herdrConfig, 'chore/12-x'], io, own);
        endStart(dir, 12);
        env.exists = true;
        env.local = 'main\nchore/12-x';
        env.worktrees = `worktree ${path}\nHEAD abc\nbranch refs/heads/chore/12-x`;
        env.sessions = JSON.stringify([{ pid: 1, cwd: path, sessionId: 's1', name: '12-x', status: 'busy' }]);
        const slotFile = join(dir, '12.json');
        const before = readFileSync(slotFile, 'utf8');
        writes.length = 0;
        error.mockClear();
        expect(start(['--config', herdrConfig, 'chore/12-x'], io, own)).toBe(path);
        expect(writes).toEqual([]);
        expect(readFileSync(slotFile, 'utf8')).toBe(before);
        expect(listSlots(dir)).toMatchObject([{ issue: 12, number: 1, sessionId: 's1', ready: true, terminal: 't1' }]);
        const lines = error.mock.calls.map((call) => String(call[0]));
        expect(lines[lines.indexOf('continued') + 1]).toBe(`This session is the worker of #12. It continues in ${path}.`);
      } finally {
        error.mockRestore();
      }
    });
  });
});
