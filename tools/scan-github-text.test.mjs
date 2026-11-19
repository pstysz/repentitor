import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { privateConfigPath, run, scanItems, toItems } from './scan-github-text.mjs';

beforeAll(() => {
  for (const key of Object.keys(process.env)) {
    if (key.startsWith('GIT_')) delete process.env[key];
  }
});

const tool = fileURLToPath(new URL('./scan-github-text.mjs', import.meta.url));

const skipGitleaks = spawnSync('gitleaks', ['version']).status !== 0 && !process.env.CI;
const itGitleaks = it.skipIf(skipGitleaks);

/**
 * @param {object} [overrides]
 * @returns {Parameters<typeof toItems>[0]}
 */
function data(overrides = {}) {
  return {
    issues: [],
    pulls: [],
    issueComments: [],
    reviewComments: [],
    reviews: [],
    commitComments: [],
    milestones: [],
    labels: [],
    repo: { description: null, homepage: null, topics: [] },
    renames: [],
    editPages: [],
    commentEdits: [],
    commits: [],
    runLogs: [],
    ...overrides,
  };
}

/**
 * @param {object[]} nodes
 * @param {'issues' | 'pullRequests'} [kind]
 * @returns {object}
 */
function page(nodes, kind = 'issues') {
  return { data: { repository: { [kind]: { nodes } } } };
}

/**
 * @param {object} [overrides]
 * @returns {object}
 */
function node(overrides = {}) {
  return {
    number: 1,
    url: 'https://github.com/o/r/issues/1',
    userContentEdits: { totalCount: 0, nodes: [] },
    comments: { totalCount: 0, nodes: [] },
    ...overrides,
  };
}

