import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseConfig } from './flow/config.mjs';
import { claim } from './flow/flow.mjs';
import { planTick } from './flow/tick.mjs';
import {
  byPlan,
  closableOf,
  formatIssue,
  freeSlotsLine,
  heldSlots,
  orderEntries,
  orderOptions,
  parkedIssues,
  planningOf,
  queueOf,
  skippedOf,
  stageSteps,
  startable,
  startProblem,
  waitingExitChecks,
  withRoles,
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
    authorAssociation: 'OWNER',
    ...overrides,
  };
}

const noRefs = { worktrees: '', local: '', remote: '' };
const names = { parked: 'on-hold', question: 'asks', inProgress: 'In Progress' };
const orderLabels = { priority: 'urgent', first: 'infra' };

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
        { state: 'CLOSED', number: 1, url: 'https://github.com/o/r/issues/1' },
        { state: 'OPEN', number: 2, url: 'https://github.com/o/r/issues/2' },
      ],
    };
    expect(startable([issue({ blockedBy })], noRefs, names)).toEqual([]);
  });

  it('keeps an issue with only closed blockers', () => {
    const kept = issue({ blockedBy: { nodes: [{ state: 'CLOSED', number: 1, url: 'https://github.com/o/r/issues/1' }] } });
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

  it('excludes an issue with the parked label', () => {
    expect(startable([issue({ labels: [{ name: 'on-hold' }] })], noRefs, names)).toEqual([]);
  });

  it('excludes an issue with the question label', () => {
    expect(startable([issue({ labels: [{ name: 'asks' }] })], noRefs, names)).toEqual([]);
  });
});

describe('startProblem', () => {
  const open = (/** @type {number} */ number) => ({ state: 'OPEN', number, url: `https://github.com/o/r/issues/${number}` });

  it('gives null to a free issue', () => {
    expect(startProblem(issue(), noRefs, names)).toBeNull();
  });

  it('names the parked label', () => {
    expect(startProblem(issue({ labels: [{ name: 'on-hold' }] }), noRefs, names)).toBe('label on-hold');
  });

  it('names the question label', () => {
    expect(startProblem(issue({ labels: [{ name: 'asks' }] }), noRefs, names)).toBe('label asks');
  });

  it('names every open blocker and no closed one', () => {
    const blockedBy = { nodes: [open(2), { state: 'CLOSED', number: 4, url: 'https://github.com/o/r/issues/4' }, open(3)] };
    expect(startProblem(issue({ blockedBy }), noRefs, names)).toBe('blocked by #2 #3');
  });

  it('names a carried branch as claimed', () => {
    expect(startProblem(issue(), { ...noRefs, local: 'feat/12-x' }, names)).toBe('claimed');
  });

  it('names the board status In Progress as claimed', () => {
    expect(startProblem(issue({ projectItems: [{ title: 'RepENtitor', status: { name: 'In Progress' } }] }), noRefs, names)).toBe('claimed');
  });

  it('names an assignee', () => {
    expect(startProblem(issue({ assignees: [{ login: 'me' }] }), noRefs, names)).toBe('assigned');
  });

  it('names the role of a stranger issue before a label, a blocker and an assignee', () => {
    const stranger = issue({
      authorAssociation: 'NONE',
      labels: [{ name: 'on-hold' }],
      blockedBy: { nodes: [open(2)] },
      assignees: [{ login: 'me' }],
    });
    expect(startProblem(stranger, noRefs, names)).toBe('author NONE');
  });

  it('names an issue without a role as unknown', () => {
    expect(startProblem(issue({ authorAssociation: undefined }), noRefs, names)).toBe('author unknown');
  });

  it('gives the label cause before the blocker cause', () => {
    const parked = issue({ labels: [{ name: 'on-hold' }], blockedBy: { nodes: [open(2)] } });
    expect(startProblem(parked, noRefs, names)).toBe('label on-hold');
  });

  it('gives the blocker cause before claimed and assigned', () => {
    const blocked = issue({ blockedBy: { nodes: [open(2)] }, assignees: [{ login: 'me' }] });
    expect(startProblem(blocked, { ...noRefs, local: 'feat/12-x' }, names)).toBe('blocked by #2');
  });

  it('gives claimed before assigned', () => {
    expect(startProblem(issue({ assignees: [{ login: 'me' }] }), { ...noRefs, local: 'feat/12-x' }, names)).toBe('claimed');
  });
});

