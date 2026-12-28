import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { UPKEEP_PREFIX } from '../upkeep.mjs';
import { createGithubTracker, findBoardItem, findStatusOption, repositoryOf } from './github.mjs';

const board = { statusField: 'Stage', inProgress: 'Doing' };

/** @typedef {{ id?: string, options?: { id: string, name: string }[] } | null} FieldNode */

/** @param {{ id: string, project: { id: string, title: string, field: FieldNode } }[]} nodes */
const itemAnswer = (nodes) => JSON.stringify({ data: { repository: { issue: { projectItems: { nodes } } } } });

const stage = {
  id: 'F_stage',
  options: [
    { id: 'o_todo', name: 'Todo' },
    { id: 'o_doing', name: 'Doing' },
  ],
};

describe('board lookups', () => {
  const response = JSON.parse(
    itemAnswer([
      { id: 'I_other', project: { id: 'PVT_2', title: 'Other', field: null } },
      { id: 'I_61', project: { id: 'PVT_1', title: 'Roadmap', field: stage } },
    ]),
  );

  it('finds the item of the issue on the project with the title', () => {
    expect(findBoardItem(response, 61, 'Roadmap', board)).toEqual({ itemId: 'I_61', projectId: 'PVT_1', field: stage });
    expect(() => findBoardItem(response, 61, 'Missing', board)).toThrow('project item of issue 61 not found');
  });

  it('throws when the project has no status field', () => {
    expect(() => findBoardItem(response, 61, 'Other', board)).toThrow('project field Stage not found');
  });

  it('throws when the status field is not a single select field', () => {
    const other = JSON.parse(itemAnswer([{ id: 'I_61', project: { id: 'PVT_1', title: 'Roadmap', field: {} } }]));
    expect(() => findBoardItem(other, 61, 'Roadmap', board)).toThrow('project field Stage not found');
  });

  it('finds the in-progress option of the status field by the board names', () => {
    expect(findStatusOption(stage, board)).toBe('o_doing');
    expect(() => findStatusOption({ id: 'F_stage', options: [] }, board)).toThrow('Stage option Doing not found');
  });
});

describe('repositoryOf', () => {
  it.each([
    ['git@github-personal:acme/widgets.git'],
    ['git@github.com:acme/widgets'],
    ['ssh://git@github.com/acme/widgets.git'],
    ['ssh://git@github.com:22/acme/widgets.git'],
    ['https://github.com/acme/widgets.git'],
    ['https://github.com/acme/widgets'],
    ['https://github.com/acme/widgets/'],
  ])('reads the owner and the name of %s', (url) => {
    expect(repositoryOf(url)).toEqual({ nameWithOwner: 'acme/widgets', owner: 'acme' });
  });

  it.each([[''], ['widgets'], ['acme/widgets'], ['git@github.com:widgets.git']])('throws on the unparsable url %j', (url) => {
    expect(() => repositoryOf(url)).toThrow(`cannot read the repository from the remote url ${url}`);
  });
});

