import { describe, expect, it } from 'vitest';
import { createCommand, issueNumberFromUrl, orderDrafts, planRun, renderBody, renderPreview, runPlan, validateDrafts } from './create-issues.mjs';

/**
 * @param {Partial<import('./create-issues.mjs').Draft>} overrides
 * @returns {import('./create-issues.mjs').Draft}
 */
function draft(overrides) {
  return {
    key: 'shell',
    title: 'Add the app shell',
    labels: ['app'],
    dependsOn: [],
    context: 'The app needs a shell.',
    scope: ['Add the shell.'],
    outOfScope: ['Routing.'],
    owns: ['`app/src/`'],
    doneWhen: ['`npm run check` passes.'],
    ...overrides,
  };
}

const known = { labels: ['app', 'docs'], milestones: ['Stage 4: App MVP', 'Stage 3: Pipeline'], issues: [193] };

/**
 * @param {import('./create-issues.mjs').Draft[]} issues
 */
function file(issues) {
  return { milestone: 'Stage 4: App MVP', issues };
}

describe('validateDrafts', () => {
  it('accepts a valid file', () => {
    const issues = [draft({ key: 'design', title: 'Design' }), draft({ dependsOn: ['design', 193] })];
    expect(validateDrafts(file(issues), known)).toEqual([]);
  });

  it('rejects a file without an issues array', () => {
    expect(validateDrafts({ milestone: 'Stage 4: App MVP' }, known)).toEqual(['issues must be an array']);
  });

  it('rejects an unknown milestone', () => {
    expect(validateDrafts({ milestone: 'Stage 9', issues: [draft({})] }, known)).toEqual(['milestone Stage 9 does not exist']);
  });

  it('rejects a missing key and title', () => {
    expect(validateDrafts(file([draft({ key: '', title: ' ' })]), known)).toEqual([
      'issue 1: key must be a non-empty string',
      'issue 1: title must be a non-empty string',
    ]);
  });

  it('rejects a duplicate key', () => {
    const issues = [draft({ title: 'One' }), draft({ title: 'Two' })];
    expect(validateDrafts(file(issues), known)).toEqual(['shell: key is not unique']);
  });

  it('rejects a duplicate title', () => {
    const issues = [draft({ key: 'one' }), draft({ key: 'two' })];
    expect(validateDrafts(file(issues), known)).toEqual(['two: title Add the app shell is not unique']);
  });

  it('rejects a missing label and an empty label list', () => {
    const issues = [draft({ key: 'one', title: 'One', labels: ['app', 'ui'] }), draft({ key: 'two', title: 'Two', labels: [] })];
    expect(validateDrafts(file(issues), known)).toEqual(['one: label ui does not exist', 'two: labels must hold at least one label']);
  });

  it('rejects an empty context', () => {
    expect(validateDrafts(file([draft({ context: '  ' })]), known)).toEqual(['shell: context must be a non-empty string']);
  });

  it.each(['scope', 'outOfScope', 'owns', 'doneWhen'])('rejects an empty %s array', (section) => {
    expect(validateDrafts(file([draft({ [section]: [] })]), known)).toEqual([`shell: ${section} must be a non-empty array`]);
  });

  it.each(['scope', 'outOfScope', 'owns', 'doneWhen'])('rejects an empty string item in %s', (section) => {
    expect(validateDrafts(file([draft({ [section]: ['Fine.', ''] })]), known)).toEqual([`shell: ${section} item 2 must be a non-empty string`]);
  });

  it('rejects a section that is not an array', () => {
    expect(validateDrafts({ milestone: 'Stage 4: App MVP', issues: [{ ...draft({}), scope: 'text' }] }, known)).toEqual([
      'shell: scope must be a non-empty array',
    ]);
  });

  it('rejects a dependsOn that is not an array', () => {
    expect(validateDrafts({ milestone: 'Stage 4: App MVP', issues: [{ ...draft({}), dependsOn: 'design' }] }, known)).toEqual([
      'shell: dependsOn must be an array',
    ]);
  });

  it('rejects an unknown dependency key and names it', () => {
    expect(validateDrafts(file([draft({ dependsOn: ['design'] })]), known)).toEqual(['shell: dependsOn has unknown key design']);
  });

  it.each([0, -3, 1.5])('rejects the dependency %s', (dependency) => {
    expect(validateDrafts(file([draft({ dependsOn: [dependency] })]), known)).toEqual([
      `shell: dependsOn item ${dependency} must be a draft key or a positive issue number`,
    ]);
  });

  it('rejects an issue number that does not exist', () => {
    expect(validateDrafts(file([draft({ dependsOn: [999] })]), known)).toEqual(['shell: dependsOn issue #999 does not exist']);
  });

  it('rejects a cycle and names its keys', () => {
    const issues = [
      draft({ key: 'a', title: 'A', dependsOn: ['c'] }),
      draft({ key: 'b', title: 'B', dependsOn: ['a'] }),
      draft({ key: 'c', title: 'C', dependsOn: ['b'] }),
    ];
    expect(validateDrafts(file(issues), known)).toEqual(['cycle: a -> c -> b -> a']);
  });

  it('rejects a self-dependency as a cycle', () => {
    expect(validateDrafts(file([draft({ dependsOn: ['shell'] })]), known)).toEqual(['cycle: shell -> shell']);
  });

  it('reports every problem at once', () => {
    const issues = [draft({ labels: ['ui'], dependsOn: ['missing'] })];
    expect(validateDrafts({ milestone: 'Stage 9', issues }, known)).toEqual([
      'milestone Stage 9 does not exist',
      'shell: label ui does not exist',
      'shell: dependsOn has unknown key missing',
    ]);
  });
});

