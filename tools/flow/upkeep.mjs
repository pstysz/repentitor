import { createHash } from 'node:crypto';

export const UPKEEP_PREFIX = 'Upkeep: ';

/** @typedef {{ number: number, state: string }} UpkeepParent */
/** @typedef {{ number: number, scope: string, labels: string[], body: string, parent: UpkeepParent | null, blockedBy: number[] }} UpkeepIssue */
/** @typedef {{ rule: string, evidence: string }} UpkeepFinding */
/** @typedef {{ key: string, scope: string, findings: UpkeepFinding[] }} UpkeepEntry */
/** @typedef {{ at: string, issues: Record<string, UpkeepEntry> }} UpkeepState */
/** @typedef {{ issue: number, blocker: number }} UpkeepFix */
/** @typedef {{ issue: UpkeepIssue, items: number[], union: number[] }} UpkeepRecord */

/**
 * @param {string} body
 * @param {Set<number>} open
 * @returns {number[]}
 */
export function dependsOn(body, open) {
  const found = new Set();
  let inSection = false;
  for (const line of body.split('\n')) {
    if (/^#{1,6}\s/.test(line)) {
      inSection = /^#{2,3} Depends on\s*$/.test(line);
      continue;
    }
    const match = inSection ? /^- #(\d+)/.exec(line) : null;
    if (match && open.has(Number(match[1]))) found.add(Number(match[1]));
  }
  return [...found].sort((a, b) => a - b);
}

/**
 * @param {number} blocker
 * @returns {string}
 */
export function fixComment(blocker) {
  return `${UPKEEP_PREFIX}link. Depends on #${blocker} has no native link.`;
}

/**
 * @param {UpkeepState} state
 * @returns {string[]}
 */
export function upkeepLines(state) {
  return Object.entries(state.issues)
    .sort(([a], [b]) => Number(a) - Number(b))
    .flatMap(([number, entry]) => entry.findings.map(({ rule, evidence }) => `#${number} ${rule} ${evidence}`));
}

/**
 * @param {UpkeepIssue[]} issues
 * @returns {UpkeepRecord[]}
 */
function records(issues) {
  const open = new Set(issues.map(({ number }) => number));
  return issues.map((issue) => {
    const items = dependsOn(issue.body, open).filter((number) => number !== issue.number);
    const union = new Set([...issue.blockedBy.filter((number) => open.has(number) && number !== issue.number), ...items]);
    return { issue, items, union: [...union].sort((a, b) => a - b) };
  });
}

/**
 * @param {UpkeepRecord[]} all
 * @returns {(number: number) => number[] | null}
 */
function cycleOf(all) {
  const deps = new Map(all.map(({ issue, union }) => [issue.number, union]));
  /** @type {Map<number, Set<number>>} */
  const reached = new Map();
  /**
   * @param {number} start
   * @returns {Set<number>}
   */
  const reach = (start) => {
    const cached = reached.get(start);
    if (cached) return cached;
    const seen = new Set();
    const pending = [.../** @type {number[]} */ (deps.get(start))];
    for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
      if (seen.has(next)) continue;
      seen.add(next);
      pending.push(.../** @type {number[]} */ (deps.get(next)));
    }
    reached.set(start, seen);
    return seen;
  };
  return (number) => {
    const forward = reach(number);
    if (!forward.has(number)) return null;
    return [...forward].filter((member) => reach(member).has(number)).sort((a, b) => a - b);
  };
}

/**
 * @param {UpkeepRecord} record
 * @param {number[] | null} cycle
 * @returns {string}
 */
function keyOf({ issue, union }, cycle) {
  const parent = issue.parent ? [issue.parent.number, issue.parent.state] : null;
  return createHash('sha256')
    .update(JSON.stringify([[...issue.labels].sort(), union, parent, issue.scope, cycle]))
    .digest('hex');
}

/**
 * @param {UpkeepRecord} record
 * @param {UpkeepEntry | undefined} old
 * @param {string} waitingLabel
 * @param {number[] | null} cycle
 * @returns {UpkeepFinding[]}
 */
function findingsOf({ issue, union }, old, waitingLabel, cycle) {
  /** @type {UpkeepFinding[]} */
  const findings = [];
  if (issue.labels.includes(waitingLabel) && union.length === 0) {
    findings.push({ rule: 'stale-wait', evidence: `label ${waitingLabel}, no open blocker` });
  }
  if (old && old.scope !== issue.scope) findings.push({ rule: 'scope', evidence: 'scope changed' });
  if (issue.parent?.state === 'CLOSED') findings.push({ rule: 'closed-parent', evidence: `parent #${issue.parent.number} closed` });
  if (cycle) findings.push({ rule: 'cycle', evidence: `cycle ${cycle.map((member) => `#${member}`).join(' ')}` });
  return findings;
}

/**
 * @param {{ issues: UpkeepIssue[], slotted: number[], stored: UpkeepState | null, waitingLabel: string, time: string }} input
 * @returns {{ fixes: UpkeepFix[], state: UpkeepState, changed: boolean, count: number }}
 */
export function planUpkeep({ issues, slotted, stored, waitingLabel, time }) {
  const all = records(issues);
  const cycle = cycleOf(all);
  const before = stored?.issues ?? {};
  /** @type {UpkeepFix[]} */
  const fixes = [];
  /** @type {Record<string, UpkeepEntry>} */
  const next = {};
  let count = 0;
  for (const record of all) {
    const { issue, items } = record;
    if (slotted.includes(issue.number)) continue;
    const members = cycle(issue.number);
    const key = keyOf(record, members);
    const old = before[String(issue.number)];
    if (old?.key === key) {
      next[String(issue.number)] = old;
      continue;
    }
    count += 1;
    for (const blocker of items) {
      if (!issue.blockedBy.includes(blocker) && !members?.includes(blocker)) fixes.push({ issue: issue.number, blocker });
    }
    next[String(issue.number)] = { key, scope: issue.scope, findings: findingsOf(record, old, waitingLabel, members) };
  }
  return { fixes, state: { at: time, issues: next }, changed: JSON.stringify(next) !== JSON.stringify(before), count };
}