describe('withRoles', () => {
  it('sets the role of each issue from the role record', () => {
    const issues = [issue({ number: 1 }), issue({ number: 2 }), issue({ number: 3 })];
    const roles = { 1: 'OWNER', 2: 'NONE', 3: 'CONTRIBUTOR', 9: 'COLLABORATOR' };
    expect(withRoles(issues, roles).map((item) => item.authorAssociation)).toEqual(['OWNER', 'NONE', 'CONTRIBUTOR']);
  });

  it('keeps the owner and trusted bot issues startable and names the role of the other', () => {
    const issues = withRoles([issue({ number: 1 }), issue({ number: 2 }), issue({ number: 3 })], {
      1: 'OWNER',
      2: 'trusted-bot',
      3: 'CONTRIBUTOR',
    });
    expect(startable(issues, noRefs, names).map((item) => item.number)).toEqual([1, 2]);
    expect(skippedOf(issues, noRefs, names, [], orderLabels)).toEqual([{ number: 3, title: 'Title', cause: 'author CONTRIBUTOR' }]);
  });

  it('gives an issue missing from the record an unknown author', () => {
    const issues = withRoles([issue({ number: 4 })], { 1: 'OWNER' });
    expect(skippedOf(issues, noRefs, names, [], orderLabels)).toEqual([{ number: 4, title: 'Title', cause: 'author unknown' }]);
  });
});

describe('parkedIssues', () => {
  it('returns only issues with the parked label, whatever else blocks them', () => {
    const parked = issue({ number: 13, labels: [{ name: 'on-hold' }], assignees: [{ login: 'me' }] });
    expect(parkedIssues([issue(), parked], names.parked)).toEqual([parked]);
  });
});

describe('byPlan', () => {
  it('splits issues by milestone', () => {
    expect(byPlan([issue({ number: 5, milestone: null }), issue({ number: 3 })], orderLabels)).toEqual({
      stage: [issue({ number: 3 })],
      backlog: [issue({ number: 5, milestone: null })],
    });
  });

  it('sorts each list by number ascending', () => {
    const { stage, backlog } = byPlan(
      [issue({ number: 20 }), issue({ number: 9, milestone: null }), issue({ number: 4 }), issue({ number: 2, milestone: null })],
      orderLabels,
    );
    expect(stage.map((item) => item.number)).toEqual([4, 20]);
    expect(backlog.map((item) => item.number)).toEqual([2, 9]);
  });

  it('keeps first-label work without a milestone in the stage list', () => {
    const first = issue({ number: 7, milestone: null, labels: [{ name: 'infra' }] });
    expect(byPlan([first], orderLabels)).toEqual({ stage: [first], backlog: [] });
  });

  it('keeps a labelled issue without a milestone in the backlog when no first label is given', () => {
    const first = issue({ number: 7, milestone: null, labels: [{ name: 'infra' }] });
    expect(byPlan([first], { priority: 'urgent' })).toEqual({ stage: [], backlog: [first] });
  });
});