describe('orderDrafts', () => {
  it('keeps file order when nothing depends on a later draft', () => {
    const issues = [draft({ key: 'a' }), draft({ key: 'b' }), draft({ key: 'c' })];
    expect(orderDrafts(issues).map((issue) => issue.key)).toEqual(['a', 'b', 'c']);
  });

  it('moves a dependency before its dependent and keeps the rest stable', () => {
    const issues = [
      draft({ key: 'c', dependsOn: ['b'] }),
      draft({ key: 'x' }),
      draft({ key: 'b', dependsOn: ['a', 12] }),
      draft({ key: 'a' }),
      draft({ key: 'y' }),
    ];
    expect(orderDrafts(issues).map((issue) => issue.key)).toEqual(['x', 'a', 'b', 'c', 'y']);
  });

  it('throws on a cycle', () => {
    expect(() => orderDrafts([draft({ key: 'a', dependsOn: ['b'] }), draft({ key: 'b', dependsOn: ['a'] })])).toThrow(/cycle among a, b/);
  });
});

describe('renderBody', () => {
  it('renders the six sections in template order', () => {
    const body = renderBody(
      draft({
        context: 'Line one.\nLine two.',
        scope: ['Add the shell.', 'Add the nav.'],
        dependsOn: ['design', 193],
      }),
      new Map([['design', 220]]),
    );
    expect(body).toBe(
      [
        '## Context',
        'Line one.',
        'Line two.',
        '',
        '## Scope',
        '- Add the shell.',
        '- Add the nav.',
        '',
        '## Out of scope',
        '- Routing.',
        '',
        '## Depends on',
        '- #220',
        '- #193',
        '',
        '## Owns',
        '- `app/src/`',
        '',
        '## Done when',
        '- `npm run check` passes.',
        '',
      ].join('\n'),
    );
  });

  it('renders none without dependencies', () => {
    expect(renderBody(draft({}), new Map())).toContain('## Depends on\nnone\n\n## Owns');
  });

  it('throws for a key without a number', () => {
    expect(() => renderBody(draft({ dependsOn: ['design'] }), new Map())).toThrow(/design/);
  });

  it('renders a key without a number as new in a preview', () => {
    expect(renderBody(draft({ dependsOn: ['design', 'nav', 193] }), new Map([['nav', 220]]), true)).toContain(
      '## Depends on\n- design (new)\n- #220\n- #193\n',
    );
  });
});