describe('toItems', () => {
  it('maps every source kind to its source and text', () => {
    const items = toItems(
      data({
        issues: [
          { number: 1, html_url: 'https://github.com/o/r/issues/1', title: 'Issue title', body: 'Issue body' },
          { number: 2, html_url: 'https://github.com/o/r/pull/2', title: 'Pull title', body: 'Pull body', pull_request: {} },
        ],
        pulls: [{ number: 2, head: { ref: 'feat/head-ref' } }],
        issueComments: [{ html_url: 'https://github.com/o/r/issues/1#issuecomment-1', body: 'Issue comment' }],
        reviewComments: [{ html_url: 'https://github.com/o/r/pull/2#discussion_r1', body: 'Review comment' }],
        reviews: [{ html_url: 'https://github.com/o/r/pull/2#pullrequestreview-1', body: 'Review body' }],
        commitComments: [{ html_url: 'https://github.com/o/r/commit/abc#commitcomment-1', body: 'Commit comment' }],
        milestones: [{ html_url: 'https://github.com/o/r/milestone/1', title: 'Stage 1', description: 'Milestone text' }],
        labels: [{ name: 'bug', description: 'Label text' }],
        repo: { description: 'Repo description', homepage: 'https://example.com', topics: ['pwa', 'srs'] },
        renames: [{ issue: { html_url: 'https://github.com/o/r/issues/1' }, rename: { from: 'Old title', to: 'New title' } }],
        editPages: [
          page([
            node({
              userContentEdits: { totalCount: 1, nodes: [{ editedAt: '2026-11-18T10:00:00Z', diff: 'Issue edit' }] },
              comments: {
                totalCount: 1,
                nodes: [
                  {
                    url: 'https://github.com/o/r/issues/1#issuecomment-1',
                    userContentEdits: { totalCount: 1, nodes: [{ editedAt: '2026-11-18T11:00:00Z', diff: 'Comment edit' }] },
                  },
                ],
              },
            }),
          ]),
        ],
        commits: [{ sha: 'abc123', message: 'feat: add thing' }],
        runLogs: [{ id: 42, attempt: 2, workflowName: 'CI', log: 'step output' }],
      }),
    );

    expect(items.map((item) => item.source).sort()).toEqual(
      [
        'https://github.com/o/r/issues/1',
        'https://github.com/o/r/pull/2',
        'https://github.com/o/r/issues/1#issuecomment-1',
        'https://github.com/o/r/pull/2#discussion_r1',
        'https://github.com/o/r/pull/2#pullrequestreview-1',
        'https://github.com/o/r/commit/abc#commitcomment-1',
        'https://github.com/o/r/milestone/1',
        'label bug',
        'repository',
        'https://github.com/o/r/issues/1 rename',
        'https://github.com/o/r/issues/1 edit 2026-11-18T10:00:00Z',
        'https://github.com/o/r/issues/1#issuecomment-1 edit 2026-11-18T11:00:00Z',
        'commit abc123',
        'run 42 attempt 2',
      ].sort(),
    );
    const text = (/** @type {string} */ source) => items.find((item) => item.source === source)?.text;
    expect(text('https://github.com/o/r/pull/2')).toContain('Pull title');
    expect(text('https://github.com/o/r/pull/2')).toContain('Pull body');
    expect(text('https://github.com/o/r/pull/2')).toContain('feat/head-ref');
    expect(text('https://github.com/o/r/issues/1')).not.toContain('feat/head-ref');
    expect(text('repository')).toContain('https://example.com');
    expect(text('repository')).toContain('srs');
    expect(text('https://github.com/o/r/issues/1 rename')).toContain('Old title');
    expect(text('https://github.com/o/r/issues/1 rename')).toContain('New title');
    expect(text('commit abc123')).toBe('feat: add thing');
    expect(text('run 42 attempt 2')).toBe('step output');
  });

  it('reads edit pages of issues and pull requests', () => {
    const pullNode = node({
      url: 'https://github.com/o/r/pull/2',
      userContentEdits: { totalCount: 1, nodes: [{ editedAt: '2026-11-18T12:00:00Z', diff: 'Pull edit' }] },
    });
    const items = toItems(data({ editPages: [page([node()]), page([pullNode], 'pullRequests')] }));

    expect(items.filter((item) => item.source !== 'repository')).toEqual([
      { source: 'https://github.com/o/r/pull/2 edit 2026-11-18T12:00:00Z', text: 'Pull edit' },
    ]);
  });

  it('throws when an issue has more comments than were fetched', () => {
    const comments = {
      totalCount: 101,
      nodes: Array.from({ length: 100 }, (_, i) => ({ url: `c${i}`, userContentEdits: { totalCount: 0, nodes: [] } })),
    };

    expect(() => toItems(data({ editPages: [page([node({ comments })])] }))).toThrow('https://github.com/o/r/issues/1');
  });

  it('throws when a body has more edits than were fetched', () => {
    const edits = { totalCount: 101, nodes: Array.from({ length: 100 }, (_, i) => ({ editedAt: `t${i}`, diff: 'x' })) };

    expect(() => toItems(data({ editPages: [page([node({ userContentEdits: edits })])] }))).toThrow('https://github.com/o/r/issues/1');
  });

  it('reads the edits of reviews, review comments and commit comments', () => {
    const commentEdits = [
      {
        url: 'https://github.com/o/r/pull/2#pullrequestreview-1',
        userContentEdits: { totalCount: 1, nodes: [{ editedAt: '2026-11-18T13:00:00Z', diff: 'Review edit' }] },
      },
      {
        url: 'https://github.com/o/r/commit/abc#commitcomment-1',
        userContentEdits: {
          totalCount: 2,
          nodes: [
            { editedAt: '2026-11-18T14:00:00Z', diff: 'First' },
            { editedAt: '2026-11-18T15:00:00Z', diff: null },
          ],
        },
      },
    ];
    const items = toItems(data({ commentEdits }));

    expect(items.filter((item) => item.source !== 'repository')).toEqual([
      { source: 'https://github.com/o/r/pull/2#pullrequestreview-1 edit 2026-11-18T13:00:00Z', text: 'Review edit' },
      { source: 'https://github.com/o/r/commit/abc#commitcomment-1 edit 2026-11-18T14:00:00Z', text: 'First' },
      { source: 'https://github.com/o/r/commit/abc#commitcomment-1 edit 2026-11-18T15:00:00Z', text: '' },
    ]);
  });

  it('throws when a review comment has more edits than were fetched', () => {
    const edits = { totalCount: 101, nodes: Array.from({ length: 100 }, (_, i) => ({ editedAt: `t${i}`, diff: 'x' })) };
    const commentEdits = [{ url: 'https://github.com/o/r/pull/2#discussion_r1', userContentEdits: edits }];

    expect(() => toItems(data({ commentEdits }))).toThrow('https://github.com/o/r/pull/2#discussion_r1');
  });

  it('throws when a comment has more edits than were fetched', () => {
    const edits = { totalCount: 101, nodes: Array.from({ length: 100 }, (_, i) => ({ editedAt: `t${i}`, diff: 'x' })) };
    const comments = { totalCount: 1, nodes: [{ url: 'https://github.com/o/r/issues/1#issuecomment-9', userContentEdits: edits }] };

    expect(() => toItems(data({ editPages: [page([node({ comments })])] }))).toThrow('https://github.com/o/r/issues/1#issuecomment-9');
  });

  it('turns null bodies into empty text', () => {
    const items = toItems(
      data({
        issues: [{ number: 1, html_url: 'https://github.com/o/r/issues/1', title: 'Title', body: null }],
        milestones: [{ html_url: 'https://github.com/o/r/milestone/1', title: 'Stage 1', description: null }],
        editPages: [page([node({ userContentEdits: { totalCount: 1, nodes: [{ editedAt: '2026-11-18T10:00:00Z', diff: null }] } })])],
      }),
    );

    const byUrl = Object.fromEntries(items.map((item) => [item.source, item.text]));
    expect(byUrl['https://github.com/o/r/issues/1']).toBe('Title\n');
    expect(byUrl['https://github.com/o/r/milestone/1']).toBe('Stage 1\n');
    expect(byUrl['https://github.com/o/r/issues/1 edit 2026-11-18T10:00:00Z']).toBe('');
  });

  it('drops the logs of the Dependabot Updates workflow', () => {
    const items = toItems(
      data({
        runLogs: [
          { id: 1, attempt: 1, workflowName: 'CI', log: 'ci output' },
          { id: 2, attempt: 3, workflowName: 'Dependabot Updates', log: 'dependabot output' },
        ],
      }),
    );

    expect(items.map((item) => item.source).filter((source) => source.startsWith('run '))).toEqual(['run 1 attempt 1']);
  });

  it('keeps only the text of each log line', () => {
    const log = [
      'build\tRun npm ci\t2026-11-18T10:05:07.1234567Z npm warn x',
      'build\tRun npm ci\t2026-11-18T10:05:08.7654321Z',
      'build\tRun npm ci\tno timestamp',
      'no tabs',
    ].join('\n');
    const items = toItems(data({ runLogs: [{ id: 1, attempt: 1, workflowName: 'CI', log }] }));

    expect(items.find((item) => item.source === 'run 1 attempt 1')?.text).toBe('npm warn x\n\nno timestamp\nno tabs');
  });
});

