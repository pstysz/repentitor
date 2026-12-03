import { createHash } from 'node:crypto';
import { stateOf, worktreePath } from './flow.mjs';
import { age, liveSession, RESUME_GRACE_MS, sessionsKnown } from './resume.mjs';

/** @typedef {import('./flow.mjs').Slot} Slot */
/** @typedef {import('./flow.mjs').TabRecord} TabRecord */
/** @typedef {ReturnType<import('./adapters/index.mjs').Sessions['list']>[number]} Session */
/** @typedef {{ emptyQueue?: boolean, stopAt?: string, redHead?: string, login?: string }} Notices */
/** @typedef {{ time: string, action: string, issue: number | null, reason: string, evidence: string }} LogEntry */
/** @typedef {{ number: number, title: string, labels: string[] }} QueueIssue */
/**
 * @typedef {{
 *   slots: Slot[],
 *   tabs: TabRecord[],
 *   stop: { at: string } | undefined,
 *   pause: import('./flow.mjs').Pause | undefined,
 *   sessions: Session[] | undefined,
 *   queue: QueueIssue[],
 *   closable: { argument: string, title: string }[],
 *   parents: { number: number, total: number, completed: number }[],
 *   runs: { headSha: string, status: string, conclusion: string }[],
 *   loginExpiresAt: string | undefined,
 *   notices: Notices,
 *   log: LogEntry[],
 *   ownId: string | undefined,
 *   mainRoot: string,
 *   labels: Record<number, string[]>,
 *   scopes: Record<number, { scope: string, labels: string[] }>,
 *   assigned: number[],
 *   trees: Record<string, string>,
 *   pick: PickKey | undefined,
 * }} TickState
 * @typedef {{ key: string, at: string }} PickKey
 * @typedef {{ lines: string[], marks: { issue: number, fields: Partial<Slot> }[], notices: Notices, log: LogEntry[], pick: PickKey | undefined }} TickPlan
 * @typedef {{
 *   time: string,
 *   now: number,
 *   stop: boolean,
 *   pause: import('./flow.mjs').Pause | undefined,
 *   stallMs: number,
 *   log: LogEntry[],
 *   marks: Map<number, Partial<Slot>>,
 *   respawns: string[],
 *   nudges: string[],
 *   asks: string[],
 *   pushes: string[],
 * }} Out
 */

const MINUTE = 60 * 1000;
export const WAIT_PUSH_MS = 10 * MINUTE;

/**
 * @param {LogEntry[]} log
 * @returns {LogEntry | undefined}
 */
function openBlock(log) {
  const index = log.findLastIndex((entry) => entry.action === 'block');
  if (index < 0 || log.slice(index + 1).some((entry) => entry.action === 'answer' && entry.issue === null)) return undefined;
  return log[index];
}

/**
 * @param {TabRecord} record
 * @param {Session[]} list
 * @param {string} mainRoot
 * @returns {Session | undefined}
 */
export function recordSession(record, list, mainRoot) {
  if (record.branch === undefined) return list.find((session) => session.name === record.name);
  return liveSession(record.sessionId, record.branch, worktreePath(mainRoot, record.branch), list);
}

/**
 * @param {TickState} state
 * @param {Session[]} list
 * @param {number} now
 * @returns {string[]}
 */
function closeTabLines({ tabs, slots, closable, mainRoot }, list, now) {
  const titles = closable.map((entry) => entry.title);
  return tabs.flatMap((record) => {
    const session = recordSession(record, list, mainRoot);
    if (session) {
      const done = record.milestone !== undefined ? !titles.includes(record.milestone) : !slots.some((slot) => slot.issue === record.issue);
      return done && session.status === 'idle' ? [`close-tab ${record.name} idle`] : [];
    }
    if (record.milestone !== undefined && now - Date.parse(record.at) < RESUME_GRACE_MS) return [];
    return [`close-tab ${record.name} gone`];
  });
}

/**
 * @param {Out} out
 * @param {number} issue
 * @param {Partial<Slot>} fields
 */
function mark(out, issue, fields) {
  out.marks.set(issue, { ...out.marks.get(issue), ...fields });
}

/**
 * @param {Out} out
 * @param {number} issue
 * @param {string} rule
 * @param {string} reason
 * @param {string} evidence
 */