const issues = [
  draft({ key: 'shell', title: 'Add the app shell', dependsOn: ['design', 193] }),
  draft({ key: 'design', title: 'Design the app' }),
  draft({ key: 'nav', title: 'Add the nav', dependsOn: ['shell'] }),
];

describe('planRun', () => {
  it('plans every draft as new in topological order', () => {
    expect(planRun(file(issues), []).map(({ draft, number, blockedBy }) => [draft.key, number, blockedBy])).toEqual([
      ['design', null, []],
      ['shell', null, ['design', 193]],
      ['nav', null, ['shell']],
    ]);
  });

  it('skips an existing title and uses its number for dependents', () => {
    const existing = [
      { number: 301, title: 'Design the app', links: [] },
      { number: 302, title: 'Unrelated', links: [] },
    ];
    expect(planRun(file(issues), existing).map(({ draft, number, blockedBy }) => [draft.key, number, blockedBy])).toEqual([
      ['design', 301, []],
      ['shell', null, [301, 193]],
      ['nav', null, ['shell']],
    ]);
  });

  it('keeps the links of a matched issue', () => {
    const existing = [{ number: 302, title: 'Add the app shell', links: [301, 193] }];
    expect(planRun(file(issues), existing).map(({ draft, links }) => [draft.key, links])).toEqual([
      ['design', []],
      ['shell', [301, 193]],
      ['nav', []],
    ]);
  });

  it('matches titles exactly', () => {
    expect(planRun(file(issues), [{ number: 301, title: 'design the app', links: [] }])[0]?.number).toBeNull();
  });
});

describe('renderPreview', () => {
  it('renders a heading, the labels and the body per issue', () => {
    const preview = renderPreview(planRun(file(issues), [{ number: 301, title: 'Design the app', links: [] }]));
    expect(preview).toContain('# #301 design: Design the app\n\nLabels: app\n\n## Context\n');
    expect(preview).toContain('# new shell: Add the app shell\n\nLabels: app\n\n## Context\n');
    expect(preview).toContain('# new nav: Add the nav\n');
    expect(preview).toContain('## Depends on\n- #301\n- #193\n');
    expect(preview).toContain('## Depends on\n- shell (new)\n');
  });
});

