import { describe, expect, it } from 'vitest';
import {
  closesCycle,
  dependsOn,
  fixComment,
  keysOf,
  PARK_COMMENT,
  planUpkeep,
  UNPARK_COMMENT,
  UPKEEP_PREFIX,
  upkeepBatch,
  upkeepComment,
  upkeepLines,
  VERDICT_SHAPE,
  verdictList,
} from './upkeep.mjs';

const time = '2026-12-06T10:00:00.000Z';

/**
 * @param {number} number
 * @param {Partial<import('./upkeep.mjs').UpkeepIssue>} [over]
 * @returns {import('./upkeep.mjs').UpkeepIssue}
 */
function issue(number, over = {}) {
  return { number, scope: `scope-${number}`, labels: [], body: '', parent: null, blockedBy: [], ...over };
}

/**
 * @param {import('./upkeep.mjs').UpkeepIssue[]} issues
 * @param {Partial<Parameters<typeof planUpkeep>[0]>} [over]
 */
function plan(issues, over = {}) {
  return planUpkeep({ issues, slotted: [], stored: null, parkedLabel: 'paused', time, ...over });
}

describe('dependsOn', () => {
  const open = new Set([10, 12, 13]);

  it('reads the level 2 and level 3 headings', () => {
    expect(dependsOn('## Depends on\n- #12\n', open)).toEqual([12]);
    expect(dependsOn('### Depends on\n- #13\n', open)).toEqual([13]);
  });

  it('reads an item with text and sorts the numbers', () => {
    expect(dependsOn('## Depends on\n- #13: text\n- #10\n', open)).toEqual([10, 13]);
  });

  it('lists a number once', () => {
    expect(dependsOn('## Depends on\n- #12\n- #12: again\n', open)).toEqual([12]);
  });

  it('ignores items that name no open issue', () => {
    const body = '## Depends on\n- none\n- Nothing\n- The release deploy that holds PR #536.\n- #99\n- #12, text #13\n';
    expect(dependsOn(body, open)).toEqual([12]);
  });

  it('ignores an item under another heading and before the heading', () => {
    expect(dependsOn('- #10\n## Scope\n- #12\n## Depends on\n- #13\n## Done when\n- #10\n', open)).toEqual([13]);
  });

  it('ignores a heading of another level or text', () => {
    expect(dependsOn('# Depends on\n- #10\n#### Depends on\n- #12\n## Depends on later\n- #13\n', open)).toEqual([]);
  });

  it('reads a body with CRLF line ends', () => {
    expect(dependsOn('## Depends on\r\n- #12\r\n', open)).toEqual([12]);
  });
});

describe('planUpkeep fixes', () => {
  it('gives one fix for an item with no link', () => {
    const result = plan([issue(5, { body: '### Depends on\n- #10\n' }), issue(10)]);
    expect(result.fixes).toEqual([{ issue: 5, blocker: 10 }]);
  });

  it('gives one fix for a number listed twice', () => {
    const result = plan([issue(5, { body: '## Depends on\n- #10\n- #10: again\n' }), issue(10)]);
    expect(result.fixes).toEqual([{ issue: 5, blocker: 10 }]);
  });

  it('gives a fix per missing item in issue and blocker order', () => {
    const result = plan([issue(7, { body: '## Depends on\n- #11\n- #10\n' }), issue(5, { body: '## Depends on\n- #10\n' }), issue(10), issue(11)]);
    expect(result.fixes).toEqual([
      { issue: 7, blocker: 10 },
      { issue: 7, blocker: 11 },
      { issue: 5, blocker: 10 },
    ]);
  });

  it('gives no fix for a linked item', () => {
    const result = plan([issue(5, { body: '## Depends on\n- #10\n', blockedBy: [10] }), issue(10)]);
    expect(result.fixes).toEqual([]);
  });

  it('gives no fix for an item that names a closed issue', () => {
    const result = plan([issue(5, { body: '## Depends on\n- #10\n' })]);
    expect(result.fixes).toEqual([]);
  });

  it('gives no fix for an item that names the issue itself', () => {
    const result = plan([issue(5, { body: '## Depends on\n- #5\n' })]);
    expect(result.fixes).toEqual([]);
    expect(result.state.issues['5']?.findings).toEqual([]);
  });

  it('keeps the key when the fix adds the link', () => {
    const item = '## Depends on\n- #10\n';
    const before = plan([issue(5, { body: item }), issue(10)]);
    const after = plan([issue(5, { body: item, blockedBy: [10] }), issue(10)]);
    expect(after.state.issues['5']?.key).toBe(before.state.issues['5']?.key);
  });

  it('changes the key when a label, the parent state or the scope changes', () => {
    const base = plan([issue(5)]).state.issues['5']?.key;
    expect(plan([issue(5, { labels: ['x'] })]).state.issues['5']?.key).not.toBe(base);
    expect(plan([issue(5, { parent: { number: 2, state: 'OPEN' } })]).state.issues['5']?.key).not.toBe(base);
    expect(plan([issue(5, { scope: 'other' })]).state.issues['5']?.key).not.toBe(base);
  });

  it('keeps the key when the labels come in another order', () => {
    const one = plan([issue(5, { labels: ['a', 'b'] })]).state.issues['5']?.key;
    const two = plan([issue(5, { labels: ['b', 'a'] })]).state.issues['5']?.key;
    expect(two).toBe(one);
  });
});

