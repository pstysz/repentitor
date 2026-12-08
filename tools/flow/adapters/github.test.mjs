import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { describe, expect, it, vi } from 'vitest';
import { rootIo } from '../start-issue.mjs';
import { UPKEEP_PREFIX } from '../upkeep.mjs';
import { BOARD_READ_BUFFER, createGithubTracker, findItemId, findProject, findStatusOption } from './github.mjs';

const board = { statusField: 'Stage', inProgress: 'Doing' };

describe('board lookups', () => {
  const projects = { projects: [{ number: 1, id: 'PVT_1', title: 'Roadmap' }] };
  const items = {
    items: [
      { id: 'I_other_repo', content: { number: 61, repository: 'someone/else' } },
      { id: 'I_draft', content: { title: 'draft' } },
      { id: 'I_61', content: { number: 61, repository: 'acme/widgets' } },
    ],
  };
  const fields = {
    fields: [
      { id: 'F_title', name: 'Title' },
      {
        id: 'F_stage',
        name: 'Stage',
        options: [
          { id: 'o_todo', name: 'Todo' },
          { id: 'o_doing', name: 'Doing' },
        ],
      },
    ],
  };

  it('finds the project by title', () => {
    expect(findProject(projects, 'Roadmap')).toEqual({ number: 1, id: 'PVT_1' });
    expect(() => findProject(projects, 'Other')).toThrow(/Other/);
  });

  it('finds the item of the issue in the repository', () => {
    expect(findItemId(items, 61, 'acme/widgets')).toBe('I_61');
    expect(() => findItemId(items, 62, 'acme/widgets')).toThrow(/62/);
  });

  it('finds the status field and its in-progress option by the board names', () => {
    expect(findStatusOption(fields, board)).toEqual({ fieldId: 'F_stage', optionId: 'o_doing' });
    expect(() => findStatusOption({ fields: [{ id: 'F_stage', name: 'Stage', options: [] }] }, board)).toThrow(/Doing/);
    expect(() => findStatusOption({ fields: [] }, board)).toThrow(/Stage/);
  });
});