describe('runPlan', () => {
  const design = { number: 301, title: 'Design the app', links: [] };
  const shell = (/** @type {number[]} */ links) => ({ number: 302, title: 'Add the app shell', links });

  /**
   * @param {string} [failingKey]
   */
  function recorder(failingKey) {
    /** @type {string[]} */
    const lines = [];
    /** @type {string[]} */
    const created = [];
    /** @type {[number, number[]][]} */
    const linked = [];
    const actions = {
      create: (/** @type {import('./create-issues.mjs').PlannedIssue} */ { draft }, /** @type {Map<string, number>} */ numbers) => {
        created.push(`${draft.key} ${[...numbers.values()].join(',')}`);
        if (draft.key === failingKey) throw new Error('HTTP 502');
        return 400 + created.length;
      },
      link: (/** @type {number} */ number, /** @type {number[]} */ blockers) => {
        linked.push([number, blockers]);
      },
    };
    return { lines, created, linked, actions, log: (/** @type {string} */ line) => lines.push(line) };
  }

  it('creates nothing and keeps unresolved keys without actions', () => {
    const { lines, log } = recorder();
    runPlan(planRun(file(issues), []), null, log);
    expect(lines).toEqual([
      'new design Design the app | blocked by none',
      'new shell Add the app shell | blocked by design, #193',
      'new nav Add the nav | blocked by shell',
    ]);
  });

  it('creates new issues in order and resolves later blockers', () => {
    const { lines, created, linked, actions, log } = recorder();
    runPlan(planRun(file(issues), [design]), actions, log);
    expect(created).toEqual(['shell 301', 'nav 301,401']);
    expect(linked).toEqual([]);
    expect(lines).toEqual([
      '#301 design Design the app | blocked by none',
      '#401 shell Add the app shell | blocked by #301, #193',
      '#402 nav Add the nav | blocked by #401',
    ]);
  });

  it('stops at the first failed create and names its key', () => {
    const { lines, created, actions, log } = recorder('shell');
    expect(() => runPlan(planRun(file(issues), []), actions, log)).toThrow('shell: gh issue create failed: HTTP 502');
    expect(created).toEqual(['design ', 'shell 401']);
    expect(lines).toEqual(['#401 design Design the app | blocked by none']);
  });

  it('adds only the missing links of a skipped issue', () => {
    const { lines, linked, actions, log } = recorder();
    runPlan(planRun(file(issues), [design, shell([301])]), actions, log);
    expect(linked).toEqual([[302, [193]]]);
    expect(lines[1]).toBe('#302 shell Add the app shell | blocked by #301, #193 | added links #193');
  });

  it('links a skipped issue to a draft created in the same run', () => {
    const { linked, actions, log } = recorder();
    runPlan(planRun(file(issues), [shell([])]), actions, log);
    expect(linked).toEqual([[302, [401, 193]]]);
  });

  it('adds no link when a skipped issue has all links and more', () => {
    const { lines, linked, actions, log } = recorder();
    runPlan(planRun(file(issues), [design, shell([301, 193, 999])]), actions, log);
    expect(linked).toEqual([]);
    expect(lines[1]).toBe('#302 shell Add the app shell | blocked by #301, #193');
  });

  it('names the missing links without actions', () => {
    const { lines, log } = recorder();
    runPlan(planRun(file(issues), [design, shell([301])]), null, log);
    expect(lines[1]).toBe('#302 shell Add the app shell | blocked by #301, #193 | missing links #193');
    runPlan(planRun(file(issues), [shell([])]), null, log);
    expect(lines[4]).toBe('#302 shell Add the app shell | blocked by design, #193 | missing links design, #193');
  });

  it('names the key of a failed link', () => {
    const { actions, log } = recorder();
    const failing = {
      ...actions,
      link: () => {
        throw new Error('HTTP 422');
      },
    };
    expect(() => runPlan(planRun(file(issues), [design, shell([])]), failing, log)).toThrow('shell: gh issue edit failed: HTTP 422');
  });
});

describe('createCommand', () => {
  const base = ['gh', 'issue', 'create', '--title', 'Add the app shell', '--milestone', 'Stage 4: App MVP'];

  it('passes one label flag per label and the blockers as a list', () => {
    expect(createCommand(draft({ labels: ['app', 'docs'] }), 'Stage 4: App MVP', '/tmp/shell.md', [301, 193])).toEqual([
      ...base,
      '--label',
      'app',
      '--label',
      'docs',
      '--body-file',
      '/tmp/shell.md',
      '--blocked-by',
      '301,193',
    ]);
  });

  it('leaves out the blocked-by flag without blockers', () => {
    expect(createCommand(draft({}), 'Stage 4: App MVP', '/tmp/shell.md', [])).toEqual([...base, '--label', 'app', '--body-file', '/tmp/shell.md']);
  });

  it('passes each blocker once', () => {
    expect(createCommand(draft({}), 'Stage 4: App MVP', '/tmp/shell.md', [193, 301, 193]).at(-1)).toBe('193,301');
  });
});

describe('issueNumberFromUrl', () => {
  it('reads the number from the printed issue URL', () => {
    expect(issueNumberFromUrl('Creating issue\nhttps://github.com/o/r/issues/231\n')).toBe(231);
  });

  it('throws without an issue URL', () => {
    expect(() => issueNumberFromUrl('error')).toThrow(/issue URL/);
  });
});