function ask(out, issue, rule, reason, evidence) {
  out.asks.push(`ask ${issue} ${reason}`);
  out.log.push({ time: out.time, action: 'ask', issue, reason, evidence });
  mark(out, issue, { askedAt: out.time, askedFor: rule });
}

/**
 * @param {Out} out
 * @param {number | null} issue
 * @param {string} reason
 * @param {string} evidence
 */
function push(out, issue, reason, evidence) {
  out.pushes.push(`push ${reason}`);
  out.log.push({ time: out.time, action: 'push', issue, reason, evidence });
}

/**
 * @param {Slot} slot
 * @param {Out} out
 * @returns {string | undefined}
 */
function stillAsked(slot, out) {
  if (slot.askedAt === undefined) return undefined;
  if (slot.heartbeat === undefined || Date.parse(slot.heartbeat) <= Date.parse(slot.askedAt)) return slot.askedFor;
  mark(out, slot.issue, { askedAt: undefined, askedFor: undefined });
  return undefined;
}

/**
 * @param {Out} out
 * @param {number} issue
 * @returns {boolean}
 */
function held(out, issue) {
  return out.stop || (out.pause !== undefined && out.pause.allow !== issue);
}

/**
 * @param {Slot} slot
 * @param {boolean} asked
 * @param {Out} out
 */
function orphanRule(slot, asked, out) {
  const ranSince =
    slot.resumedAt !== undefined && slot.heartbeat !== undefined && Date.parse(slot.heartbeat) - Date.parse(slot.resumedAt) >= out.stallMs;
  if (ranSince && (slot.resumes ?? 0) > 0) mark(out, slot.issue, { resumes: 0 });
  const resumes = ranSince ? 0 : (slot.resumes ?? 0);
  if (resumes < 2) {
    if (!held(out, slot.issue)) out.respawns.push(`respawn ${slot.issue} orphan`);
  } else if (!asked) ask(out, slot.issue, 'orphan', `orphan after ${resumes} respawns`, `resumes ${resumes}`);
}

/**
 * @param {Slot} slot
 * @param {boolean} asked
 * @param {Out} out
 */
function stallRule(slot, asked, out) {
  const activity = Math.max(...[slot.heartbeat, slot.phaseAt, slot.claimedAt].flatMap((iso) => (iso === undefined ? [] : [Date.parse(iso)])));
  const idleFor = out.now - activity;
  if (slot.phase === 'merged' || idleFor <= out.stallMs) return;
  if (slot.terminal === undefined) {
    if (!asked) ask(out, slot.issue, 'stall', 'idle, no terminal to nudge', `idle ${age(idleFor)}`);
  } else if ((slot.nudges ?? 0) === 0) {
    if (!held(out, slot.issue)) out.nudges.push(`nudge ${slot.issue} idle ${age(idleFor)}`);
  } else if (!asked && slot.nudgedAt !== undefined && out.now - Date.parse(slot.nudgedAt) > out.stallMs) {
    ask(out, slot.issue, 'stall', 'idle after a nudge', `nudged at ${slot.nudgedAt}`);
  }
}

/**
 * @param {Slot} slot
 * @param {boolean} asked
 * @param {Out} out
 */
function busyRule(slot, asked, out) {
  if (asked || slot.heartbeat === undefined) return;
  const quiet = out.now - Date.parse(slot.heartbeat);
  if (quiet > out.stallMs) ask(out, slot.issue, 'busy', `busy, heartbeat ${age(quiet)} old`, `heartbeat ${slot.heartbeat}`);
}

/**
 * @param {Slot} slot
 * @param {boolean} waiting
 * @param {string} time
 * @returns {Partial<Slot> | undefined}
 */
export function waitStamp(slot, waiting, time) {
  if (waiting && slot.waitingSince === undefined) return { waitingSince: time };
  if (!waiting && slot.waitingSince !== undefined) return { waitingSince: undefined };
  return undefined;
}

/**
 * @param {Slot} slot
 * @param {boolean} waiting
 * @param {Out} out
 */
