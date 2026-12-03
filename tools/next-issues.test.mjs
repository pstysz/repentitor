import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { claim } from './flow/flow.mjs';
import {
  byPlan,
  closableOf,
  formatIssue,
  freeSlotsLine,
  heldSlots,
  queueOf,
  stageSteps,
  startable,
  waitingExitChecks,
  waitingIssues,
} from './next-issues.mjs';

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
const names = { waiting: 'waiting', inProgress: 'In Progress' };

describe('startable', () => {
  it('keeps a free issue', () => {
    expect(startable([issue()], noRefs, names)).toEqual([issue()]);
  });

  it('excludes an issue assigned to anyone', () => {
    expect(startable([issue({ assignees: [{ login: 'me' }] })], noRefs, names)).toEqual([]);
  });

  it('excludes an issue with an open blocker', () => {
    const blockedBy = {
      nodes: [
        { state: 'CLOSED', url: 'https://github.com/o/r/issues/1' },
        { state: 'OPEN', url: 'https://github.com/o/r/issues/2' },
      ],
    };
    expect(startable([issue({ blockedBy })], noRefs, names)).toEqual([]);
  });

  it('keeps an issue with only closed blockers', () => {
    const kept = issue({ blockedBy: { nodes: [{ state: 'CLOSED', url: 'https://github.com/o/r/issues/1' }] } });
    expect(startable([kept], noRefs, names)).toEqual([kept]);
  });

  it('excludes an issue In Progress on a board', () => {
    expect(startable([issue({ projectItems: [{ title: 'RepENtitor', status: { name: 'In Progress' } }] })], noRefs, names)).toEqual([]);
  });

  it.each([
    ['a worktree', { ...noRefs, worktrees: 'worktree /repo/.claude/worktrees/feat+12-x\nHEAD abc\nbranch refs/heads/feat/12-x' }],
    ['a local branch', { ...noRefs, local: 'main\nfeat/12-x' }],
    ['an origin branch', { ...noRefs, remote: 'origin/main\norigin/feat/12-x' }],
  ])('excludes an issue with %s', (_place, refs) => {
    expect(startable([issue()], refs, names)).toEqual([]);
  });

  it('keeps an issue whose number only prefixes a branch number', () => {
    const refs = { worktrees: 'branch refs/heads/feat/123-x', local: 'feat/123-x', remote: 'origin/feat/123-x' };
    expect(startable([issue()], refs, names)).toEqual([issue()]);
  });

  it('excludes a parent issue', () => {
    expect(startable([issue({ subIssuesSummary: { total: 2 } })], noRefs, names)).toEqual([]);
  });

  it('excludes an issue with the waiting label', () => {
    expect(startable([issue({ labels: [{ name: 'waiting' }] })], noRefs, names)).toEqual([]);
  });
});