describe('planUpkeep findings', () => {
  it('finds a labelled issue with no open blocker', () => {
    const result = plan([issue(5, { labels: ['paused'] })]);
    expect(result.state.issues['5']?.findings).toEqual([{ rule: 'stale-park', evidence: 'label paused, no open blocker' }]);
  });

  it('finds no stale label with an open blocker', () => {
    const result = plan([issue(5, { labels: ['paused'], blockedBy: [10] }), issue(10)]);
    expect(result.state.issues['5']?.findings).toEqual([]);
  });

  it('finds no stale label with an open item', () => {
    const result = plan([issue(5, { labels: ['paused'], body: '## Depends on\n- #10\n' }), issue(10)]);
    expect(result.state.issues['5']?.findings).toEqual([]);
  });

  it('finds no stale label without the label', () => {
    const result = plan([issue(5, { labels: ['other'] })]);
    expect(result.state.issues['5']?.findings).toEqual([]);
  });

  it('finds a closed parent', () => {
    const result = plan([issue(5, { parent: { number: 2, state: 'CLOSED' } }), issue(6, { parent: { number: 2, state: 'OPEN' } })]);
    expect(result.state.issues['5']?.findings).toEqual([{ rule: 'closed-parent', evidence: 'parent #2 closed' }]);
    expect(result.state.issues['6']?.findings).toEqual([]);
  });

  it('finds a cycle with sorted members', () => {
    const result = plan([issue(9, { blockedBy: [3] }), issue(3, { blockedBy: [7] }), issue(7, { blockedBy: [9] }), issue(4, { blockedBy: [9] })]);
    const cycle = [{ rule: 'cycle', evidence: 'cycle #3 #7 #9' }];
    expect(result.state.issues['3']?.findings).toEqual(cycle);
    expect(result.state.issues['7']?.findings).toEqual(cycle);
    expect(result.state.issues['9']?.findings).toEqual(cycle);
    expect(result.state.issues['4']?.findings).toEqual([]);
  });

  it('finds a cycle made by an item with no link and gives no fix that closes it', () => {
    const result = plan([issue(3, { body: '## Depends on\n- #4\n' }), issue(4, { blockedBy: [3] })]);
    expect(result.state.issues['3']?.findings).toEqual([{ rule: 'cycle', evidence: 'cycle #3 #4' }]);
    expect(result.fixes).toEqual([]);
  });

  it('gives the fix once the other issue drops the link that closed the cycle', () => {
    const body = '## Depends on\n- #4\n';
    const stored = plan([issue(3, { body }), issue(4, { blockedBy: [3] })]).state;
    const result = plan([issue(3, { body }), issue(4)], { stored });
    expect(result.fixes).toEqual([{ issue: 3, blocker: 4 }]);
    expect(result.state.issues['3']?.findings).toEqual([]);
  });

  it('gives the fix for an item outside the cycle of the issue', () => {
    const result = plan([issue(3, { body: '## Depends on\n- #4\n- #5\n' }), issue(4, { blockedBy: [3] }), issue(5)]);
    expect(result.fixes).toEqual([{ issue: 3, blocker: 5 }]);
  });

  it('drops a stored cycle finding once the cycle is gone', () => {
    const seeded = plan([issue(3, { blockedBy: [4] }), issue(4)]).state;
    const looped = plan([issue(3, { blockedBy: [4] }), issue(4, { blockedBy: [3] })], { stored: seeded });
    const cycle = [{ rule: 'cycle', evidence: 'cycle #3 #4' }];
    expect(looped.state.issues['3']?.findings).toEqual(cycle);
    expect(looped.state.issues['4']?.findings).toEqual(cycle);
    const broken = plan([issue(3), issue(4, { blockedBy: [3] })], { stored: looped.state });
    expect(broken.state.issues['3']?.findings).toEqual([]);
    expect(broken.state.issues['4']?.findings).toEqual([]);
  });

  it('ignores a blocker outside the open set in the cycle walk', () => {
    const result = plan([issue(3, { blockedBy: [99] })]);
    expect(result.state.issues['3']?.findings).toEqual([]);
  });

  it('keeps the finding order stale label, closed parent, cycle', () => {
    const result = plan([issue(3, { labels: ['paused'], parent: { number: 2, state: 'CLOSED' } })]);
    expect(result.state.issues['3']?.findings.map((finding) => finding.rule)).toEqual(['stale-park', 'closed-parent']);
  });
});