describe('scanItems', () => {
  /** @type {string[]} */
  const dirs = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  /** @returns {{ config: string, dir: string }} */
  function canaryConfig() {
    const dir = mkdtempSync(join(tmpdir(), 'scan-config-'));
    dirs.push(dir);
    const config = join(dir, 'gitleaks.toml');
    writeFileSync(config, "[[rules]]\nid = 'canary'\nregex = '''canary-[0-9]{4}'''\n");
    return { config, dir };
  }

  itGitleaks('reports each finding with the source of its item', () => {
    const { config, dir } = canaryConfig();
    const items = [
      { source: 'a', text: 'x canary-1234' },
      { source: 'b', text: 'clean' },
      { source: 'c', text: 'first\nsecond canary-5678' },
    ];

    expect(scanItems(items, config, dir).sort()).toEqual(['canary a line 1', 'canary c line 2']);
  });

  itGitleaks('maps the same secret in two items to each source', () => {
    const { config, dir } = canaryConfig();
    const items = [
      { source: 'a', text: 'canary-1234' },
      { source: 'b', text: 'canary-1234' },
    ];

    expect(scanItems(items, config, dir).sort()).toEqual(['canary a line 1', 'canary b line 1']);
  });

  itGitleaks('reports nothing for clean items', () => {
    const { config, dir } = canaryConfig();

    expect(scanItems([{ source: 'a', text: 'clean' }], config, dir)).toEqual([]);
  });

  itGitleaks('removes its temp folder', () => {
    const { config, dir } = canaryConfig();
    const scanEntries = () =>
      readdirSync(tmpdir())
        .filter((entry) => entry.startsWith('scan-github-text-'))
        .sort();
    const before = scanEntries();

    scanItems([{ source: 'a', text: 'x canary-1234' }], config, dir);

    expect(scanEntries()).toEqual(before);
  });

  itGitleaks('the repository config allows the glob deprecation notice', () => {
    const root = fileURLToPath(new URL('..', import.meta.url));
    const config = join(root, '.gitleaks.toml');
    const glob = [{ source: 'glob', text: 'npm warn deprecated glob@10.5.0: contact i@izs.me' }];
    const personal = [{ source: 'personal', text: `contact jane.doe@${['gmail', 'com'].join('.')}` }];

    expect(scanItems(glob, config, root)).toEqual([]);
    expect(scanItems(personal, config, root)).toEqual(['personal-email personal line 1']);
  });

  itGitleaks('the repository config ignores the runner commit line of the secrets job', () => {
    const root = fileURLToPath(new URL('..', import.meta.url));
    const config = join(root, '.gitleaks.toml');
    const log = 'secrets\tSet up job\t2026-11-18T10:05:07.1234567Z Commit: 9f3c2a7d5e1b48a06c7d9e2f4b8a1c3d5e7f9a0b';
    const items = toItems(data({ runLogs: [{ id: 1, attempt: 1, workflowName: 'CI', log }] }));

    expect(scanItems(items, config, root)).toEqual([]);
  });
});