describe('createGithubTracker', () => {
  const remotes = /** @type {Record<string, string>} */ ({
    'git remote': 'origin\nfork\n',
    'git remote get-url origin': 'git@github-personal:acme/widgets.git\n',
  });

  /**
   * @param {(command: string[]) => string | undefined} answer
   * @param {string} [output]
   */
  function recorder(answer, output = '') {
    /** @type {string[][]} */
    const reads = [];
    /** @type {string[][]} */
    const writes = [];
    /** @type {string[][]} */
    const git = [];
    const exec = {
      read: (/** @type {string[]} */ command) => {
        const isGit = command[0] === 'git';
        (isGit ? git : reads).push(command);
        const text = isGit ? remotes[command.join(' ')] : answer(command);
        if (text === undefined) throw new Error(`unexpected read: ${command.join(' ')}`);
        return text;
      },
      write: (/** @type {string[]} */ command) => {
        writes.push(command);
        return output;
      },
    };
    return { exec, reads, writes, git };
  }

  /**
   * @param {Record<string, string>} answers
   * @param {number} [trustedBotId]
   */
  function fake(answers, trustedBotId) {
    const { exec, reads, writes, git } = recorder((command) => answers[command.join(' ')]);
    return { tracker: createGithubTracker(exec, board, 'origin/trunk', trustedBotId), reads, writes, git };
  }

  it('reads the repository from the remote of baseRef', () => {
    const { tracker, git } = fake({});
    expect(tracker.repository()).toEqual({ nameWithOwner: 'acme/widgets', owner: 'acme' });
    expect(tracker.repository()).toEqual({ nameWithOwner: 'acme/widgets', owner: 'acme' });
    expect(git).toEqual([
      ['git', 'remote'],
      ['git', 'remote', 'get-url', 'origin'],
    ]);
  });

  it('runs no gh command to read the repository', () => {
    const { tracker, reads } = fake({});
    tracker.repository();
    expect(reads).toEqual([]);
  });

  it('throws when no remote prefixes baseRef', () => {
    const exec = { read: () => 'fork\n', write: () => '' };
    expect(() => createGithubTracker(exec, board, 'origin/trunk').repository()).toThrow('no git remote matches baseRef origin/trunk');
  });

  describe('repository argument', () => {
    const view = JSON.stringify({
      title: 'T',
      createdAt: '2026-12-01T09:00:00Z',
      milestone: null,
      labels: [],
      body: '',
      comments: [],
      parent: null,
      attempt: 1,
      jobs: [],
    });
    const repoView = JSON.stringify({
      nameWithOwner: 'acme/widgets',
      owner: { login: 'acme' },
      projectsV2: { Nodes: [{ number: 1, closed: false }] },
    });

    /** @param {string[]} command */
    function apiAnswer(command) {
      if (command[2] === 'user') return 'me';
      return command.includes('--jq') || command.includes('--paginate') ? '' : '[]';
    }

    /** @param {string[]} command */
    function answer(command) {
      if (command[1] === 'repo') return repoView;
      if (command[1] === 'project') return JSON.stringify({ fields: [] });
      if (command[1] === 'api') return apiAnswer(command);
      return command[2] === 'view' ? view : '[]';
    }

    /** @param {string[]} command */
    function namesRepository(command) {
      if (command[3] === '-R') return command[4] === 'acme/widgets';
      if (command[1] === 'repo' && command[2] === 'view') return command[3] === 'acme/widgets';
      const free = [['api', 'user'], ['api', 'graphql'], ['project']];
      const hasPath = command.some((word) => word.startsWith('repos/acme/widgets/'));
      return hasPath || free.some((prefix) => prefix.every((word, index) => command[index + 1] === word));
    }

    it('puts -R right after the subcommand, or names the repository in another form', () => {
      const { exec, reads, writes } = recorder(answer, 'https://github.com/acme/widgets/issues/1');
      const wide = createGithubTracker(exec, board, 'origin/trunk');
      const calls = [
        () => wide.issue(1),
        () => wide.history(1),
        () => wide.laterIssues('M1', 't'),
        () => wide.laterIssues(null, 't'),
        () => wide.authorRole(1),
        () => wide.authorRoles(),
        () => wide.issueState(1),
        () => wide.login(),
        () => wide.pullRequestState('b'),
        () => wide.openPullRequests(),
        () => wide.workflowRuns('w.yml', 'b'),
        () => wide.runJobs(1),
        () => wide.blockers(1),
        () => wide.assign(1),
        () => wide.unassign(1),
        () => wide.label(1, 'x', true),
        () => wide.addBlocker(1, 2),
        () => wide.comment(1, 'x'),
        () => wide.labels(),
        () => wide.createLabel('x', 'd'),
        () => wide.boardGaps(),
        () => wide.closeIssue(1, 'x'),
        () => wide.createIssue({ title: 't', body: 'b', milestone: 'm', labels: [] }),
        () => wide.openParents(),
        () => wide.openIssues(),
        () => wide.scopes(),
      ];
      for (const call of calls) call();
      const commands = [...reads, ...writes];
      expect(commands.length).toBeGreaterThanOrEqual(calls.length);
      for (const command of commands) expect(namesRepository(command), command.join(' ')).toBe(true);
    });
  });

  it('reads the issue with its assignees, labels, url, board items and group', () => {
    const command = 'gh issue view -R acme/widgets 12 --json title,state,assignees,labels,url,projectItems,parent';
    const issue = { state: 'OPEN', assignees: [], labels: [{ name: 'tools' }], url: 'https://example.test/12', projectItems: [] };
    const parent = { number: 9, title: 'Parent', state: 'OPEN', url: 'https://example.test/9' };
    const sub = fake({ [command]: JSON.stringify({ ...issue, title: 'Twelve', parent }) });
    expect(sub.tracker.issue(12)).toEqual({ ...issue, group: { key: 'parent:9', name: 'Parent' } });
    expect(sub.reads).toHaveLength(1);
    const single = fake({ [command]: JSON.stringify({ ...issue, title: 'Twelve', parent: null }) });
    expect(single.tracker.issue(12)).toEqual({ ...issue, group: { key: 'issue:12', name: 'Twelve' } });
  });

  it('reads the state and the login', () => {
    const { tracker } = fake({ 'gh issue view -R acme/widgets 12 --json state --jq .state': 'CLOSED', 'gh api user --jq .login': 'me' });
    expect(tracker.issueState(12)).toBe('CLOSED');
    expect(tracker.login()).toBe('me');
  });

  it('reads the blockers of the issue in the repository', () => {
    const blockers = [{ number: 5, state: 'open', html_url: 'https://example.test/5' }];
    const { tracker } = fake({ 'gh api repos/acme/widgets/issues/12/dependencies/blocked_by?per_page=100': JSON.stringify(blockers) });
    expect(tracker.blockers(12)).toEqual(blockers);
  });

  it('reads the author role of the issue in the repository', () => {
    const { tracker } = fake({ 'gh api repos/acme/widgets/issues/12 --jq .author_association': 'NONE' });
    expect(tracker.authorRole(12)).toBe('NONE');
  });

  describe('author roles of the open issues', () => {
    const command =
      'gh api --paginate repos/acme/widgets/issues?state=open&per_page=100 --jq .[] | [.number, .author_association, (.pull_request != null), .user.id, .user.type] | @tsv';
    const authored = [
      '1\tOWNER\tfalse\t1\tUser',
      '2\tNONE\tfalse\t700\tBot',
      '3\tCONTRIBUTOR\tfalse\t701\tBot',
      '4\tNONE\tfalse\t700\tUser',
      '5\tNONE\tfalse\t\t',
    ].join('\n');

    it('gives the trusted bot role only to an issue of the configured account id and the type Bot', () => {
      const { tracker } = fake({ [command]: authored }, 700);
      expect(tracker.authorRoles()).toEqual({ 1: 'OWNER', 2: 'trusted-bot', 3: 'CONTRIBUTOR', 4: 'NONE', 5: 'NONE' });
    });

    it('keeps the tracker role of the bot without a configured id', () => {
      expect(fake({ [command]: authored }).tracker.authorRoles()[2]).toBe('NONE');
    });

    it('ignores a pull request of the trusted bot', () => {
      expect(fake({ [command]: '6\tNONE\ttrue\t700\tBot' }, 700).tracker.authorRoles()).toEqual({});
    });

    it('keeps the tracker role of the bot in the read of one issue', () => {
      const single = 'gh api repos/acme/widgets/issues/12 --jq .author_association';
      expect(fake({ [single]: 'NONE' }, 700).tracker.authorRole(12)).toBe('NONE');
    });

    it('maps each open issue number to its author role', () => {
      const { tracker, reads } = fake({ [command]: '12\tOWNER\tfalse\n13\tNONE\tfalse\n' });
      expect(tracker.authorRoles()).toEqual({ 12: 'OWNER', 13: 'NONE' });
      expect(reads.filter((read) => read[0] === 'gh' && read[1] === 'api')).toHaveLength(1);
    });

    it('ignores a pull request line and a line without a role', () => {
      const { tracker } = fake({ [command]: '12\tOWNER\tfalse\n14\tOWNER\ttrue\n15\t\tfalse\n' });
      expect(tracker.authorRoles()).toEqual({ 12: 'OWNER' });
    });

    it('returns an empty record when no issue is open', () => {
      expect(fake({ [command]: '' }).tracker.authorRoles()).toEqual({});
    });
  });

  it('reads the state of the newest pull request of the branch in this repository', () => {
    const command = 'gh pr list -R acme/widgets --head chore/7-x --state all --json state,isCrossRepository --limit 100';
    const stateOf = (/** @type {{ state: string, isCrossRepository: boolean }[]} */ rows) =>
      fake({ [command]: JSON.stringify(rows) }).tracker.pullRequestState('chore/7-x');
    expect(stateOf([])).toBe('none');
    expect(stateOf([{ state: 'CLOSED', isCrossRepository: false }])).toBe('CLOSED');
    expect(
      stateOf([
        { state: 'OPEN', isCrossRepository: true },
        { state: 'MERGED', isCrossRepository: false },
        { state: 'CLOSED', isCrossRepository: false },
      ]),
    ).toBe('MERGED');
    expect(
      stateOf([
        { state: 'OPEN', isCrossRepository: true },
        { state: 'MERGED', isCrossRepository: true },
      ]),
    ).toBe('none');
  });

  describe('open pull requests', () => {
    const command =
      'gh pr list -R acme/widgets --state open --limit 100 --json number,title,headRefName,createdAt,statusCheckRollup,isCrossRepository';
    const pull = { number: 9, title: 'Ship it', headRefName: 'chore/9-x', createdAt: '2026-12-08T07:03:12Z', isCrossRepository: false };
    const open = (/** @type {Record<string, unknown>} */ fields) =>
      fake({ [command]: JSON.stringify([{ ...pull, ...fields }]) }).tracker.openPullRequests();
    const checks = (/** @type {unknown[]} */ ...rollup) => open({ statusCheckRollup: rollup })[0];
    const run = (/** @type {string} */ name, /** @type {string} */ conclusion, fields = {}) => ({
      __typename: 'CheckRun',
      name,
      workflowName: 'ci',
      status: conclusion === '' ? 'IN_PROGRESS' : 'COMPLETED',
      conclusion,
      startedAt: '2026-12-08T07:10:00Z',
      ...fields,
    });
    const commitStatus = (/** @type {string} */ context, /** @type {string} */ state) => ({
      __typename: 'StatusContext',
      context,
      state,
      startedAt: '2026-12-08T07:10:00Z',
    });

    it('lists them with their head branch, creation time and check results and no raw rollup', () => {
      expect(open({ statusCheckRollup: [run('check', 'SUCCESS')] })).toEqual([{ ...pull, failedChecks: [], unfinished: false }]);
    });

    it('marks a pull request whose head is in another repository', () => {
      expect(open({ isCrossRepository: true })[0]?.isCrossRepository).toBe(true);
      expect(open({})[0]?.isCrossRepository).toBe(false);
    });

    it('names each failed check run and commit status', () => {
      expect(checks(run('check', 'FAILURE'), run('e2e', 'CANCELLED'), commitStatus('ci/outside', 'ERROR'))?.failedChecks).toEqual([
        'check',
        'e2e',
        'ci/outside',
      ]);
    });

    it('counts a success, a neutral and a skipped result as neither failed nor unfinished', () => {
      expect(checks(run('a', 'SUCCESS'), run('b', 'NEUTRAL'), run('c', 'SKIPPED'), commitStatus('d', 'SUCCESS'))).toMatchObject({
        failedChecks: [],
        unfinished: false,
      });
    });

    it.each([
      ['a running check run', run('check', '')],
      ['a pending commit status', commitStatus('ci/outside', 'PENDING')],
      ['an expected commit status', commitStatus('ci/outside', 'EXPECTED')],
    ])('marks %s as unfinished', (_name, check) => {
      expect(checks(check)).toMatchObject({ failedChecks: [], unfinished: true });
    });

    it('takes the newest run of a check in either order', () => {
      const old = run('check', 'FAILURE', { startedAt: '2026-12-08T07:10:00Z' });
      const rerun = run('check', 'SUCCESS', { startedAt: '2026-12-08T07:40:00Z' });
      expect(checks(old, rerun)).toMatchObject({ failedChecks: [], unfinished: false });
      expect(checks(rerun, old)).toMatchObject({ failedChecks: [], unfinished: false });
    });

    it('reads a check without a start time as the oldest run in either order', () => {
      const unstarted = run('check', '', { startedAt: undefined });
      const finished = run('check', 'FAILURE');
      expect(checks(unstarted, finished)).toMatchObject({ failedChecks: ['check'], unfinished: false });
      expect(checks(finished, unstarted)).toMatchObject({ failedChecks: ['check'], unfinished: false });
      expect(checks(unstarted)).toMatchObject({ failedChecks: [], unfinished: true });
    });

    it('keeps one check name of two workflows as two checks', () => {
      const red = run('build', 'FAILURE', { workflowName: 'preview', startedAt: '2026-12-08T07:10:00Z' });
      const green = run('build', 'SUCCESS', { workflowName: 'ci', startedAt: '2026-12-08T07:40:00Z' });
      expect(checks(red, green)?.failedChecks).toEqual(['build']);
    });

    it.each([
      ['a null rollup', { statusCheckRollup: null }],
      ['no rollup', {}],
    ])('gives no failed and no unfinished check for %s', (_name, fields) => {
      expect(open(fields)).toEqual([{ ...pull, failedChecks: [], unfinished: false }]);
    });
  });

  it('lists the newest runs of a workflow on a branch', () => {
    const command =
      'gh run list -R acme/widgets --workflow ship.yml --branch trunk --limit 20 --json databaseId,attempt,status,createdAt,workflowName';
    const answer = [
      { databaseId: 41, attempt: 2, status: 'completed', createdAt: '2026-12-08T06:59:33Z', workflowName: 'Ship' },
      { databaseId: 42, attempt: 1, status: 'in_progress', createdAt: '2026-12-08T07:02:00Z', workflowName: 'Ship' },
    ];
    expect(fake({ [command]: JSON.stringify(answer) }).tracker.workflowRuns('ship.yml', 'trunk')).toEqual([
      { id: 41, attempt: 2, status: 'completed', createdAt: '2026-12-08T06:59:33Z', workflowName: 'Ship' },
      { id: 42, attempt: 1, status: 'in_progress', createdAt: '2026-12-08T07:02:00Z', workflowName: 'Ship' },
    ]);
  });

  it('reads the attempt and the job conclusions of a run', () => {
    const command = 'gh run view -R acme/widgets 41 --json attempt,jobs';
    const answer = {
      attempt: 2,
      jobs: [
        { name: 'deploy', conclusion: 'failure', status: 'completed', steps: [] },
        { name: 'prepare', conclusion: 'success' },
      ],
    };
    expect(fake({ [command]: JSON.stringify(answer) }).tracker.runJobs(41)).toEqual({
      attempt: 2,
      jobs: [
        { name: 'deploy', conclusion: 'failure' },
        { name: 'prepare', conclusion: 'success' },
      ],
    });
  });

  it('assigns the issue to the current login', () => {
    const { tracker, writes } = fake({});
    tracker.assign(12);
    expect(writes).toEqual([['gh', 'issue', 'edit', '-R', 'acme/widgets', '12', '--add-assignee', '@me']]);
  });

  it('adds and removes a label', () => {
    const { tracker, writes } = fake({});
    tracker.label(7, 'asks', true);
    tracker.label(7, 'asks', false);
    expect(writes).toEqual([
      ['gh', 'issue', 'edit', '-R', 'acme/widgets', '7', '--add-label', 'asks'],
      ['gh', 'issue', 'edit', '-R', 'acme/widgets', '7', '--remove-label', 'asks'],
    ]);
  });

  it('closes the issue with a comment', () => {
    const { tracker, writes } = fake({});
    tracker.closeIssue(7, 'x');
    expect(writes).toEqual([['gh', 'issue', 'close', '-R', 'acme/widgets', '7', '--comment', 'x']]);
  });

  describe('createIssue', () => {
    /** @param {string} output */
    function creating(output) {
      const { exec, writes } = recorder(() => '', output);
      return { tracker: createGithubTracker(exec, board, 'origin/trunk'), writes };
    }

    it('creates the issue with its milestone and one flag per label and returns its number', () => {
      const { tracker, writes } = creating('https://github.com/acme/widgets/issues/57\n');
      expect(tracker.createIssue({ title: 'T', body: 'B', milestone: 'Stage 1', labels: ['a', 'b'] })).toBe(57);
      expect(writes).toEqual([
        ['gh', 'issue', 'create', '-R', 'acme/widgets', '--title', 'T', '--body', 'B', '--milestone', 'Stage 1', '--label', 'a', '--label', 'b'],
      ]);
    });

    it('throws when the output holds no issue url', () => {
      const { tracker } = creating('created');
      expect(() => tracker.createIssue({ title: 'T', body: 'B', milestone: 'Stage 1', labels: [] })).toThrow(
        'issue create printed no issue url: created',
      );
    });
  });

  it('lists the open issues with their labels and milestone title', () => {
    const list = [
      { number: 7, title: 'planned', labels: [{ name: 'draft' }, { name: 'tools' }], milestone: { number: 13, title: 'Stage 11: Public launch' } },
      { number: 8, title: 'bare', labels: [], milestone: null },
    ];
    const { tracker, reads } = fake({
      'gh issue list -R acme/widgets --state open --limit 500 --json number,title,labels,milestone': JSON.stringify(list),
    });
    expect(tracker.openIssues()).toEqual([
      { number: 7, title: 'planned', labels: ['draft', 'tools'], milestone: 'Stage 11: Public launch' },
      { number: 8, title: 'bare', labels: [], milestone: null },
    ]);
    expect(reads).toHaveLength(1);
  });

  it('lists the open issues that have sub-issues with their titles and sub-issues', () => {
    const subIssues = [
      { id: 'a', number: 4, title: 'first', state: 'CLOSED', url: 'u' },
      { id: 'b', number: 5, title: 'second', state: 'OPEN', url: 'u' },
    ];
    const list = [
      {
        number: 1,
        title: 'parent',
        subIssuesSummary: { total: 3, completed: 2, percentCompleted: 66 },
        subIssues: { nodes: subIssues, totalCount: 2 },
      },
      { number: 2, title: 'none', subIssuesSummary: { total: 0, completed: 0, percentCompleted: 0 }, subIssues: { nodes: [], totalCount: 0 } },
      { number: 3, title: 'bare' },
    ];
    const { tracker } = fake({
      'gh issue list -R acme/widgets --state open --limit 500 --json number,title,subIssuesSummary,subIssues': JSON.stringify(list),
    });
    expect(tracker.openParents()).toEqual([
      {
        number: 1,
        title: 'parent',
        total: 3,
        completed: 2,
        subIssues: [
          { number: 4, title: 'first', state: 'CLOSED' },
          { number: 5, title: 'second', state: 'OPEN' },
        ],
      },
    ]);
  });

  it('hashes the body and comments of open issues', () => {
    const command =
      'gh issue list -R acme/widgets --state open --limit 500 --json number,title,body,comments,assignees,labels,parent,blockedBy,projectItems';
    const sha256 = (/** @type {string} */ text) => createHash('sha256').update(text).digest('hex');
    const list = (/** @type {string} */ comment) => [
      {
        number: 1,
        title: 'First',
        body: 'a',
        comments: [{ body: comment, authorAssociation: 'OWNER' }],
        assignees: [{ login: 'me' }],
        labels: [{ name: 'tools' }, { name: 'urgent' }],
        parent: { number: 9, title: 'Parent', state: 'OPEN', url: 'https://example.test/9' },
        blockedBy: {
          nodes: [
            { number: 5, title: 'Open blocker', state: 'OPEN', url: 'https://example.test/5' },
            { number: 6, title: 'Closed blocker', state: 'CLOSED', url: 'https://example.test/6' },
          ],
          totalCount: 2,
        },
        projectItems: [{ status: { optionId: 'o1', name: 'Todo' }, title: 'Board' }],
      },
      {
        number: 2,
        title: 'Second',
        body: 'b',
        comments: [],
        assignees: [],
        labels: [],
        parent: null,
        blockedBy: { nodes: [], totalCount: 0 },
        projectItems: [],
      },
    ];
    const read = fake({ [command]: JSON.stringify(list('x')) });
    const before = read.tracker.scopes();
    expect(read.reads).toHaveLength(1);
    expect(before).toEqual([
      {
        number: 1,
        title: 'First',
        scope: sha256('a\nx'),
        assigned: true,
        labels: ['tools', 'urgent'],
        group: { key: 'parent:9', name: 'Parent' },
        body: 'a',
        parent: { number: 9, state: 'OPEN' },
        blockedBy: [5],
        projectItems: [{ status: { optionId: 'o1', name: 'Todo' }, title: 'Board' }],
      },
      {
        number: 2,
        title: 'Second',
        scope: sha256('b'),
        assigned: false,
        labels: [],
        group: { key: 'issue:2', name: 'Second' },
        body: 'b',
        parent: null,
        blockedBy: [],
        projectItems: [],
      },
    ]);
    const after = fake({ [command]: JSON.stringify(list('y')) }).tracker.scopes();
    expect(after[0]?.scope).not.toBe(before[0]?.scope);
    expect(after[1]?.scope).toBe(before[1]?.scope);
  });

  describe('scope hash of comments', () => {
    const command =
      'gh issue list -R acme/widgets --state open --limit 500 --json number,title,body,comments,assignees,labels,parent,blockedBy,projectItems';
    const sha256 = (/** @type {string} */ text) => createHash('sha256').update(text).digest('hex');
    const scopeOf = (
      /** @type {{ body: string, authorAssociation?: string }[]} */ comments,
      /** @type {number | undefined} */ trustedBotId = undefined,
    ) => {
      const list = [{ number: 1, title: 'First', body: 'a', comments, assignees: [], labels: [], parent: null, blockedBy: { nodes: [] } }];
      return fake({ [command]: JSON.stringify(list) }, trustedBotId).tracker.scopes()[0]?.scope;
    };

    it('leaves the comment of an account outside the collaborators out of the scope with a configured bot', () => {
      expect(scopeOf([{ body: 'from the bot', authorAssociation: 'NONE' }], 700)).toBe(sha256('a'));
    });

    it('ignores the comments of a stranger, a past committer and a comment without a role', () => {
      const comments = [{ body: 'x', authorAssociation: 'NONE' }, { body: 'y', authorAssociation: 'CONTRIBUTOR' }, { body: 'z' }];
      expect(scopeOf(comments)).toBe(sha256('a'));
    });

    it('hashes the comment of a collaborator', () => {
      expect(scopeOf([{ body: 'x', authorAssociation: 'COLLABORATOR' }])).toBe(sha256('a\nx'));
    });

    it('skips an upkeep comment of a collaborator', () => {
      const upkeep = { body: `${UPKEEP_PREFIX}link. Depends on #5 has no native link.`, authorAssociation: 'OWNER' };
      expect(scopeOf([upkeep])).toBe(sha256('a'));
      expect(scopeOf([{ body: 'x', authorAssociation: 'OWNER' }, upkeep])).toBe(sha256('a\nx'));
    });

    it('hashes a collaborator comment that holds the upkeep text but does not start with it', () => {
      expect(scopeOf([{ body: `see ${UPKEEP_PREFIX}link`, authorAssociation: 'OWNER' }])).toBe(sha256(`a\nsee ${UPKEEP_PREFIX}link`));
    });
  });

  it('reads the history of the issue with the comments of collaborators', () => {
    const command = 'gh issue view -R acme/widgets 12 --json createdAt,milestone,labels,body,comments';
    const update = `${UPKEEP_PREFIX}update. Scope rewritten.`;
    const view = {
      createdAt: '2026-12-01T09:00:00Z',
      milestone: { number: 3, title: 'M1', description: '' },
      labels: [{ name: 'area' }, { name: 'tools' }],
      body: 'b',
      comments: [
        { body: 'kept', authorAssociation: 'COLLABORATOR', createdAt: '2026-12-02T09:00:00Z' },
        { body: update, authorAssociation: 'OWNER', createdAt: '2026-12-03T09:00:00Z' },
        { body: 'stranger', authorAssociation: 'NONE', createdAt: '2026-12-04T09:00:00Z' },
        { body: 'no role', createdAt: '2026-12-05T09:00:00Z' },
      ],
    };
    const { tracker, reads } = fake({ [command]: JSON.stringify(view) });
    expect(tracker.history(12)).toEqual({
      createdAt: '2026-12-01T09:00:00Z',
      milestone: 'M1',
      labels: ['area', 'tools'],
      body: 'b',
      comments: [
        { body: 'kept', createdAt: '2026-12-02T09:00:00Z' },
        { body: update, createdAt: '2026-12-03T09:00:00Z' },
      ],
    });
    expect(reads).toEqual([['gh', 'issue', 'view', '-R', 'acme/widgets', '12', '--json', 'createdAt,milestone,labels,body,comments']]);
    const bare = fake({ [command]: JSON.stringify({ ...view, milestone: null, comments: [] }) });
    expect(bare.tracker.history(12)).toMatchObject({ milestone: null, comments: [] });
  });

  describe('laterIssues', () => {
    const time = '2026-12-07T08:31:43Z';
    const list = JSON.stringify([{ number: 20, title: 'Later', state: 'CLOSED', labels: [{ name: 'area' }] }]);
    const mapped = [{ number: 20, title: 'Later', state: 'CLOSED', labels: ['area'] }];

    it('lists the issues of the milestone created after the time', () => {
      const command = `gh issue list -R acme/widgets --state all --limit 500 --milestone M1 --search created:>${time} --json number,title,state,labels`;
      const { tracker, reads } = fake({ [command]: list });
      expect(tracker.laterIssues('M1', time)).toEqual(mapped);
      expect(reads).toEqual([
        [
          'gh',
          'issue',
          'list',
          '-R',
          'acme/widgets',
          '--state',
          'all',
          '--limit',
          '500',
          '--milestone',
          'M1',
          '--search',
          `created:>${time}`,
          '--json',
          'number,title,state,labels',
        ],
      ]);
    });

    it('lists the issues without a milestone created after the time', () => {
      const command = `gh issue list -R acme/widgets --state all --limit 500 --search created:>${time} no:milestone --json number,title,state,labels`;
      const { tracker, reads } = fake({ [command]: list });
      expect(tracker.laterIssues(null, time)).toEqual(mapped);
      expect(reads).toEqual([
        [
          'gh',
          'issue',
          'list',
          '-R',
          'acme/widgets',
          '--state',
          'all',
          '--limit',
          '500',
          '--search',
          `created:>${time} no:milestone`,
          '--json',
          'number,title,state,labels',
        ],
      ]);
    });
  });

  it('adds a blocker link', () => {
    const { tracker, writes } = fake({});
    tracker.addBlocker(12, 5);
    expect(writes).toEqual([['gh', 'issue', 'edit', '-R', 'acme/widgets', '12', '--add-blocked-by', '5']]);
  });

  it('comments on the issue', () => {
    const { tracker, writes } = fake({});
    tracker.comment(12, 'text');
    expect(writes).toEqual([['gh', 'issue', 'comment', '-R', 'acme/widgets', '12', '--body', 'text']]);
  });

  it('lists the label names', () => {
    const { tracker, reads } = fake({
      'gh label list -R acme/widgets --limit 1000 --json name': JSON.stringify([{ name: 'asks' }, { name: 'tools' }]),
    });
    expect(tracker.labels()).toEqual(['asks', 'tools']);
    expect(reads).toHaveLength(1);
  });

  it('creates a label', () => {
    const { tracker, writes } = fake({});
    tracker.createLabel('asks', 'd');
    expect(writes).toEqual([['gh', 'label', 'create', '-R', 'acme/widgets', 'asks', '--description', 'd']]);
  });

  describe('boardGaps', () => {
    /** @param {{ number: number, closed: boolean }[]} nodes */
    const linked = (nodes) => ({
      'gh repo view acme/widgets --json nameWithOwner,owner,projectsV2': JSON.stringify({
        nameWithOwner: 'acme/widgets',
        owner: { login: 'acme' },
        projectsV2: { Nodes: nodes },
      }),
    });
    const fieldList = (/** @type {number} */ number) => `gh project field-list ${number} --owner acme --format json --limit 1000`;
    const complete = JSON.stringify({ fields: [{ id: 'F_stage', name: 'Stage', options: [{ id: 'o_doing', name: 'Doing' }] }] });
    const open = [{ number: 1, closed: false }];

    it('reads the fields of every open linked project, skips closed ones and returns no gap', () => {
      const { tracker, reads } = fake({
        ...linked([
          { number: 1, closed: false },
          { number: 2, closed: true },
          { number: 3, closed: false },
        ]),
        [fieldList(1)]: complete,
        [fieldList(3)]: complete,
      });
      expect(tracker.boardGaps()).toEqual([]);
      expect(reads.slice(1)).toEqual([
        ['gh', 'project', 'field-list', '1', '--owner', 'acme', '--format', 'json', '--limit', '1000'],
        ['gh', 'project', 'field-list', '3', '--owner', 'acme', '--format', 'json', '--limit', '1000'],
      ]);
    });

    it('returns a gap without a field when the status field is missing', () => {
      const { tracker } = fake({ ...linked(open), [fieldList(1)]: JSON.stringify({ fields: [] }) });
      expect(tracker.boardGaps()).toEqual([{ project: 1, owner: 'acme', field: undefined }]);
    });

    it('returns the field with its options when the in-progress option is missing', () => {
      const todo = { id: 'o_todo', name: 'Todo' };
      const missing = JSON.stringify({ fields: [{ id: 'F_stage', name: 'Stage', options: [todo] }] });
      const { tracker } = fake({ ...linked(open), [fieldList(1)]: missing });
      expect(tracker.boardGaps()).toEqual([{ project: 1, owner: 'acme', field: { id: 'F_stage', options: [todo] } }]);
    });

    it('marks a status field without options as not single select', () => {
      const text = JSON.stringify({ fields: [{ id: 'F_stage', name: 'Stage' }] });
      const { tracker } = fake({ ...linked(open), [fieldList(1)]: text });
      expect(tracker.boardGaps()).toEqual([{ project: 1, owner: 'acme', field: { id: 'F_stage' }, singleSelect: false }]);
    });

    it('returns one gap for each open project that has one', () => {
      const { tracker } = fake({
        ...linked([
          { number: 1, closed: false },
          { number: 3, closed: false },
        ]),
        [fieldList(1)]: complete,
        [fieldList(3)]: JSON.stringify({ fields: [] }),
      });
      expect(tracker.boardGaps()).toEqual([{ project: 3, owner: 'acme', field: undefined }]);
    });

    it('throws when no open project is linked', () => {
      expect(() => fake(linked([])).tracker.boardGaps()).toThrow('no open project linked to acme/widgets');
      expect(() => fake(linked([{ number: 2, closed: true }])).tracker.boardGaps()).toThrow('no open project linked to acme/widgets');
    });
  });

  describe('fixBoard', () => {
    const existing = [
      { id: 'o_todo', name: 'Todo', color: 'GREEN', description: 'Not started' },
      { id: 'o_done', name: 'Done', color: 'PURPLE', description: '' },
    ];
    const gap = { project: 1, owner: 'acme', field: { id: 'F_stage', options: [{ id: 'o_todo', name: 'Todo' }] } };

    /**
     * @param {typeof existing} options
     * @param {{ statusField: string, inProgress: string }} [named]
     */
    function graphql(options, named = board) {
      /** @type {string[][]} */
      const reads = [];
      /** @type {string[][]} */
      const writes = [];
      const exec = {
        read: (/** @type {string[]} */ command) => {
          reads.push(command);
          return JSON.stringify({ data: { node: { options } } });
        },
        write: (/** @type {string[]} */ command) => {
          writes.push(command);
          return '';
        },
      };
      return { tracker: createGithubTracker(exec, named, 'origin/trunk'), reads, writes };
    }

    it('creates the missing field with the in-progress option', () => {
      const { tracker, writes } = fake({});
      tracker.fixBoard({ project: 1, owner: 'acme' });
      expect(writes).toEqual([
        [
          'gh',
          'project',
          'field-create',
          '1',
          '--owner',
          'acme',
          '--name',
          'Stage',
          '--data-type',
          'SINGLE_SELECT',
          '--single-select-options',
          'Doing',
        ],
      ]);
    });

    it('refuses to create the field for an in-progress name with a comma', () => {
      const { tracker, writes } = graphql([], { statusField: 'Stage', inProgress: 'Doing, now' });
      expect(() => tracker.fixBoard({ project: 1, owner: 'acme' })).toThrow('Doing, now');
      expect(writes).toEqual([]);
    });

    it('reads the options of the field by id', () => {
      const { tracker, reads } = graphql(existing);
      tracker.fixBoard(gap);
      expect(reads).toHaveLength(1);
      expect(reads[0]?.slice(0, 3)).toEqual(['gh', 'api', 'graphql']);
      expect(reads[0]).toContain('id=F_stage');
      expect(reads[0]?.find((word) => word.startsWith('query='))).toContain('options { id name color description }');
    });

    it('writes one mutation that keeps every existing option and adds the new one', () => {
      const { tracker, writes } = graphql(existing);
      tracker.fixBoard(gap);
      expect(writes).toEqual([
        [
          'gh',
          'api',
          'graphql',
          '-f',
          'query=mutation { updateProjectV2Field(input: { fieldId: "F_stage", singleSelectOptions: [{ id: "o_todo", name: "Todo", color: GREEN, description: "Not started" }, { id: "o_done", name: "Done", color: PURPLE, description: "" }, { name: "Doing", color: GRAY, description: "" }] }) { projectV2Field { ... on ProjectV2SingleSelectField { id } } } }',
        ],
      ]);
    });

    it('escapes a quote and a backslash in names and descriptions', () => {
      const tricky = [{ id: 'o_1', name: 'A "b"', color: 'RED', description: 'c\\d' }];
      const { tracker, writes } = graphql(tricky, { statusField: 'Stage', inProgress: 'Say "hi"' });
      tracker.fixBoard(gap);
      const query = writes[0]?.at(-1) ?? '';
      expect(query).toContain('name: "A \\"b\\""');
      expect(query).toContain('description: "c\\\\d"');
      expect(query).toContain('name: "Say \\"hi\\""');
    });

    it('throws for a color outside capital letters and writes nothing', () => {
      const { tracker, writes } = graphql([{ id: 'o_1', name: 'A', color: 'RED) { x', description: '' }]);
      expect(() => tracker.fixBoard(gap)).toThrow('RED) { x');
      expect(writes).toEqual([]);
    });

    it('refuses a field that is not single select', () => {
      const { tracker, reads, writes } = graphql(existing);
      expect(() => tracker.fixBoard({ project: 1, owner: 'acme', field: { id: 'F_stage' }, singleSelect: false })).toThrow(
        'not a single select field',
      );
      expect(reads).toEqual([]);
      expect(writes).toEqual([]);
    });
  });

  it('unassigns the current login', () => {
    const { tracker, writes } = fake({});
    tracker.unassign(12);
    expect(writes).toEqual([['gh', 'issue', 'edit', '-R', 'acme/widgets', '12', '--remove-assignee', '@me']]);
  });

  describe('board status', () => {
    const itemRead = [
      'gh',
      'api',
      'graphql',
      '-f',
      'query=query($owner:String!,$name:String!,$number:Int!,$field:String!){repository(owner:$owner,name:$name){issue(number:$number){projectItems(first:20){nodes{id project{id title field(name:$field){... on ProjectV2SingleSelectField{id options{id name}}}}}}}}}',
      '-f',
      'owner=acme',
      '-f',
      'name=widgets',
      '-F',
      'number=12',
      '-f',
      'field=Stage',
    ];

    /** @param {FieldNode} field */
    const boardAnswers = (field) => ({
      [itemRead.join(' ')]: itemAnswer([
        { id: 'I_other', project: { id: 'PVT_2', title: 'Other', field: stage } },
        { id: 'I_12', project: { id: 'PVT_1', title: 'Roadmap', field } },
      ]),
    });

    it('sets the issue in progress on the named board with one item query', () => {
      const { tracker, reads, writes } = fake(boardAnswers(stage));
      tracker.setInProgress(12, 'Roadmap');
      expect(reads).toEqual([itemRead]);
      expect(writes).toEqual([
        ['gh', 'project', 'item-edit', '--id', 'I_12', '--project-id', 'PVT_1', '--field-id', 'F_stage', '--single-select-option-id', 'o_doing'],
      ]);
    });

    it('clears the status of the issue on the named board with one item query', () => {
      const { tracker, reads, writes } = fake(boardAnswers(stage));
      tracker.clearStatus(12, 'Roadmap');
      expect(reads).toEqual([itemRead]);
      expect(writes).toEqual([['gh', 'project', 'item-edit', '--id', 'I_12', '--project-id', 'PVT_1', '--field-id', 'F_stage', '--clear']]);
    });

    it('never reads the whole board item list', () => {
      const { tracker, reads } = fake(boardAnswers(stage));
      tracker.setInProgress(12, 'Roadmap');
      tracker.clearStatus(12, 'Roadmap');
      expect(reads.flat().some((word) => word.includes('item-list'))).toBe(false);
    });

    it('throws when the issue has no item on the named board', () => {
      const { tracker, writes } = fake(boardAnswers(stage));
      expect(() => tracker.setInProgress(12, 'Missing')).toThrow('project item of issue 12 not found');
      expect(() => tracker.clearStatus(12, 'Missing')).toThrow('project item of issue 12 not found');
      expect(writes).toEqual([]);
    });

    it('throws when the status field is missing', () => {
      const { tracker, writes } = fake(boardAnswers(null));
      expect(() => tracker.setInProgress(12, 'Roadmap')).toThrow('project field Stage not found');
      expect(() => tracker.clearStatus(12, 'Roadmap')).toThrow('project field Stage not found');
      expect(writes).toEqual([]);
    });

    it('throws when the in-progress option is missing', () => {
      const { tracker, writes } = fake(boardAnswers({ id: 'F_stage', options: [{ id: 'o_todo', name: 'Todo' }] }));
      expect(() => tracker.setInProgress(12, 'Roadmap')).toThrow('Stage option Doing not found');
      expect(writes).toEqual([]);
    });
  });
});