describe('planUpkeep scope and seeding', () => {
  it('seeds every key with no scope finding and keeps the other findings', () => {
    const result = plan([issue(5, { labels: ['paused'] }), issue(6)]);
    expect(result.changed).toBe(true);
    expect(result.count).toBe(2);
    expect(result.state.at).toBe(time);
    expect(result.state.issues['5']?.scope).toBe('scope-5');
    expect(result.state.issues['5']?.findings.map((finding) => finding.rule)).toEqual(['stale-park']);
    expect(result.state.issues['6']?.findings).toEqual([]);
  });

  it('finds a changed scope hash against a stored entry', () => {
    const stored = plan([issue(5), issue(6)]).state;
    const result = plan([issue(5, { scope: 'edited' }), issue(6)], { stored });
    expect(result.state.issues['5']?.findings).toEqual([{ rule: 'scope', evidence: 'scope changed' }]);
    expect(result.state.issues['5']?.scope).toBe('edited');
    expect(result.count).toBe(1);
    expect(result.changed).toBe(true);
  });

  it('finds a new issue next to stored entries', () => {
    const stored = plan([issue(5)]).state;
    const result = plan([issue(5), issue(8)], { stored });
    expect(result.state.issues['8']?.findings).toEqual([{ rule: 'new', evidence: 'no stored entry' }]);
    expect(result.state.issues['5']?.findings).toEqual([]);
    expect(result.count).toBe(1);
    expect(result.changed).toBe(true);
  });

  it('finds no new issue on a first run', () => {
    const result = plan([issue(5), issue(8)]);
    expect(result.state.issues['5']?.findings).toEqual([]);
    expect(result.state.issues['8']?.findings).toEqual([]);
  });

  it('finds a released issue as new once', () => {
    const issues = [issue(5), issue(6)];
    const stored = plan(issues).state;
    const slotted = plan(issues, { stored, slotted: [5] });
    const released = plan(issues, { stored: slotted.state });
    expect(released.state.issues['5']?.findings).toEqual([{ rule: 'new', evidence: 'no stored entry' }]);
    const after = plan(issues, { stored: released.state });
    expect(after.state.issues['5']?.findings).toEqual([{ rule: 'new', evidence: 'no stored entry' }]);
    expect(after.changed).toBe(false);
  });

  it('counts a recomputed issue with no finding', () => {
    const stored = plan([issue(5)]).state;
    const result = plan([issue(5, { labels: ['x'] })], { stored });
    expect(result.count).toBe(1);
    expect(result.state.issues['5']?.findings).toEqual([]);
    expect(result.changed).toBe(true);
  });
});

describe('planUpkeep slots and closed issues', () => {
  it('gives a slotted issue no fix and no entry', () => {
    const result = plan([issue(5, { body: '## Depends on\n- #10\n', labels: ['paused'] }), issue(10)], { slotted: [5] });
    expect(result.fixes).toEqual([]);
    expect(Object.keys(result.state.issues)).toEqual(['10']);
    expect(result.count).toBe(1);
  });

  it('drops the entry of a slotted issue', () => {
    const stored = plan([issue(5), issue(6)]).state;
    const result = plan([issue(5), issue(6)], { stored, slotted: [5] });
    expect(Object.keys(result.state.issues)).toEqual(['6']);
    expect(result.changed).toBe(true);
    expect(result.count).toBe(0);
  });

  it('drops the entry of a closed issue', () => {
    const stored = plan([issue(5), issue(6)]).state;
    const result = plan([issue(6)], { stored });
    expect(Object.keys(result.state.issues)).toEqual(['6']);
    expect(result.changed).toBe(true);
    expect(result.count).toBe(0);
  });
});

