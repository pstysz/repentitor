import { createHash } from 'node:crypto';

export const UPKEEP_PREFIX = 'Upkeep: ';
export const PARK_COMMENT = 'The issue waits on work that has no issue yet.';
export const UNPARK_COMMENT = 'The reason for the wait is gone.';
export const VERDICT_SHAPE =
  'The verdict file is { "verdicts": [ { "issue": <N> of the flow upkeep lines, "action": "link" | "park" | "unpark" | "keep", "blocker": <M> for link only, "evidence": "<one line>" } ] }.';
const ACTIONS = ['link', 'park', 'unpark', 'keep'];

/** @typedef {{ number: number, state: string }} UpkeepParent */
/** @typedef {{ number: number, scope: string, labels: string[], body: string, parent: UpkeepParent | null, blockedBy: number[] }} UpkeepIssue */
/** @typedef {{ rule: string, evidence: string }} UpkeepFinding */
/** @typedef {{ key: string, scope: string, findings: UpkeepFinding[], judged?: string }} UpkeepEntry */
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
  return upkeepComment('link', `Depends on #${blocker} has no native link.`);
}

/**
 * @param {string} rule
 * @param {string} evidence
 * @returns {string}
 */
export function upkeepComment(rule, evidence) {
  return `${UPKEEP_PREFIX}${rule}. ${evidence}`;
}

/**
 * @param {UpkeepState} state
 * @returns {[string, UpkeepEntry][]}
 */
function unjudged(state) {
  return Object.entries(state.issues)
    .filter(([, entry]) => entry.judged === undefined && entry.findings.length > 0)
    .sort(([a], [b]) => Number(a) - Number(b));
}

/**
 * @param {UpkeepState} state
 * @returns {string[]}
 */
export function upkeepLines(state) {
  return unjudged(state).flatMap(([number, entry]) => entry.findings.map(({ rule, evidence }) => `#${number} ${rule} ${evidence}`));
}

/**
 * @param {UpkeepState} state
 * @returns {Record<string, string>}
 */
export function upkeepBatch(state) {
  return Object.fromEntries(unjudged(state).map(([number, entry]) => [number, entry.key]));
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
 * @param {UpkeepIssue[]} issues
 * @returns {Map<number, string>}
 */
export function keysOf(issues) {
  const all = records(issues);
  const cycle = cycleOf(all);
  return new Map(all.map((record) => [record.issue.number, keyOf(record, cycle(record.issue.number))]));
}

/**
 * @param {UpkeepIssue[]} issues
 * @param {number} number
 * @param {number} blocker
 * @returns {boolean}
 */
export function closesCycle(issues, number, blocker) {
  if (!issues.some((issue) => issue.number === blocker)) return false;
  const all = records(issues).map((record) =>
    record.issue.number === number ? { ...record, union: [...new Set([...record.union, blocker])] } : record,
  );
  return cycleOf(all)(number)?.includes(blocker) ?? false;
}

/**
 * @param {unknown} value
 * @returns {value is number}
 */
function isNumber(value) {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

/**
 * @param {unknown} input
 * @param {number[]} issues
 * @returns {{ issue: number, action: string, blocker?: number, evidence: string }[]}
 */
export function verdictList(input, issues) {
  const { verdicts } = /** @type {{ verdicts?: unknown }} */ (input ?? {});
  if (!Array.isArray(verdicts)) throw new Error(VERDICT_SHAPE);
  for (const verdict of verdicts) {
    const { issue, action, blocker, evidence } = /** @type {Record<string, unknown>} */ (verdict ?? {});
    const valid =
      isNumber(issue) &&
      issues.includes(issue) &&
      typeof action === 'string' &&
      ACTIONS.includes(action) &&
      (action === 'link' ? isNumber(blocker) : blocker === undefined) &&
      typeof evidence === 'string' &&
      evidence.trim() !== '' &&
      !/[\r\n]/.test(evidence);
    if (!valid) throw new Error(VERDICT_SHAPE);
  }
  return verdicts;
}

/**
 * @param {UpkeepRecord} record
 * @param {UpkeepEntry | undefined} old
 * @param {string} parkedLabel
 * @param {number[] | null} cycle
 * @param {boolean} seeded
 * @returns {UpkeepFinding[]}
 */
function findingsOf({ issue, union }, old, parkedLabel, cycle, seeded) {
  /** @type {UpkeepFinding[]} */
  const findings = [];
  if (issue.labels.includes(parkedLabel) && union.length === 0) {
    findings.push({ rule: 'stale-park', evidence: `label ${parkedLabel}, no open blocker` });
  }
  if (old && old.scope !== issue.scope) findings.push({ rule: 'scope', evidence: 'scope changed' });
  if (seeded && !old) findings.push({ rule: 'new', evidence: 'no stored entry' });
  if (issue.parent?.state === 'CLOSED') findings.push({ rule: 'closed-parent', evidence: `parent #${issue.parent.number} closed` });
  if (cycle) findings.push({ rule: 'cycle', evidence: `cycle ${cycle.map((member) => `#${member}`).join(' ')}` });
  return findings;
}

/**
 * @param {UpkeepEntry} entry
 * @param {number} number
 * @param {number[] | undefined} collaborators
 * @returns {UpkeepEntry}
 */
function storedEntry(entry, number, collaborators) {
  return (collaborators?.includes(number) ?? true) ? entry : { ...entry, findings: [] };
}

/**
 * @param {{ issues: UpkeepIssue[], slotted: number[], stored: UpkeepState | null, parkedLabel: string, time: string, collaborators?: number[] }} input
 * @returns {{ fixes: UpkeepFix[], state: UpkeepState, changed: boolean, count: number }}
 */
export function planUpkeep({ issues, slotted, stored, parkedLabel, time, collaborators }) {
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
      next[String(issue.number)] = storedEntry(old, issue.number, collaborators);
      continue;
    }
    count += 1;
    for (const blocker of items) {
      if (!issue.blockedBy.includes(blocker) && !members?.includes(blocker)) fixes.push({ issue: issue.number, blocker });
    }
    const entry = {
      key,
      scope: issue.scope,
      findings: findingsOf(record, old, parkedLabel, members, stored !== null),
      ...(old?.judged === key ? { judged: key } : {}),
    };
    next[String(issue.number)] = storedEntry(entry, issue.number, collaborators);
  }
  return { fixes, state: { at: time, issues: next }, changed: JSON.stringify(next) !== JSON.stringify(before), count };
}