describe('waitingIssues', () => {
  it('returns only issues with the waiting label, whatever else blocks them', () => {
    const waiting = issue({ number: 13, labels: [{ name: 'waiting' }], assignees: [{ login: 'me' }] });
    expect(waitingIssues([issue(), waiting], names.waiting)).toEqual([waiting]);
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

const roadmap = [
  '## Stage 4: App MVP',
  '',
  '- Dependencies: the "Data" stage.',
  '',
  '## Stage 7: Claude integration',
  '',
  '- Dependencies: the "Lesson pipeline" and "App MVP" stages.',
  '- Three buttons also wait for "App complete".',
  '',
  '## Stage 14: Lesson pipeline',
  '',
  'No dependencies.',
  '',
  '## Stage 15: Error reports',
  '',
  '- Dependencies: the "App MVP" stage.',
  '',
].join('\n');

const stage7 = { title: 'Stage 7: Claude integration', state: 'open' };

/**
 * @param {number} stage
 * @param {string | null} order
 * @param {string[]} headings
 * @returns {string}
 */
function specText(stage, order, headings) {
  return [
    '# Stage spec: X',
    '',
    `Status: Approved. It holds the stage in [roadmap.md](../roadmap.md#stage-${stage}-x).`,
    '',
    ...(order === null ? [] : ['## Order of work', '', order, '']),
    ...headings.flatMap((heading) => [heading, '', 'Text.', '']),
  ].join('\n');
}

/**
 * @param {number} number
 * @param {string} context
 * @param {{ state?: string, milestone?: string | null }} [options]
 */
function task(number, context, { state = 'OPEN', milestone = stage7.title } = {}) {
  return {
    number,
    state,
    milestone: milestone === null ? null : { title: milestone },
    body: `## Context\n${context}\n\n## Scope\n- Work.\n`,
  };
}

const coverHint = 'The Hint section of `docs/specs/x.md` holds the callable.';
const coverCostGuard = 'The Cost guard section of `docs/specs/x.md` holds the guard.';
const twoSections = specText(7, '1. Cost guard, after #288.\n2. Hint.', ['## Cost guard', '### Hint']);

describe('stageSteps', () => {
  it('gives spec to a stage with no spec', () => {
    expect(stageSteps({ roadmap, specs: [], milestones: [stage7], issues: [] })).toEqual([{ milestone: stage7.title, step: 'spec' }]);
  });

  it('gives spec to a spec without Order of work', () => {
    const specs = [{ file: 'docs/specs/x.md', text: specText(7, null, ['## Hint']) }];
    expect(stageSteps({ roadmap, specs, milestones: [stage7], issues: [] })).toEqual([{ milestone: stage7.title, step: 'spec' }]);
  });

  it('gives spec to a spec whose Order of work names no heading, never close', () => {
    const specs = [{ file: 'docs/specs/x.md', text: specText(7, '1. Nothing yet.', ['## Hint']) }];
    const issues = [task(300, coverHint, { state: 'CLOSED' })];
    expect(stageSteps({ roadmap, specs, milestones: [stage7], issues })).toEqual([{ milestone: stage7.title, step: 'spec' }]);
  });

  it('gives spec, never close, to a milestone with one closed issue and no spec', () => {
    const issues = [task(300, coverHint, { state: 'CLOSED' })];
    expect(stageSteps({ roadmap, specs: [], milestones: [stage7], issues })).toEqual([{ milestone: stage7.title, step: 'spec' }]);
  });

  it('gives issues to an uncovered section when every named issue of another milestone is closed', () => {
    const specs = [{ file: 'docs/specs/x.md', text: twoSections }];
    const issues = [task(288, 'Other.', { state: 'CLOSED', milestone: 'Stage 4: App MVP' }), task(300, coverCostGuard)];
    expect(stageSteps({ roadmap, specs, milestones: [stage7], issues })).toEqual([{ milestone: stage7.title, step: 'issues' }]);
  });

  it.each([
    ['in another milestone', 'Stage 4: App MVP'],
    ['with no milestone', null],
  ])('gives no line while a named issue is open %s', (_place, milestone) => {
    const specs = [{ file: 'docs/specs/x.md', text: twoSections }];
    const issues = [task(288, 'Other.', { milestone }), task(300, coverCostGuard)];
    expect(stageSteps({ roadmap, specs, milestones: [stage7], issues })).toEqual([]);
  });

  it('gives no line when every section is covered and an issue is open', () => {
    const specs = [{ file: 'docs/specs/x.md', text: twoSections }];
    const issues = [task(300, coverCostGuard, { state: 'CLOSED' }), task(301, coverHint)];
    expect(stageSteps({ roadmap, specs, milestones: [stage7], issues })).toEqual([]);
  });

  it('gives close when every section is covered and every issue is closed', () => {
    const specs = [{ file: 'docs/specs/x.md', text: twoSections }];
    const issues = [task(300, coverCostGuard, { state: 'CLOSED' }), task(301, coverHint, { state: 'CLOSED' })];
    expect(stageSteps({ roadmap, specs, milestones: [stage7], issues })).toEqual([{ milestone: stage7.title, step: 'close' }]);
  });

  it('gives no line to a closed milestone', () => {
    expect(stageSteps({ roadmap, specs: [], milestones: [{ ...stage7, state: 'closed' }], issues: [] })).toEqual([]);
  });

  it('reads the indented continuation of a numbered item', () => {
    const text = specText(7, '1. Cost guard. Its PR also holds\n   Burst limit.\n2. Hint.', ['## Cost guard', '## Burst limit', '### Hint']);
    const issues = [task(300, coverCostGuard, { state: 'CLOSED' }), task(301, coverHint, { state: 'CLOSED' })];
    expect(stageSteps({ roadmap, specs: [{ file: 'docs/specs/x.md', text }], milestones: [stage7], issues })).toEqual([
      { milestone: stage7.title, step: 'issues' },
    ]);
  });

  it('reads an Order of work that ends the spec', () => {
    const text = specText(7, null, ['## Hint']).concat('\n## Order of work\n\n1. Hint.\n');
    const issues = [task(300, coverHint, { state: 'CLOSED' })];
    expect(stageSteps({ roadmap, specs: [{ file: 'docs/specs/x.md', text }], milestones: [stage7], issues })).toEqual([
      { milestone: stage7.title, step: 'close' },
    ]);
  });

  it('does not count a section named only under Out of scope', () => {
    const specs = [{ file: 'docs/specs/x.md', text: specText(7, '1. Hint.', ['### Hint']) }];
    const body = '## Context\nIt reads `docs/specs/x.md`.\n\n## Out of scope\n- The Hint section of `docs/specs/x.md`.\n';
    const issues = [{ number: 300, state: 'CLOSED', milestone: { title: stage7.title }, body }];
    expect(stageSteps({ roadmap, specs, milestones: [stage7], issues })).toEqual([{ milestone: stage7.title, step: 'issues' }]);
  });

  it('takes no shorter heading out of a longer name or another word', () => {
    const text = specText(7, '1. Doc link proof.\n2. Exit checks.', ['## Doc link', '## Doc link proof', '## Exit checks', '### Check']);
    const issues = [
      task(300, 'The Doc link proof section of `docs/specs/x.md` holds the steps.', { state: 'CLOSED' }),
      task(301, 'The Exit checks section of `docs/specs/x.md` holds the checks.', { state: 'CLOSED' }),
    ];
    expect(stageSteps({ roadmap, specs: [{ file: 'docs/specs/x.md', text }], milestones: [stage7], issues })).toEqual([
      { milestone: stage7.title, step: 'close' },
    ]);
  });

  it('covers sections by each issue phrasing', () => {
    const text = specText(7, '1. Cost guard. Its PR also holds Burst limit.\n2. Delta loading and Offline cache.\n3. Hint.', [
      '## Cost guard',
      '## Burst limit',
      '## Delta loading',
      '## Offline cache',
      '### Hint',
    ]);
    const issues = [
      task(300, `${coverCostGuard} Order of work places the Burst limit section in the same PR.`, { state: 'CLOSED' }),
      task(301, 'It builds the Delta loading and Offline cache sections of `docs/specs/x.md`.', { state: 'CLOSED' }),
      task(302, 'The Hint section and the `hint` row of Task classes in `docs/specs/x.md`.', { state: 'CLOSED' }),
    ];
    expect(stageSteps({ roadmap, specs: [{ file: 'docs/specs/x.md', text }], milestones: [stage7], issues })).toEqual([
      { milestone: stage7.title, step: 'close' },
    ]);
  });

  it('does not cover a section by a phrase of another spec', () => {
    const specs = [{ file: 'docs/specs/x.md', text: specText(7, '1. Golden tests.', ['## Golden tests']) }];
    const context = 'It extends `docs/specs/x.md`. It reuses the Golden tests section of `docs/specs/other.md`.';
    const issues = [task(300, context, { state: 'CLOSED' })];
    expect(stageSteps({ roadmap, specs, milestones: [stage7], issues })).toEqual([{ milestone: stage7.title, step: 'issues' }]);
  });

  it('covers nothing by a phrase that does not end with a heading', () => {
    const specs = [{ file: 'docs/specs/x.md', text: specText(7, '1. Doc link.', ['## Doc link']) }];
    const issues = [task(300, 'In `docs/specs/x.md` the Doc link with its fallback, have sections.', { state: 'CLOSED' })];
    expect(stageSteps({ roadmap, specs, milestones: [stage7], issues })).toEqual([{ milestone: stage7.title, step: 'issues' }]);
  });

  it('takes the stage of a spec only from its Status line', () => {
    const stage4 = { title: 'Stage 4: App MVP', state: 'open' };
    const stage5 = { title: 'Stage 5: Delivery', state: 'open' };
    const stage6 = { title: 'Stage 6: App complete', state: 'open' };
    const appMvp = specText(4, '1. Hint.', ['## Hint']).concat('\nSee [Delivery](../roadmap.md#stage-5-delivery).\n');
    const flow = [
      '# Spec: Task flow',
      '',
      'Status: Approved. It holds the flow of #373.',
      '',
      'See [App complete](../roadmap.md#stage-6-app-complete).',
      '',
      '## Order of work',
      '',
      '1. Runner.',
      '',
      '## Runner',
      '',
      'Text.',
    ].join('\n');
    const specs = [
      { file: 'docs/specs/app-mvp.md', text: appMvp },
      { file: 'docs/specs/task-flow.md', text: flow },
    ];
    const issues = [
      task(300, 'The Hint section of `docs/specs/app-mvp.md`.', { state: 'CLOSED', milestone: stage4.title }),
      task(301, 'The Runner section of `docs/specs/task-flow.md`.', { state: 'CLOSED', milestone: stage6.title }),
    ];
    expect(stageSteps({ roadmap, specs, milestones: [stage6, stage5, stage4], issues })).toEqual([
      { milestone: stage4.title, step: 'close' },
      { milestone: stage5.title, step: 'spec' },
      { milestone: stage6.title, step: 'spec' },
    ]);
  });

  it('sorts by stage number', () => {
    const milestones = [
      { title: 'Stage 10: Cutover', state: 'open' },
      { title: 'Stage 9: Platform', state: 'open' },
    ];
    expect(stageSteps({ roadmap, specs: [], milestones, issues: [] }).map((line) => line.milestone)).toEqual([
      'Stage 9: Platform',
      'Stage 10: Cutover',
    ]);
  });
});

describe('waitingExitChecks', () => {
  const specs = [{ file: 'docs/specs/x.md', text: specText(7, '1. Hint.\n2. Exit checks.', ['### Hint', '## Exit checks']) }];
  const issues = [task(416, coverHint), task(427, 'The Exit checks section of `docs/specs/x.md` holds the checks.')];
  const lessonPipeline = { title: 'Stage 14: Lesson pipeline', state: 'closed' };

  it('returns the Exit checks issue while a dependency milestone is open', () => {
    const milestones = [stage7, lessonPipeline, { title: 'Stage 4: App MVP', state: 'open' }];
    expect(waitingExitChecks({ roadmap, specs, milestones, issues })).toEqual([427]);
  });

  it('returns none when every dependency milestone is closed', () => {
    const milestones = [stage7, lessonPipeline, { title: 'Stage 4: App MVP', state: 'closed' }, { title: 'Stage 6: App complete', state: 'open' }];
    expect(waitingExitChecks({ roadmap, specs, milestones, issues })).toEqual([]);
  });

  it('reads no Dependencies line from the next stage', () => {
    const pipelineSpecs = [{ file: 'docs/specs/y.md', text: specText(14, '1. Exit checks.', ['## Exit checks']) }];
    const milestones = [
      { title: 'Stage 14: Lesson pipeline', state: 'open' },
      { title: 'Stage 4: App MVP', state: 'open' },
    ];
    const pipelineIssues = [task(296, 'The Exit checks section of `docs/specs/y.md`.', { milestone: 'Stage 14: Lesson pipeline' })];
    expect(waitingExitChecks({ roadmap, specs: pipelineSpecs, milestones, issues: pipelineIssues })).toEqual([]);
  });
});

describe('queueOf', () => {
  const label = (/** @type {string} */ name) => ({ name });

  it('keeps a stage issue without the harness label', () => {
    expect(queueOf([issue()], [], 'priority')).toEqual([issue()]);
  });

  it('drops a harness issue without the priority label', () => {
    expect(queueOf([issue({ labels: [label('harness')] })], [], 'priority')).toEqual([]);
  });

  it('drops a backlog issue without the priority label', () => {
    expect(queueOf([], [issue({ milestone: null })], 'priority')).toEqual([]);
  });

  it('keeps a harness issue and a backlog issue that carry the priority label', () => {
    const harness = issue({ number: 1, labels: [label('harness'), label('priority')] });
    const backlog = issue({ number: 2, milestone: null, labels: [label('priority')] });
    expect(queueOf([harness], [backlog], 'priority')).toEqual([harness, backlog]);
  });

  it('keeps stage order then backlog order', () => {
    const stage = [issue({ number: 5 }), issue({ number: 6 })];
    const backlog = [issue({ number: 2, milestone: null, labels: [label('priority')] })];
    expect(queueOf(stage, backlog, 'priority').map((entry) => entry.number)).toEqual([5, 6, 2]);
  });
});

describe('closableOf', () => {
  it('keeps only the close steps with the stage number as argument', () => {
    expect(
      closableOf([
        { milestone: 'Stage 10: Cutover', step: 'close' },
        { milestone: 'Stage 11: X', step: 'issues' },
      ]),
    ).toEqual([{ argument: '10', title: 'Stage 10: Cutover' }]);
  });
});

describe('freeSlotsLine', () => {
  it('counts the free slots', () => {
    expect(freeSlotsLine(2, 5)).toBe('free slots: 3 of 5');
  });

  it('prints zero when every slot is held', () => {
    expect(freeSlotsLine(5, 5)).toBe('free slots: 0 of 5');
  });

  it('prints zero when more slots are held than the cap', () => {
    expect(freeSlotsLine(6, 5)).toBe('free slots: 0 of 5');
  });

  it('leaves out a stale slot', () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'next-issues-')), 'slots');
    claim(dir, 1, 'chore/1-x', () => false, 5);
    claim(dir, 2, 'chore/2-x', () => false, 5);
    expect(
      freeSlotsLine(
        heldSlots(dir, (slot) => slot.issue === 2),
        5,
      ),
    ).toBe('free slots: 4 of 5');
  });
});