describe('planUpkeep unchanged keys', () => {
  it('changes nothing and keeps the stored entry', () => {
    const issues = [issue(5, { body: '## Depends on\n- #10\n', labels: ['paused'] }), issue(10)];
    const stored = plan(issues).state;
    const result = plan(issues, { stored, time: 'later' });
    expect(result.changed).toBe(false);
    expect(result.count).toBe(0);
    expect(result.fixes).toEqual([]);
    expect(result.state.issues).toEqual(stored.issues);
  });

  it('makes no fix on the data after the fix', () => {
    const body = '## Depends on\n- #10\n';
    const stored = plan([issue(5, { body }), issue(10)]).state;
    const result = plan([issue(5, { body, blockedBy: [10] }), issue(10)], { stored });
    expect(result.changed).toBe(false);
    expect(result.fixes).toEqual([]);
  });

  it('keeps a stored field that the check does not know', () => {
    const stored = plan([issue(5)]).state;
    const entry = /** @type {import('./upkeep.mjs').UpkeepEntry} */ (stored.issues['5']);
    const extra = { ...stored, issues: { 5: { ...entry, verdict: 'keep' } } };
    const result = plan([issue(5)], { stored: extra });
    expect(result.changed).toBe(false);
    expect(result.state.issues['5']).toEqual(extra.issues['5']);
  });

  it('reports no change for no issues and no stored state', () => {
    const result = plan([]);
    expect(result).toMatchObject({ fixes: [], changed: false, count: 0 });
  });
});

describe('planUpkeep collaborators', () => {
  const closed = { number: 2, state: 'CLOSED' };

  it.each(
    /** @type {[string, import('./upkeep.mjs').UpkeepIssue[], import('./upkeep.mjs').UpkeepState | null][]} */ ([
      ['stale-park', [issue(5, { labels: ['paused'] }), issue(6, { labels: ['paused'] })], null],
      ['scope', [issue(5, { scope: 'edited' }), issue(6, { scope: 'edited' })], plan([issue(5), issue(6)]).state],
      ['new', [issue(1), issue(5), issue(6)], plan([issue(1)]).state],
      ['closed-parent', [issue(5, { parent: closed }), issue(6, { parent: closed })], null],
      ['cycle', [issue(5, { blockedBy: [6] }), issue(6, { blockedBy: [5] })], null],
    ]),
  )('stores no %s finding for an issue outside the collaborators and keeps it for one inside', (rule, issues, stored) => {
    const result = plan(issues, { stored, collaborators: [1, 6] });
    expect(result.state.issues['5']?.key).toBe(keysOf(issues).get(5));
    expect(result.state.issues['5']?.findings).toEqual([]);
    expect(result.state.issues['6']?.findings.map((finding) => finding.rule)).toEqual([rule]);
    expect(upkeepLines(result.state).filter((line) => line.startsWith('#5 '))).toEqual([]);
    expect(upkeepBatch(result.state)).toEqual({ 6: keysOf(issues).get(6) });
  });

  it('drops the stored findings of an issue outside the collaborators on an unchanged key', () => {
    const issues = [issue(5, { labels: ['paused'] }), issue(6, { labels: ['paused'] })];
    const stored = plan(issues).state;
    const result = plan(issues, { stored, collaborators: [6] });
    expect(result.changed).toBe(true);
    expect(result.count).toBe(0);
    expect(result.state.issues['5']).toEqual({ ...stored.issues['5'], findings: [] });
    expect(result.state.issues['6']).toEqual(stored.issues['6']);
  });

  it('reports no change once the stored entry holds no finding and keeps its judged field', () => {
    const issues = [issue(5, { labels: ['paused'] })];
    const entry = /** @type {import('./upkeep.mjs').UpkeepEntry} */ (plan(issues).state.issues['5']);
    const stored = { at: time, issues: { 5: { ...entry, judged: 'any' } } };
    const first = plan(issues, { stored, collaborators: [] });
    expect(first.state.issues['5']).toEqual({ ...entry, findings: [], judged: 'any' });
    const second = plan(issues, { stored: first.state, collaborators: [] });
    expect(second.changed).toBe(false);
    expect(second.state.issues['5']).toEqual(first.state.issues['5']);
  });

  it('leaves no issue out without the input', () => {
    const issues = [issue(5, { labels: ['paused'] }), issue(6, { parent: closed })];
    const result = plan(issues);
    expect(result).toEqual(plan(issues, { collaborators: [5, 6] }));
    expect(upkeepLines(result.state)).toEqual(['#5 stale-park label paused, no open blocker', '#6 closed-parent parent #2 closed']);
  });
});