describe('createGithubTracker', () => {
  /** @param {Record<string, string>} answers */
  function fake(answers) {
    /** @type {string[][]} */
    const reads = [];
    /** @type {Record<string, number | undefined>} */
    const buffers = {};
    /** @type {string[][]} */
    const writes = [];
    const exec = {
      read: (/** @type {string[]} */ command, /** @type {number | undefined} */ maxBuffer) => {
        reads.push(command);
        buffers[command.join(' ')] = maxBuffer;
        const answer = answers[command.join(' ')];
        if (answer === undefined) throw new Error(`unexpected read: ${command.join(' ')}`);
        return answer;
      },
      write: (/** @type {string[]} */ command) => {
        writes.push(command);
        return '';
      },
    };
    return { tracker: createGithubTracker(exec, board), reads, buffers, writes };
  }

  const repository = { 'gh repo view --json nameWithOwner,owner': JSON.stringify({ nameWithOwner: 'acme/widgets', owner: { login: 'acme' } }) };

  it('reads the repository with the owner login', () => {
    expect(fake(repository).tracker.repository()).toEqual({ nameWithOwner: 'acme/widgets', owner: 'acme' });
  });

  it('reads the issue with its assignees, labels, url, board items and group', () => {
    const command = 'gh issue view 12 --json title,state,assignees,labels,url,projectItems,parent';
    const issue = { state: 'OPEN', assignees: [], labels: [{ name: 'tools' }], url: 'https://example.test/12', projectItems: [] };
    const parent = { number: 9, title: 'Parent', state: 'OPEN', url: 'https://example.test/9' };
    const sub = fake({ [command]: JSON.stringify({ ...issue, title: 'Twelve', parent }) });
    expect(sub.tracker.issue(12)).toEqual({ ...issue, group: { key: 'parent:9', name: 'Parent' } });
    expect(sub.reads).toHaveLength(1);
    const single = fake({ [command]: JSON.stringify({ ...issue, title: 'Twelve', parent: null }) });
    expect(single.tracker.issue(12)).toEqual({ ...issue, group: { key: 'issue:12', name: 'Twelve' } });
  });

  it('reads the state and the login', () => {
    const { tracker } = fake({ 'gh issue view 12 --json state --jq .state': 'CLOSED', 'gh api user --jq .login': 'me' });
    expect(tracker.issueState(12)).toBe('CLOSED');
    expect(tracker.login()).toBe('me');
  });

  it('reads the blockers of the issue in the repository', () => {
    const blockers = [{ number: 5, state: 'open', html_url: 'https://example.test/5' }];
    const { tracker } = fake({ ...repository, 'gh api repos/acme/widgets/issues/12/dependencies/blocked_by?per_page=100': JSON.stringify(blockers) });
    expect(tracker.blockers(12)).toEqual(blockers);
  });

  it('reads the author role of the issue in the repository', () => {
    const { tracker } = fake({ ...repository, 'gh api repos/acme/widgets/issues/12 --jq .author_association': 'NONE' });
    expect(tracker.authorRole(12)).toBe('NONE');
  });

  describe('author roles of the open issues', () => {
    const command =
      'gh api --paginate repos/acme/widgets/issues?state=open&per_page=100 --jq .[] | [.number, .author_association, (.pull_request != null)] | @tsv';

    it('maps each open issue number to its author role', () => {
      const { tracker, reads } = fake({ ...repository, [command]: '12\tOWNER\tfalse\n13\tNONE\tfalse\n' });
      expect(tracker.authorRoles()).toEqual({ 12: 'OWNER', 13: 'NONE' });
      expect(reads.filter((read) => read[0] === 'gh' && read[1] === 'api')).toHaveLength(1);
    });

    it('ignores a pull request line and a line without a role', () => {
      const { tracker } = fake({ ...repository, [command]: '12\tOWNER\tfalse\n14\tOWNER\ttrue\n15\t\tfalse\n' });
      expect(tracker.authorRoles()).toEqual({ 12: 'OWNER' });
    });

    it('returns an empty record when no issue is open', () => {
      expect(fake({ ...repository, [command]: '' }).tracker.authorRoles()).toEqual({});
    });
  });

  it('reads the state of the newest pull request of the branch', () => {
    const command = 'gh pr list --head chore/7-x --state all --json state --limit 1';
    expect(fake({ [command]: '[]' }).tracker.pullRequestState('chore/7-x')).toBe('none');
    expect(fake({ [command]: '[{"state":"MERGED"}]' }).tracker.pullRequestState('chore/7-x')).toBe('MERGED');
  });

  it('lists the open pull requests with their head branch and creation time', () => {
    const command = 'gh pr list --state open --limit 100 --json number,title,headRefName,createdAt';
    const answer = [{ number: 9, title: 'Ship it', headRefName: 'chore/9-x', createdAt: '2026-12-08T07:03:12Z' }];
    expect(fake({ [command]: JSON.stringify(answer) }).tracker.openPullRequests()).toEqual(answer);
  });

  it('lists the newest runs of a workflow on a branch', () => {
    const command = 'gh run list --workflow ship.yml --branch trunk --limit 20 --json databaseId,attempt,status,createdAt,workflowName';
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
    const command = 'gh run view 41 --json attempt,jobs';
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
    expect(writes).toEqual([['gh', 'issue', 'edit', '12', '--add-assignee', '@me']]);
  });

  it('adds and removes a label', () => {
    const { tracker, writes } = fake({});
    tracker.label(7, 'asks', true);
    tracker.label(7, 'asks', false);
    expect(writes).toEqual([
      ['gh', 'issue', 'edit', '7', '--add-label', 'asks'],
      ['gh', 'issue', 'edit', '7', '--remove-label', 'asks'],
    ]);
  });

  it('closes the issue with a comment', () => {
    const { tracker, writes } = fake({});
    tracker.closeIssue(7, 'x');
    expect(writes).toEqual([['gh', 'issue', 'close', '7', '--comment', 'x']]);
  });

  describe('createIssue', () => {
    /** @param {string} output */
    function creating(output) {
      /** @type {string[][]} */
      const writes = [];
      const exec = {
        read: () => '',
        write: (/** @type {string[]} */ command) => {
          writes.push(command);
          return output;
        },
      };
      return { tracker: createGithubTracker(exec, board), writes };
    }

    it('creates the issue with its milestone and one flag per label and returns its number', () => {
      const { tracker, writes } = creating('https://github.com/acme/widgets/issues/57\n');
      expect(tracker.createIssue({ title: 'T', body: 'B', milestone: 'Stage 1', labels: ['a', 'b'] })).toBe(57);
      expect(writes).toEqual([['gh', 'issue', 'create', '--title', 'T', '--body', 'B', '--milestone', 'Stage 1', '--label', 'a', '--label', 'b']]);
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
    const { tracker, reads } = fake({ 'gh issue list --state open --limit 500 --json number,title,labels,milestone': JSON.stringify(list) });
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
    const { tracker } = fake({ 'gh issue list --state open --limit 500 --json number,title,subIssuesSummary,subIssues': JSON.stringify(list) });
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
    const command = 'gh issue list --state open --limit 500 --json number,title,body,comments,assignees,labels,parent,blockedBy,projectItems';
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
    const command = 'gh issue list --state open --limit 500 --json number,title,body,comments,assignees,labels,parent,blockedBy,projectItems';
    const sha256 = (/** @type {string} */ text) => createHash('sha256').update(text).digest('hex');
    const scopeOf = (/** @type {{ body: string, authorAssociation?: string }[]} */ comments) => {
      const list = [{ number: 1, title: 'First', body: 'a', comments, assignees: [], labels: [], parent: null, blockedBy: { nodes: [] } }];
      return fake({ [command]: JSON.stringify(list) }).tracker.scopes()[0]?.scope;
    };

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
    const command = 'gh issue view 12 --json createdAt,milestone,labels,body,comments';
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
    expect(reads).toEqual([['gh', 'issue', 'view', '12', '--json', 'createdAt,milestone,labels,body,comments']]);
    const bare = fake({ [command]: JSON.stringify({ ...view, milestone: null, comments: [] }) });
    expect(bare.tracker.history(12)).toMatchObject({ milestone: null, comments: [] });
  });

  describe('laterIssues', () => {
    const time = '2026-12-07T08:31:43Z';
    const list = JSON.stringify([{ number: 20, title: 'Later', state: 'CLOSED', labels: [{ name: 'area' }] }]);
    const mapped = [{ number: 20, title: 'Later', state: 'CLOSED', labels: ['area'] }];

    it('lists the issues of the milestone created after the time', () => {
      const command = `gh issue list --state all --limit 500 --milestone M1 --search created:>${time} --json number,title,state,labels`;
      const { tracker, reads } = fake({ [command]: list });
      expect(tracker.laterIssues('M1', time)).toEqual(mapped);
      expect(reads).toEqual([
        [
          'gh',
          'issue',
          'list',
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
      const command = `gh issue list --state all --limit 500 --search created:>${time} no:milestone --json number,title,state,labels`;
      const { tracker, reads } = fake({ [command]: list });
      expect(tracker.laterIssues(null, time)).toEqual(mapped);
      expect(reads).toEqual([
        [
          'gh',
          'issue',
          'list',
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
    expect(writes).toEqual([['gh', 'issue', 'edit', '12', '--add-blocked-by', '5']]);
  });

  it('comments on the issue', () => {
    const { tracker, writes } = fake({});
    tracker.comment(12, 'text');
    expect(writes).toEqual([['gh', 'issue', 'comment', '12', '--body', 'text']]);
  });

  it('lists the label names', () => {
    const { tracker, reads } = fake({ 'gh label list --limit 1000 --json name': JSON.stringify([{ name: 'asks' }, { name: 'tools' }]) });
    expect(tracker.labels()).toEqual(['asks', 'tools']);
    expect(reads).toHaveLength(1);
  });

  it('creates a label', () => {
    const { tracker, writes } = fake({});
    tracker.createLabel('asks', 'd');
    expect(writes).toEqual([['gh', 'label', 'create', 'asks', '--description', 'd']]);
  });

  describe('boardGaps', () => {
    /** @param {{ number: number, closed: boolean }[]} nodes */
    const linked = (nodes) => ({
      'gh repo view --json nameWithOwner,owner,projectsV2': JSON.stringify({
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
      return { tracker: createGithubTracker(exec, named), reads, writes };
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

  it('sets the issue in progress on the named board', () => {
    const { tracker, buffers, writes } = fake({
      ...repository,
      'gh project list --owner acme --format json': JSON.stringify({ projects: [{ number: 1, id: 'PVT_1', title: 'Roadmap' }] }),
      'gh project item-list 1 --owner acme --format json --limit 1000': JSON.stringify({
        items: [{ id: 'I_12', content: { number: 12, repository: 'acme/widgets' } }],
      }),
      'gh project field-list 1 --owner acme --format json': JSON.stringify({
        fields: [{ id: 'F_stage', name: 'Stage', options: [{ id: 'o_doing', name: 'Doing' }] }],
      }),
    });
    tracker.setInProgress(12, 'Roadmap');
    expect(writes).toEqual([
      ['gh', 'project', 'item-edit', '--id', 'I_12', '--project-id', 'PVT_1', '--field-id', 'F_stage', '--single-select-option-id', 'o_doing'],
    ]);
    expect(buffers['gh project item-list 1 --owner acme --format json --limit 1000']).toBeGreaterThan(1024 * 1024);
    expect(buffers).toEqual({
      'gh repo view --json nameWithOwner,owner': undefined,
      'gh project list --owner acme --format json': undefined,
      'gh project item-list 1 --owner acme --format json --limit 1000': BOARD_READ_BUFFER,
      'gh project field-list 1 --owner acme --format json': undefined,
    });
  });

  it('unassigns the current login', () => {
    const { tracker, writes } = fake({});
    tracker.unassign(12);
    expect(writes).toEqual([['gh', 'issue', 'edit', '12', '--remove-assignee', '@me']]);
  });

  /** @param {{ id: string, name: string, options?: { id: string, name: string }[] }[]} fields */
  const boardAnswers = (fields) => ({
    ...repository,
    'gh project list --owner acme --format json': JSON.stringify({ projects: [{ number: 1, id: 'PVT_1', title: 'Roadmap' }] }),
    'gh project item-list 1 --owner acme --format json --limit 1000': JSON.stringify({
      items: [{ id: 'I_12', content: { number: 12, repository: 'acme/widgets' } }],
    }),
    'gh project field-list 1 --owner acme --format json': JSON.stringify({ fields }),
  });

  it('clears the status of the issue on the named board', () => {
    const { tracker, buffers, writes } = fake(boardAnswers([{ id: 'F_stage', name: 'Stage', options: [] }]));
    tracker.clearStatus(12, 'Roadmap');
    expect(writes).toEqual([['gh', 'project', 'item-edit', '--id', 'I_12', '--project-id', 'PVT_1', '--field-id', 'F_stage', '--clear']]);
    expect(buffers['gh project item-list 1 --owner acme --format json --limit 1000']).toBe(BOARD_READ_BUFFER);
  });

  it('throws when the status field is missing for a clear', () => {
    const { tracker, writes } = fake(boardAnswers([{ id: 'F_title', name: 'Title' }]));
    expect(() => tracker.clearStatus(12, 'Roadmap')).toThrow('project field Stage not found');
    expect(writes).toEqual([]);
  });

  it('reads a board item list larger than the default buffer of a command read', () => {
    const size = 2 * 1024 * 1024;
    const command = [process.execPath, '-e', `process.stdout.write('x'.repeat(${size}))`];
    const io = rootIo(tmpdir());
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      expect(BOARD_READ_BUFFER).toBeGreaterThan(size);
      expect(io.read(command, BOARD_READ_BUFFER)).toHaveLength(size);
      expect(() => io.read(command)).toThrow();
    } finally {
      error.mockRestore();
    }
  });
});