describe('fetchOrigin', () => {
  beforeAll(() => {
    for (const key of Object.keys(process.env)) {
      if (key.startsWith('GIT_')) delete process.env[key];
    }
    process.env.GIT_CONFIG_GLOBAL = '/dev/null';
    process.env.GIT_CONFIG_NOSYSTEM = '1';
  });

  /**
   * @param {string} cwd
   * @param {string[]} args
   */
  function git(cwd, args) {
    execFileSync('git', args, { cwd, stdio: 'pipe' });
  }

  /**
   * @param {string} origin
   * @returns {string}
   */
  function cloneOf(origin) {
    const work = mkdtempSync(join(tmpdir(), 'next-issues-work-'));
    git(work, ['init', '-q']);
    git(work, ['remote', 'add', 'origin', origin]);
    return work;
  }

  /**
   * @param {string} cwd
   */
  function runFetch(cwd) {
    const script = `import { fetchOrigin } from ${JSON.stringify(new URL('./next-issues.mjs', import.meta.url).href)}; fetchOrigin(process.cwd());`;
    return spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd, encoding: 'utf8' });
  }

  it('prints nothing when the fetch gets new branches', () => {
    const origin = mkdtempSync(join(tmpdir(), 'next-issues-origin-'));
    git(origin, ['init', '-q']);
    git(origin, ['-c', 'user.name=a', '-c', 'user.email=a@example.com', 'commit', '-q', '--allow-empty', '-m', 'x']);
    const result = runFetch(cloneOf(origin));
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe('');
  });

  it('prints the git error on stderr when the fetch fails', () => {
    const missing = join(mkdtempSync(join(tmpdir(), 'next-issues-missing-')), 'gone');
    const result = runFetch(cloneOf(missing));
    expect(result.status).not.toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain(missing);
  });
});