describe('judged entries', () => {
  it('keeps judged on an unchanged key', () => {
    const issues = [issue(5)];
    const entry = /** @type {import('./upkeep.mjs').UpkeepEntry} */ (plan(issues).state.issues['5']);
    const stored = { at: time, issues: { 5: { ...entry, judged: 'any' } } };
    const result = plan(issues, { stored });
    expect(result.changed).toBe(false);
    expect(result.state.issues['5']?.judged).toBe('any');
  });

  it('carries judged when it equals the new key', () => {
    const next = /** @type {string} */ (plan([issue(5, { labels: ['x'] })]).state.issues['5']?.key);
    const entry = /** @type {import('./upkeep.mjs').UpkeepEntry} */ (plan([issue(5)]).state.issues['5']);
    const stored = { at: time, issues: { 5: { ...entry, judged: next } } };
    const result = plan([issue(5, { labels: ['x'] })], { stored });
    expect(result.state.issues['5']?.judged).toBe(next);
  });

  it('drops judged when it differs from the new key', () => {
    const entry = /** @type {import('./upkeep.mjs').UpkeepEntry} */ (plan([issue(5)]).state.issues['5']);
    const stored = { at: time, issues: { 5: { ...entry, judged: 'other' } } };
    const result = plan([issue(5, { labels: ['x'] })], { stored });
    expect(result.state.issues['5']).not.toHaveProperty('judged');
  });

  it('skips a judged entry in the lines', () => {
    const findings = [{ rule: 'cycle', evidence: 'cycle #3 #4' }];
    const state = {
      at: time,
      issues: { 3: { key: 'k', scope: 's', findings, judged: 'k' }, 4: { key: 'k', scope: 's', findings } },
    };
    expect(upkeepLines(state)).toEqual(['#4 cycle cycle #3 #4']);
  });
});

describe('keysOf', () => {
  it('equals the stored keys of planUpkeep', () => {
    const issues = [
      issue(3, { blockedBy: [4], labels: ['paused'] }),
      issue(4, { blockedBy: [3] }),
      issue(5, { body: '## Depends on\n- #3\n', parent: { number: 2, state: 'CLOSED' } }),
    ];
    const keys = keysOf(issues);
    const stored = plan(issues).state.issues;
    expect([...keys.keys()]).toEqual([3, 4, 5]);
    for (const [number, key] of keys) expect(stored[String(number)]?.key).toBe(key);
  });
});

describe('closesCycle', () => {
  it('is true for a direct cycle', () => {
    expect(closesCycle([issue(3), issue(4, { blockedBy: [3] })], 3, 4)).toBe(true);
  });

  it('is true for a cycle of three issues', () => {
    const issues = [issue(3), issue(4, { blockedBy: [3] }), issue(5, { blockedBy: [4] })];
    expect(closesCycle(issues, 3, 5)).toBe(true);
  });

  it('is true when the item of the body closes the cycle', () => {
    const issues = [issue(3), issue(4, { body: '## Depends on\n- #3\n' })];
    expect(closesCycle(issues, 3, 4)).toBe(true);
  });

  it('is false for a closed blocker', () => {
    expect(closesCycle([issue(3)], 3, 9)).toBe(false);
  });

  it('is false for a chain with no cycle', () => {
    const issues = [issue(3, { blockedBy: [4] }), issue(4, { blockedBy: [5] }), issue(5)];
    expect(closesCycle(issues, 3, 5)).toBe(false);
    expect(closesCycle(issues, 5, 3)).toBe(true);
  });
});