function waitRule(slot, waiting, out) {
  const stamp = waitStamp(slot, waiting, out.time);
  if (stamp !== undefined) mark(out, slot.issue, stamp);
  if (!waiting) return;
  const waitingSince = slot.waitingSince ?? out.time;
  const waited = out.now - Date.parse(waitingSince);
  const pushed = slot.pushedAt !== undefined && Date.parse(slot.pushedAt) >= Date.parse(waitingSince);
  if (waited < WAIT_PUSH_MS || pushed) return;
  push(out, slot.issue, `#${slot.issue} waiting ${age(waited)}`, `waitingSince ${waitingSince}`);
  mark(out, slot.issue, { pushedAt: out.time });
}

/**
 * @param {Slot} slot
 * @param {string} status
 * @param {Out} out
 */
function slotRules(slot, status, out) {
  const asked = stillAsked(slot, out);
  if (status === 'orphan') orphanRule(slot, asked === 'orphan', out);
  if (status === 'idle') stallRule(slot, asked === 'stall', out);
  if (status === 'busy') busyRule(slot, asked === 'busy', out);
  waitRule(slot, status === 'waiting', out);
}

/**
 * @param {TickState} state
 * @param {import('./config.mjs').FlowConfig} config
 * @param {{ busy: boolean, free: number, candidates: number }} counts
 * @param {Out} out
 * @returns {Notices}
 */
function flowPushes({ notices, stop, pause, runs, queue, loginExpiresAt }, config, { busy, free, candidates }, out) {
  const next = { ...notices };
  const run = runs.find((candidate) => candidate.status === 'completed');
  if (run?.conclusion === 'failure' && notices.redHead !== run.headSha) {
    push(out, null, `${config.checkWorkflow} failed at ${run.headSha}`, `head ${run.headSha}`);
    next.redHead = run.headSha;
  }
  if (stop && !busy && notices.stopAt !== stop.at) {
    push(out, null, 'stop finished, no slot session busy', `STOP at ${stop.at}`);
    next.stopAt = stop.at;
  }
  if (candidates > 0) delete next.emptyQueue;
  else if (!stop && !pause && free > 0 && !notices.emptyQueue) {
    push(out, null, `queue empty, ${free} free slots`, `queue ${queue.length} issues`);
    next.emptyQueue = true;
  }
  const warnMs = config.loginWarnHours * 60 * MINUTE;
  if (loginExpiresAt !== undefined && Date.parse(loginExpiresAt) - out.now <= warnMs && notices.login !== loginExpiresAt) {
    push(out, null, `login expires at ${loginExpiresAt}`, `loginExpiresAt ${loginExpiresAt}`);
    next.login = loginExpiresAt;
  }
  return next;
}

/**
 * @param {QueueIssue[]} queue
 * @param {Slot[]} slots
 * @param {import('./config.mjs').FlowConfig['labels']} labels
 * @returns {QueueIssue[]}
 */
function openQueue(queue, slots, labels) {
  const open = queue.filter(
    (issue) =>
      !slots.some((slot) => slot.issue === issue.number) && !issue.labels.some((label) => label === labels.needsOwner || label === labels.waiting),
  );
  const first = (/** @type {QueueIssue} */ issue) => issue.labels.includes(labels.priority);
  return [...open.filter(first), ...open.filter((issue) => !first(issue))];
}

/**
 * @param {string[]} labels
 * @returns {string}
 */
function bracket(labels) {
  return `[${labels.join(', ')}]`;
}

/**
 * @param {TickState} state
 * @param {Session[]} list
 * @returns {string[]}
 */
function workLines({ slots, tabs, labels, ownId, mainRoot }, list) {
  const own = (/** @type {Session} */ session) =>
    slots.some((slot) => liveSession(slot.sessionId, slot.branch, worktreePath(mainRoot, slot.branch), [session])) ||
    tabs.some((record) => recordSession(record, [session], mainRoot));
  return [
    ...slots.map((slot) => `work #${slot.issue} ${bracket(labels[slot.issue] ?? [])} ${slot.branch} ${worktreePath(mainRoot, slot.branch)}`),
    ...list
      .filter((session) => session.sessionId !== ownId && (session.cwd === mainRoot || session.cwd.startsWith(`${mainRoot}/`)) && !own(session))
      .map((session) => `work - ${session.cwd} ${session.name ?? '-'}`),
  ];
}

/**
 * @param {TickState} state
 * @param {QueueIssue[]} candidates
 * @param {string} priority
 * @param {string} time
 * @returns {{ lines: string[], pick: PickKey }}
 */