describe('run', () => {
  it('a failed command ends the run with its name', () => {
    expect(() => run('node', ['-e', 'process.exit(3)'])).toThrow(Error);
    expect(() => run('node', ['-e', 'process.exit(3)'])).toThrow(/node/);
  });
});

describe('private config and CLI', () => {
  /** @type {string[]} */
  const repos = [];

  afterEach(() => {
    for (const dir of repos.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  /** @returns {string} */
  function tempRepo() {
    const dir = mkdtempSync(join(tmpdir(), 'scan-repo-'));
    repos.push(dir);
    expect(spawnSync('git', ['init', '--quiet'], { cwd: dir }).status).toBe(0);
    return dir;
  }

  it('privateConfigPath resolves private/gitleaks.toml next to the git common dir', () => {
    const root = tempRepo();

    expect(privateConfigPath(root)).toBe(join(realpathSync(root), 'private', 'gitleaks.toml'));
  });

  it('the CLI rejects an argument', () => {
    const result = spawnSync('node', [tool, 'x'], { encoding: 'utf8' });

    expect(result.status).toBe(2);
    expect(result.stderr).toContain('usage');
  });

  it('the CLI stops when the private config is missing', () => {
    const root = tempRepo();
    const result = spawnSync('node', [tool], { cwd: root, encoding: 'utf8' });

    expect(result.status).toBe(2);
    expect(result.stderr).toContain(`private config not found: ${join(realpathSync(root), 'private', 'gitleaks.toml')}`);
  });
});