describe('verdictList', () => {
  const good = { verdicts: [{ issue: 5, action: 'park', evidence: 'text' }] };

  it('accepts each action', () => {
    const verdicts = [
      { issue: 5, action: 'link', blocker: 9, evidence: 'quote' },
      { issue: 5, action: 'park', evidence: 'text' },
      { issue: 6, action: 'unpark', evidence: 'text' },
      { issue: 6, action: 'keep', evidence: 'text' },
    ];
    expect(verdictList({ verdicts }, [5, 6])).toEqual(verdicts);
  });

  it('accepts an empty verdicts list', () => {
    expect(verdictList({ verdicts: [] }, [5])).toEqual([]);
  });

  it.each([
    ['null', null],
    ['no verdicts', {}],
    ['verdicts that are no list', { verdicts: {} }],
    ['an unlisted issue', { ...good, verdicts: [{ issue: 7, action: 'keep', evidence: 'text' }] }],
    ['an unknown action', { ...good, verdicts: [{ issue: 5, action: 'close', evidence: 'text' }] }],
    ['the retired wait action', { ...good, verdicts: [{ issue: 5, action: 'wait', evidence: 'text' }] }],
    ['a link with no blocker', { ...good, verdicts: [{ issue: 5, action: 'link', evidence: 'text' }] }],
    ['a blocker on a keep', { ...good, verdicts: [{ issue: 5, action: 'keep', blocker: 9, evidence: 'text' }] }],
    ['an empty evidence', { ...good, verdicts: [{ issue: 5, action: 'keep', evidence: ' ' }] }],
    ['a line break', { ...good, verdicts: [{ issue: 5, action: 'keep', evidence: 'a\nb' }] }],
  ])('rejects %s', (_name, input) => {
    expect(() => verdictList(input, [5, 6])).toThrow(VERDICT_SHAPE);
  });

  it('names park and unpark in the shape', () => {
    expect(VERDICT_SHAPE).toContain('"link" | "park" | "unpark" | "keep"');
  });
});

describe('fixComment and upkeepLines', () => {
  it('builds the comment from the rule and the evidence', () => {
    expect(upkeepComment('park', 'text')).toBe('Upkeep: park. text');
  });

  it('holds the fixed comment text of park and unpark', () => {
    expect(PARK_COMMENT).toBe('The issue waits on work that has no issue yet.');
    expect(UNPARK_COMMENT).toBe('The reason for the wait is gone.');
  });

  it('starts the comment with the prefix', () => {
    expect(UPKEEP_PREFIX).toBe('Upkeep: ');
    expect(fixComment(10)).toBe('Upkeep: link. Depends on #10 has no native link.');
    expect(fixComment(10).startsWith(UPKEEP_PREFIX)).toBe(true);
  });

  it('prints a line per finding in issue order', () => {
    const state = {
      at: time,
      issues: {
        12: { key: 'k', scope: 's', findings: [{ rule: 'stale-park', evidence: 'label paused, no open blocker' }] },
        4: {
          key: 'k',
          scope: 's',
          findings: [
            { rule: 'scope', evidence: 'scope changed' },
            { rule: 'closed-parent', evidence: 'parent #2 closed' },
          ],
        },
        9: { key: 'k', scope: 's', findings: [] },
      },
    };
    expect(upkeepLines(state)).toEqual([
      '#4 scope scope changed',
      '#4 closed-parent parent #2 closed',
      '#12 stale-park label paused, no open blocker',
    ]);
  });

  it('prints nothing for an empty state', () => {
    expect(upkeepLines({ at: time, issues: {} })).toEqual([]);
  });

  it('holds the key of each entry that prints a line', () => {
    const state = {
      at: time,
      issues: {
        12: { key: 'k12', scope: 's', findings: [{ rule: 'stale-park', evidence: 'label paused, no open blocker' }] },
        4: { key: 'k4', scope: 's', findings: [{ rule: 'scope', evidence: 'scope changed' }] },
        5: { key: 'k5', scope: 's', findings: [{ rule: 'scope', evidence: 'scope changed' }], judged: 'k5' },
        9: { key: 'k9', scope: 's', findings: [] },
      },
    };
    expect(upkeepBatch(state)).toEqual({ 4: 'k4', 12: 'k12' });
    expect(upkeepLines(state).map((line) => line.split(' ')[0])).toEqual(['#4', '#12']);
  });
});