function keptLines({ slots, labels, scopes, assigned, trees, pause, pick, log }, candidates, priority, time) {
  const entry = (/** @type {number} */ number, /** @type {string[]} */ issueLabels) => ({
    number,
    scope: scopes[number]?.scope ?? null,
    priority: issueLabels.includes(priority),
  });
  const key = createHash('sha256')
    .update(
      JSON.stringify({
        candidates: candidates.map((issue) => entry(issue.number, issue.labels)),
        slots: slots.map((slot) => entry(slot.issue, labels[slot.issue] ?? [])),
        assigned: [...assigned].sort((a, b) => a - b).map((number) => entry(number, scopes[number]?.labels ?? [])),
        trees: Object.entries(trees).sort(([a], [b]) => a.localeCompare(b)),
        allow: pause?.allow,
      }),
    )
    .digest('hex');
  const candidate = (/** @type {QueueIssue} */ issue) => `candidate ${issue.number} ${bracket(issue.labels)} ${issue.title}`;
  if (pick?.key !== key) return { lines: candidates.map(candidate), pick: { key, at: time } };
  const since = Date.parse(pick.at);
  const lines = candidates.map((issue) => {
    const skip = log.findLast((logged) => logged.action === 'skip' && logged.issue === issue.number && Date.parse(logged.time) >= since);
    return skip ? `kept ${issue.number} ${skip.reason}` : candidate(issue);
  });
  return { lines, pick };
}

/**
 * @param {TickState} state
 * @param {import('./config.mjs').FlowConfig} config
 * @param {number} now
 * @returns {TickPlan}
 */
export function planTick(state, config, now) {
  const { slots, tabs, stop, pause, sessions, notices, ownId, mainRoot } = state;
  if (sessions === undefined || !sessionsKnown(sessions, ownId)) return { lines: ['unknown'], marks: [], notices, log: [], pick: state.pick };
  const time = new Date(now).toISOString();
  const block = openBlock(state.log);
  if (block) {
    const entry = { time, action: 'ask', issue: null, reason: `block ${block.reason}`, evidence: `block at ${block.time}` };
    return { lines: [`ask block ${block.reason}`], marks: [], notices, log: [entry], pick: state.pick };
  }
  /** @type {Out} */
  const out = {
    time,
    now,
    stop: stop !== undefined,
    pause,
    stallMs: config.stallMinutes * MINUTE,
    log: [],
    marks: new Map(),
    respawns: [],
    nudges: [],
    asks: [],
    pushes: [],
  };
  const states = slots.map((slot) => ({ slot, status: stateOf(slot, mainRoot, sessions, now) }));
  for (const { slot, status } of states) slotRules(slot, status, out);
  const free = config.slotCap - slots.length;
  const candidates =
    out.stop || free <= 0
      ? []
      : openQueue(state.queue, slots, config.labels)
          .filter((issue) => !held(out, issue.number))
          .slice(0, free + 2);
  const busy = states.some(({ status }) => status === 'busy');
  const next = flowPushes(state, config, { busy, free, candidates: candidates.length }, out);
  const wait = out.stop
    ? ['wait stop']
    : [...(pause ? [`wait pause ${pause.reason}`] : []), ...(free <= 0 ? [`wait full ${slots.length} of ${config.slotCap}`] : [])];
  const kept = keptLines(state, candidates, config.labels.priority, time);
  const milestones = out.stop || pause ? [] : state.closable.filter((entry) => !tabs.some((record) => record.name === `close-${entry.argument}`));
  const lines = [
    ...closeTabLines(state, sessions, now),
    ...out.respawns,
    ...out.nudges,
    ...out.asks,
    ...out.pushes,
    ...state.parents
      .filter((parent) => parent.completed === parent.total)
      .map((parent) => `close-parent ${parent.number} all ${parent.total} sub-issues closed`),
    ...milestones.map((entry) => `open-milestone ${entry.argument} ${entry.title}`),
    ...wait,
    ...kept.lines,
    ...workLines(state, sessions),
  ];
  return { lines, marks: [...out.marks].map(([issue, fields]) => ({ issue, fields })), notices: next, log: out.log, pick: kept.pick };
}