describe('skippedOf', () => {
  const first = [{ name: 'infra' }];

  it('lists a parked first-label issue, a blocked stage issue and an Exit checks stage issue in rank order with one cause each', () => {
    const issues = [
      issue({ number: 14 }),
      issue({ number: 12, blockedBy: { nodes: [{ state: 'OPEN', number: 13, url: 'https://github.com/o/r/issues/13' }] } }),
      issue({ number: 11, milestone: null, labels: [...first, { name: 'on-hold' }] }),
    ];
    expect(skippedOf(issues, noRefs, names, [14], orderLabels)).toEqual([
      { number: 11, title: 'Title', cause: 'label on-hold' },
      { number: 12, title: 'Title', cause: 'blocked by #13' },
      { number: 14, title: 'Title', cause: 'exit checks before dependencies' },
    ]);
  });

  it('lists no parent and no startable issue', () => {
    const issues = [
      issue({ number: 1, subIssuesSummary: { total: 2 }, labels: [{ name: 'on-hold' }] }),
      issue({ number: 2 }),
      issue({ number: 3, milestone: null }),
      issue({ number: 4, milestone: null, labels: [{ name: 'urgent' }] }),
    ];
    expect(skippedOf(issues, noRefs, names, [], orderLabels)).toEqual([]);
  });

  it('names an Exit checks issue', () => {
    expect(skippedOf([issue({ number: 5 })], noRefs, names, [5], orderLabels)).toEqual([
      { number: 5, title: 'Title', cause: 'exit checks before dependencies' },
    ]);
  });

  it('gives the start problem before the Exit checks cause', () => {
    expect(skippedOf([issue({ number: 5, labels: [{ name: 'asks' }] })], noRefs, names, [5], orderLabels)).toEqual([
      { number: 5, title: 'Title', cause: 'label asks' },
    ]);
  });

  it('lists no startable backlog issue', () => {
    const backlog = [issue({ number: 6, milestone: null }), issue({ number: 7, milestone: null, labels: [{ name: 'urgent' }] })];
    expect(skippedOf(backlog, noRefs, names, [], orderLabels)).toEqual([]);
  });

  it('names the role of a stranger backlog issue', () => {
    const issues = [issue({ number: 5, milestone: null, authorAssociation: 'NONE' })];
    expect(skippedOf(issues, noRefs, names, [], orderLabels)).toEqual([{ number: 5, title: 'Title', cause: 'author NONE' }]);
  });

  it('lists a blocked priority backlog issue before a blocked unlabelled backlog issue of a lower number', () => {
    const blockedBy = { nodes: [{ state: 'OPEN', number: 99, url: 'https://github.com/o/r/issues/99' }] };
    const issues = [
      issue({ number: 40, milestone: null, blockedBy }),
      issue({ number: 50, milestone: null, labels: [{ name: 'urgent' }], blockedBy }),
    ];
    expect(skippedOf(issues, noRefs, names, [], orderLabels).map((item) => item.number)).toEqual([50, 40]);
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
 * @param {{ state?: string, milestone?: string | null, labels?: string[] }} [options]
 */
function task(number, context, { state = 'OPEN', milestone = stage7.title, labels = [] } = {}) {
  return {
    number,
    state,
    milestone: milestone === null ? null : { title: milestone },
    labels: labels.map((name) => ({ name })),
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
    const issues = [{ number: 300, state: 'CLOSED', milestone: { title: stage7.title }, labels: [], body }];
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

  it('covers a heading that contains the word sections', () => {
    const text = specText(7, '1. Short sections.\n2. Run failures.', ['## Short sections', '## Run failures']);
    const issues = [
      task(
        767,
        'The legacy rule of Lesson split waits for a changed section to grow before it is sent. The Short sections section of `docs/specs/automation.md` holds the rule. Its Order of work says it waits for neither Design nor Sync run.',
        { state: 'CLOSED' },
      ),
      task(768, 'The Run failures section of `docs/specs/automation.md` holds the rule.', { state: 'CLOSED' }),
    ];
    expect(stageSteps({ roadmap, specs: [{ file: 'docs/specs/automation.md', text }], milestones: [stage7], issues })).toEqual([
      { milestone: stage7.title, step: 'close' },
    ]);
  });

  it('covers a section by a subsection the issue names with no section word', () => {
    const text = specText(7, '1. Cost monitoring, after #288.', ['## Cost monitoring', '### Day comparison', '### Monthly check']);
    const context = [
      'The app computes the cost of each call from token usage and prices, and the operator must see that it matches the console. The Day comparison of `docs/specs/public-launch.md` holds the steps.',
      'The Statistics tab it reads shipped in #963. It sums the cost of a UTC day, because the console Cost page counts UTC days, and it shows 4 decimals.',
    ].join('\n');
    const issues = [task(663, context, { state: 'CLOSED' })];
    expect(stageSteps({ roadmap, specs: [{ file: 'docs/specs/public-launch.md', text }], milestones: [stage7], issues })).toEqual([
      { milestone: stage7.title, step: 'close' },
    ]);
  });

  it('does not cover a subsection by the section that holds it', () => {
    const text = specText(7, '1. Day comparison.', ['## Cost monitoring', '### Day comparison']);
    const issues = [task(300, 'The Cost monitoring section of `docs/specs/x.md` holds the steps.', { state: 'CLOSED' })];
    expect(stageSteps({ roadmap, specs: [{ file: 'docs/specs/x.md', text }], milestones: [stage7], issues })).toEqual([
      { milestone: stage7.title, step: 'issues' },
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

const label = (/** @type {string} */ name) => ({ name });

describe('orderOptions', () => {
  it('reads the first label and the json flag', () => {
    expect(orderOptions(['--first-label', 'infra', '--json'])).toEqual({ json: true, first: 'infra' });
  });

  it('leaves the first label undefined without the argument', () => {
    expect(orderOptions(['--json'])).toEqual({ json: true, first: undefined });
  });

  it('throws when the first label has no value', () => {
    expect(() => orderOptions(['--first-label', '--json'])).toThrow();
  });
});

describe('queueOf', () => {
  it('keeps a stage issue without the first label', () => {
    expect(queueOf([issue()], [], orderLabels)).toEqual([issue()]);
  });

  it('keeps a first-label issue without the priority label', () => {
    const first = issue({ labels: [label('infra')] });
    expect(queueOf([first], [], orderLabels)).toEqual([first]);
  });

  it('puts first-label issues before stage issues, each kind in number order', () => {
    const { stage } = byPlan(
      [
        issue({ number: 3 }),
        issue({ number: 20, milestone: null, labels: [label('infra')] }),
        issue({ number: 4 }),
        issue({ number: 9, milestone: null, labels: [label('infra')] }),
      ],
      orderLabels,
    );
    expect(queueOf(stage, [], orderLabels).map((entry) => entry.number)).toEqual([9, 20, 3, 4]);
  });

  it('orders the issues of the first label from the command argument before the stage and leaves another label in the backlog', () => {
    const { first } = orderOptions(['--first-label', 'infra', '--json']);
    const options = { priority: 'urgent', first };
    const issues = [
      issue({ number: 3 }),
      issue({ number: 9, milestone: null, labels: [label('infra')] }),
      issue({ number: 5, milestone: null, labels: [label('tooling')] }),
    ];
    const { stage, backlog } = byPlan(issues, options);
    expect(backlog.map((entry) => entry.number)).toEqual([5]);
    expect(queueOf(stage, backlog, options).map((entry) => entry.number)).toEqual([9, 3, 5]);
  });

  it('keeps the stage in number order and a labelled issue in the backlog without a first label', () => {
    const options = { priority: 'urgent' };
    const issues = [issue({ number: 4 }), issue({ number: 9, milestone: null, labels: [label('infra')] }), issue({ number: 3 })];
    const { stage, backlog } = byPlan(issues, options);
    expect(queueOf(stage, backlog, options).map((entry) => entry.number)).toEqual([3, 4, 9]);
  });

  it('keeps two backlog issues without the priority label in number order after every stage issue', () => {
    const stage = [issue({ number: 5 }), issue({ number: 6 })];
    const backlog = [issue({ number: 1, milestone: null }), issue({ number: 2, milestone: null })];
    expect(queueOf(stage, backlog, orderLabels).map((entry) => entry.number)).toEqual([5, 6, 1, 2]);
  });

  it('puts a backlog issue with the priority label before one without it and after every stage issue', () => {
    const stage = [issue({ number: 5 }), issue({ number: 6 })];
    const backlog = [issue({ number: 1, milestone: null }), issue({ number: 2, milestone: null, labels: [label('urgent')] })];
    expect(queueOf(stage, backlog, orderLabels).map((entry) => entry.number)).toEqual([5, 6, 2, 1]);
  });

  it('keeps a first-label issue and a backlog issue that carry the priority label', () => {
    const first = issue({ number: 1, labels: [label('infra'), label('urgent')] });
    const backlog = issue({ number: 2, milestone: null, labels: [label('urgent')] });
    expect(queueOf([first], [backlog], orderLabels)).toEqual([first, backlog]);
  });
});

describe('orderEntries', () => {
  it('gives each issue its number, title and label names', () => {
    expect(orderEntries([issue({ labels: [label('infra'), label('urgent')] })])).toEqual([
      { number: 12, title: 'Title', labels: ['infra', 'urgent'] },
    ]);
  });
});

describe('tick order', () => {
  const config = parseConfig(
    JSON.stringify({
      slotCap: 3,
      stateDir: 'state',
      labels: { parked: 'on-hold', question: 'asks', priority: 'urgent' },
      board: { statusField: 'Status', inProgress: 'In Progress' },
      baseRef: 'origin/main',
      worktreeSetup: 'setup',
      orderCommand: 'order',
      milestoneCommand: 'milestone',
      gateCommand: 'gate',
      installCommand: 'install',
      mainCheckCommand: 'check',
      lockfile: 'deps.lock',
      planDir: '.plans',
      questionSkill: 'ask',
      commitSkill: 'commit',
      flowDir: 'lib/flow',
    }),
    'fixture.json',
  );
  const now = Date.parse('2026-12-04T12:00:00+01:00');
  const mainRoot = '/repo';
  const firstIssue = (/** @type {number} */ number) => issue({ number, milestone: null, labels: [label('infra')] });

  /**
   * @param {import('./next-issues.mjs').Issue[]} issues
   * @param {Record<number, number>} parents
   * @param {import('./flow/tick.mjs').TickState['skipped']} [skipped]
   * @param {Partial<import('./flow/tick.mjs').TickState>} [fields]
   */
  function planOf(issues, parents, skipped = [], fields = {}) {
    const { stage, backlog } = byPlan(issues, orderLabels);
    const queue = orderEntries(queueOf(stage, backlog, { priority: config.labels.priority, first: 'infra' }));
    const scopes = Object.fromEntries(
      Object.entries(parents).map(([number, parent]) => [
        number,
        { scope: `s${number}`, labels: [], group: { key: `parent:${parent}`, name: `Group ${parent}` } },
      ]),
    );
    /** @type {import('./flow/tick.mjs').TickState} */
    const state = {
      slots: [],
      tabs: [],
      stop: undefined,
      pause: undefined,
      sessions: [{ pid: 2, cwd: mainRoot, sessionId: 'own', status: 'busy' }],
      queue,
      closable: [],
      planning: [],
      parents: [],
      loginExpiresAt: undefined,
      notices: {},
      log: [],
      ownId: 'own',
      mainRoot,
      labels: {},
      scopes,
      groups: {},
      assigned: [],
      trees: {},
      claims: [],
      pick: undefined,
      hold: undefined,
      blocked: [],
      queued: [],
      queueProblems: {},
      skipped,
      pullRequests: [],
      deploy: undefined,
      ...fields,
    };
    return planTick(state, config, now);
  }

  /**
   * @param {import('./next-issues.mjs').Issue[]} issues
   * @param {Record<number, number>} parents
   * @returns {string[]}
   */
  function candidates(issues, parents) {
    return planOf(issues, parents).lines.filter((line) => line.startsWith('candidate '));
  }

  const busy = (/** @type {number} */ number) => ({
    slot: {
      issue: number,
      branch: `chore/${number}-x`,
      claimedAt: '2026-12-04T11:55:00+01:00',
      ready: true,
      pid: 1,
      sessionId: `s${number}`,
      group: 'parent:90',
    },
    session: {
      pid: 100 + number,
      cwd: `${mainRoot}/.claude/worktrees/chore+${number}-x`,
      sessionId: `s${number}`,
      name: `${number}-x`,
      status: 'busy',
    },
  });
  const held = [busy(3), busy(4)];
  const occupied = {
    slots: held.map((entry) => entry.slot),
    sessions: [{ pid: 2, cwd: mainRoot, sessionId: 'own', status: 'busy' }, ...held.map((entry) => entry.session)],
  };

  it('stores one skip cause each for a parked first-label issue, a blocked stage issue and an Exit checks stage issue', () => {
    const issues = [
      issue({ number: 14 }),
      issue({ number: 12, blockedBy: { nodes: [{ state: 'OPEN', number: 13, url: 'https://github.com/o/r/issues/13' }] } }),
      issue({ number: 11, milestone: null, labels: [label('infra'), label('on-hold')] }),
    ];
    const skipped = skippedOf(issues, noRefs, names, [14], orderLabels);
    expect(planOf([], {}, skipped).next).toEqual({
      issue: null,
      title: null,
      reason: 'no ready issue',
      skipped: [
        { issue: 11, title: 'Title', cause: 'label on-hold' },
        { issue: 12, title: 'Title', cause: 'blocked by #13' },
        { issue: 14, title: 'Title', cause: 'exit checks before dependencies' },
      ],
    });
  });

  it('starts one issue of the first-label group first and one of each stage group', () => {
    const lines = candidates([issue({ number: 3 }), issue({ number: 4 }), issue({ number: 5 }), firstIssue(9)], { 9: 90, 3: 30, 4: 30, 5: 50 });
    expect(lines.slice(0, 3)).toEqual(['candidate 9 home #90 [infra] Title', 'candidate 3 home #30 [] Title', 'candidate 5 home #50 [] Title']);
  });

  const stage = [issue({ number: 3 }), issue({ number: 5 })];
  const groups = { 2: 20, 3: 30, 5: 50 };

  it('prints a backlog issue without the priority label after the stage issues', () => {
    const lines = candidates([...stage, issue({ number: 2, milestone: null })], groups);
    expect(lines).toEqual(['candidate 3 home #30 [] Title', 'candidate 5 home #50 [] Title', 'candidate 2 home #20 [] Title']);
  });

  it('prints no candidate line for a stranger backlog issue and keeps an owner backlog issue', () => {
    const issues = [issue({ number: 3 }), issue({ number: 5, milestone: null, authorAssociation: 'NONE' }), issue({ number: 2, milestone: null })];
    const lines = planOf(startable(issues, noRefs, names), { 3: 30, 5: 50, 2: 20 }).lines.filter((line) => line.startsWith('candidate '));
    expect(lines).toEqual(['candidate 3 home #30 [] Title', 'candidate 2 home #20 [] Title']);
  });

  it('stores the author cause of a stranger backlog issue as a skip cause', () => {
    const skipped = skippedOf([issue({ number: 5, milestone: null, authorAssociation: 'NONE' })], noRefs, names, [], orderLabels);
    expect(planOf([], {}, skipped).next).toEqual({
      issue: null,
      title: null,
      reason: 'no ready issue',
      skipped: [{ issue: 5, title: 'Title', cause: 'author NONE' }],
    });
  });

  it('prints a candidate line for a backlog issue without the priority label when every first-label and stage issue is blocked or held back', () => {
    const blocked = issue({ number: 6, blockedBy: { nodes: [{ state: 'OPEN', number: 13, url: 'https://github.com/o/r/issues/13' }] } });
    const issues = startable([blocked, firstIssue(9), issue({ number: 2, milestone: null })], noRefs, names);
    expect(issues.map((entry) => entry.number)).toEqual([9, 2]);
    const parents = { 9: 90, 2: 20 };
    const first = planOf(issues, parents, [], occupied);
    expect(first.pick).toBeDefined();
    const skip = { time: new Date(now + 60 * 1000).toISOString(), action: 'skip', issue: 9, reason: 'same config file as #3', evidence: 'chore/3-x' };
    const second = planOf(issues, parents, [], { ...occupied, groups: first.groups ?? {}, pick: first.pick, log: [skip] });
    expect(second.lines.filter((line) => line.startsWith('kept ') || line.startsWith('candidate '))).toEqual([
      'kept 9 same config file as #3',
      'candidate 2 home #20 [] Title',
    ]);
  });

  it('prints a backlog home start before a first-label borrow of a group that holds a slot', () => {
    const issues = startable([firstIssue(9), issue({ number: 2, milestone: null })], noRefs, names);
    const lines = planOf(issues, { 9: 90, 2: 20 }, [], occupied).lines.filter((line) => line.startsWith('candidate '));
    expect(lines).toEqual(['candidate 2 home #20 [] Title', 'candidate 9 borrow #90 [infra] Title']);
  });

  it('prints a backlog issue with the priority label first', () => {
    const lines = candidates([...stage, issue({ number: 2, milestone: null, labels: [label('urgent')] })], groups);
    expect(lines[0]).toBe('candidate 2 [urgent] Title');
  });
});

describe('planningOf', () => {
  const spec = { milestone: stage7.title, step: /** @type {const} */ ('spec') };

  it('gives one entry to a spec step with no labelled issue', () => {
    expect(planningOf([spec], [task(300, 'Other.')], 'plan-label')).toEqual([{ step: 'spec', milestone: stage7.title }]);
  });

  it('gives one entry to an issues step', () => {
    expect(planningOf([{ milestone: stage7.title, step: 'issues' }], [], 'plan-label')).toEqual([{ step: 'issues', milestone: stage7.title }]);
  });

  it('gives none when an open issue of the milestone holds the label', () => {
    expect(planningOf([spec], [task(300, 'Other.', { labels: ['plan-label'] })], 'plan-label')).toEqual([]);
  });

  it('gives the entry when the labelled issue is closed', () => {
    const issues = [task(300, 'Other.', { state: 'CLOSED', labels: ['plan-label'] })];
    expect(planningOf([spec], issues, 'plan-label')).toEqual([{ step: 'spec', milestone: stage7.title }]);
  });

  it('gives the entry when the labelled issue is in another milestone', () => {
    const issues = [task(300, 'Other.', { milestone: 'Stage 4: App MVP', labels: ['plan-label'] })];
    expect(planningOf([spec], issues, 'plan-label')).toEqual([{ step: 'spec', milestone: stage7.title }]);
  });

  it('gives none to a close step', () => {
    expect(planningOf([{ milestone: stage7.title, step: 'close' }], [], 'plan-label')).toEqual([]);
  });

  it('gives an empty list without a label', () => {
    expect(planningOf([spec], [], undefined)).toEqual([]);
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
    const script = `import { fetchOrigin } from ${JSON.stringify(new URL('./next-issues.mjs', import.meta.url).href)}; fetchOrigin();`;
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
