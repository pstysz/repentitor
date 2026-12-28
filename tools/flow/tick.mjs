import { createHash } from 'node:crypto';
import { calendarDay, stateOf, worktreePath } from './flow.mjs';
import { pickGroups } from './groups.mjs';
import { age, liveSession, RESUME_GRACE_MS, sessionsKnown } from './resume.mjs';

/** @typedef {import('./flow.mjs').Slot} Slot */
/** @typedef {import('./flow.mjs').WaitRecord} WaitRecord */
/** @typedef {import('./flow.mjs').TabRecord} TabRecord */
/** @typedef {ReturnType<import('./adapters/index.mjs').Sessions['list']>[number]} Session */
/** @typedef {import('./flow.mjs').Hold} Hold */
/** @typedef {{ id: number, attempt: number, createdAt: string, workflowName: string }} DeployFailure */
/** @typedef {{ proposal?: string, stopAt?: string, login?: string, hold?: { at: string, pushed: number[], idleAt?: string | undefined }, lost?: Record<string, string>, ownerQueue?: Record<string, string>, ownerDigest?: string, runs?: Record<string, Record<string, string>>, deployFailures?: Record<string, DeployFailure> }} Notices */
/** @typedef {{ time: string, action: string, issue: number | null, reason: string, evidence: string }} LogEntry */
/** @typedef {{ number: number, title: string, labels: string[] }} QueueIssue */
/** @typedef {QueueIssue & { tag?: string }} Candidate */
/** @typedef {{ number: number, reason: string }} Skip */
/** @typedef {import('./groups.mjs').GroupEntry} GroupEntry */
/**
 * @typedef {{
 *   slots: Slot[],
 *   waits?: WaitRecord[],
 *   tabs: TabRecord[],
 *   stop: { at: string } | undefined,
 *   pause: import('./flow.mjs').Pause | undefined,
 *   sessions: Session[] | undefined,
 *   queue: QueueIssue[],
 *   closable: { argument: string, title: string }[],
 *   planning: { step: string, milestone: string }[],
 *   parents: { number: number, title?: string, total: number, completed: number, subIssues?: { number: number, title: string, state: string }[] }[],
 *   loginExpiresAt: string | undefined,
 *   notices: Notices,
 *   log: LogEntry[],
 *   ownId: string | undefined,
 *   mainRoot: string,
 *   labels: Record<number, string[]>,
 *   scopes: Record<number, { title?: string, scope: string, labels: string[], group?: { key: string, name: string }, blockedBy?: number[] }>,
 *   groups: Record<string, GroupEntry>,
 *   assigned: number[],
 *   trees: Record<string, string>,
 *   claims: { issue: number, branch: string, path: string }[],
 *   pick: PickKey | undefined,
 *   hold: Hold | undefined,
 *   blocked: number[],
 *   queued: number[],
 *   queueProblems: Record<number, string>,
 *   skipped: { number: number, title: string, cause: string }[],
 *   pullRequests: import('./adapters/index.mjs').PullRequest[],
 *   deploy: DeployReads | undefined,
 * }} TickState
 * @typedef {{ key: string, at: string, parts?: Record<string, string | Record<string, string>> }} PickKey
 * @typedef {{ issue: number, title: string | null, reason: null, rules: string[] } | { issue: null, title: null, reason: string, skipped?: { issue: number, title: string, cause: string }[] }} NextPick
 * @typedef {{ issue: number, title: string, blocks: number[] }} OwnerBlocker
 * @typedef {{ issue: number, title: string }} Approval
 * @typedef {{ issue: number, title: string }} ParkedIssue
 * @typedef {{ runs: import('./adapters/index.mjs').WorkflowRun[], fresh: Record<string, Record<string, string>>, recheck: Record<number, { attempt: number, jobs: Record<string, string> }> }} DeployReads
 * @typedef {{ kind: 'deploy' | 'approval' | 'question' | 'action' | 'pr', key: string, number: number | null, since: string, blocks: number, action: string }} OwnerEntry
 * @typedef {{ number: number, title: string, checks: string[] }} FailedPull
 * @typedef {{ lines: string[], marks: { issue: number, fields: Partial<Slot> }[], notices: Notices, log: LogEntry[], pick: PickKey | undefined, lift: boolean, dequeue: number[], waitDrops: number[], groups: Record<string, GroupEntry> | undefined, next?: NextPick, owner?: OwnerBlocker[], approvals?: Approval[], parked?: ParkedIssue[], ownerQueue?: OwnerEntry[], failedPulls?: FailedPull[] }} TickPlan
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
 *   questions: string[],
 *   pushes: string[],
 *   proposals: string[],
 * }} Out
 */

export const ORCHESTRATOR = 'flow-orchestrator';
const MINUTE = 60 * 1000;
const PUSH_LIMIT = 200;
const CI_WAIT_STALLS = 2;

/**
 * @param {LogEntry[]} log
 * @returns {LogEntry | undefined}
 */
export function openBlock(log) {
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
 * @returns {number}
 */
function lastActivity(slot) {
  return Math.max(...[slot.heartbeat, slot.phaseAt, slot.claimedAt].flatMap((iso) => (iso === undefined ? [] : [Date.parse(iso)])));
}

/**
 * @param {Slot} slot
 * @returns {number}
 */
function lastBeat(slot) {
  return Math.max(...[slot.heartbeat, slot.phaseAt].flatMap((iso) => (iso === undefined ? [] : [Date.parse(iso)])));
}

/**
 * @param {Slot} slot
 * @param {string} status
 * @param {number} stallMs
 * @param {number} now
 * @returns {string | undefined}
 */
export function stalledSince(slot, status, stallMs, now) {
  if (slot.question !== undefined) return undefined;
  if (status === 'idle') {
    if (slot.phase === 'merged') return undefined;
    const activity = lastActivity(slot);
    if (now - activity <= stallMs) return undefined;
    return new Date(Number.isFinite(activity) ? activity + stallMs : now).toISOString();
  }
  if (!(status === 'busy' || status === 'waiting') || slot.heartbeat === undefined) return undefined;
  const beat = lastBeat(slot);
  const limit = status === 'busy' && slot.phase === 'pr-open' ? CI_WAIT_STALLS * stallMs : stallMs;
  return now - beat > limit ? new Date(beat + limit).toISOString() : undefined;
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
  if (stalledSince(slot, 'idle', out.stallMs, out.now) === undefined) return;
  const idleFor = out.now - lastActivity(slot);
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
 * @param {string} status
 * @param {boolean} asked
 * @param {Out} out
 */
function heartbeatRule(slot, status, asked, out) {
  if (asked || slot.heartbeat === undefined || stalledSince(slot, status, out.stallMs, out.now) === undefined) return;
  const quiet = out.now - Date.parse(slot.heartbeat);
  const phase = slot.phaseAt === undefined ? '' : `, phaseAt ${slot.phaseAt}`;
  ask(out, slot.issue, status, `${status}, heartbeat ${age(quiet)} old`, `heartbeat ${slot.heartbeat}${phase}`);
}

/**
 * @param {Slot} slot
 * @param {Out} out
 */
function questionRule(slot, out) {
  if (slot.question === undefined) return;
  if (slot.questionAskedAt !== undefined && out.now - Date.parse(slot.questionAskedAt) <= out.stallMs) return;
  out.questions.push(`question ${slot.issue}`);
  mark(out, slot.issue, { questionAskedAt: out.time });
}

/**
 * @param {Pick<TickState, 'slots' | 'sessions' | 'stop' | 'log' | 'ownId' | 'mainRoot'>} state
 * @param {import('./config.mjs').FlowConfig} config
 * @param {number} now
 * @returns {{ issue: number, questionAt: string }[]}
 */
export function dueWaits({ slots, sessions, stop, log, ownId, mainRoot }, config, now) {
  if (stop !== undefined || sessions === undefined || !sessionsKnown(sessions, ownId) || openBlock(log) !== undefined) return [];
  return slots.flatMap((slot) => {
    const { issue, question, questionAt, questionAskedAt } = slot;
    if (question === undefined || questionAt === undefined || questionAskedAt === undefined) return [];
    if (now - Date.parse(questionAt) <= config.ownerWaitMinutes * MINUTE) return [];
    const status = stateOf(slot, mainRoot, sessions, now);
    return status === 'idle' || status === 'orphan' ? [{ issue, questionAt }] : [];
  });
}

/**
 * @param {TickState} state
 * @param {Out} out
 * @returns {{ waitDrops: number[], waits: WaitRecord[] }}
 */
function waitRules({ waits = [], scopes, slots }, out) {
  const dropped = (/** @type {WaitRecord} */ wait) => scopes[wait.issue] === undefined || slots.some((slot) => slot.issue === wait.issue);
  const kept = waits.filter((wait) => !dropped(wait));
  for (const wait of unanswered(kept)) questionRule(wait, out);
  return { waitDrops: waits.filter(dropped).map((wait) => wait.issue), waits: kept };
}

/**
 * @param {TickState} state
 * @param {WaitRecord[]} waits
 * @param {Session[]} list
 * @param {number} free
 * @param {Out} out
 * @returns {Candidate[]}
 */
function answeredResumes({ trees, scopes, mainRoot }, waits, list, free, out) {
  return waits
    .filter(
      (wait) =>
        wait.answer !== undefined &&
        (trees[worktreePath(mainRoot, wait.branch)] ?? '-') !== '-' &&
        !liveSession(wait.sessionId, wait.branch, worktreePath(mainRoot, wait.branch), list) &&
        !held(out, wait.issue),
    )
    .sort((a, b) => Date.parse(a.answerAt ?? '') - Date.parse(b.answerAt ?? '') || a.issue - b.issue)
    .slice(0, Math.max(0, free))
    .map((wait) => ({ number: wait.issue, title: scopes[wait.issue]?.title ?? '', labels: scopes[wait.issue]?.labels ?? [] }));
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
  if ((status === 'busy' || status === 'waiting') && slot.question === undefined) heartbeatRule(slot, status, asked === status, out);
  questionRule(slot, out);
}

/**
 * @param {TickState} state
 * @param {import('./config.mjs').FlowConfig} config
 * @param {{ busy: boolean, free: number, ready: number, skips: Skip[] }} counts
 * @param {Out} out
 * @returns {Notices}
 */
function flowPushes({ notices, stop, pause, hold, queue, loginExpiresAt, log, slots }, config, { busy, free, ready, skips }, out) {
  const next = { ...notices };
  if (stop && !busy && notices.stopAt !== stop.at) {
    push(out, null, 'stop finished, no slot session busy', `STOP at ${stop.at}`);
    next.stopAt = stop.at;
  }
  Reflect.deleteProperty(next, 'emptyQueue');
  const spell = notices.proposal;
  const unanswered = () => {
    if (spell === undefined) return true;
    const since = Date.parse(spell);
    if (log.some((entry) => (entry.action === 'proposal' || entry.action === 'propose-refused') && Date.parse(entry.time) >= since)) return false;
    const last = log.findLast((entry) => entry.action === 'propose');
    return last === undefined || out.now - Date.parse(last.time) > out.stallMs;
  };
  const claimed =
    spell !== undefined &&
    (slots.some((slot) => slot.claimedAt !== undefined && Date.parse(slot.claimedAt) >= Date.parse(spell)) ||
      log.some((entry) => (entry.action === 'start' || entry.action === 'resume-claim') && Date.parse(entry.time) >= Date.parse(spell)));
  if (ready > 0 || claimed) delete next.proposal;
  else if (!stop && !pause && !hold && free > 0 && unanswered()) {
    const reason = `${free} free slots${skips.map((skip) => ` | skipped #${skip.number} ${skip.reason}`).join('')}`;
    out.proposals.push(`propose ${reason}`);
    out.log.push({ time: out.time, action: 'propose', issue: null, reason, evidence: `queue ${queue.length} issues` });
    next.proposal = spell ?? out.time;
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
 * @param {number[]} queued
 * @returns {QueueIssue[]}
 */
function openQueue(queue, slots, labels, queued) {
  const open = queue.filter(
    (issue) =>
      !slots.some((slot) => slot.issue === issue.number) && !issue.labels.some((label) => label === labels.question || label === labels.parked),
  );
  const entries = queued.flatMap((number) => open.filter((issue) => issue.number === number));
  const rest = open.filter((issue) => !queued.includes(issue.number));
  const first = (/** @type {QueueIssue} */ issue) => issue.labels.includes(labels.priority);
  return [...entries, ...rest.filter(first), ...rest.filter((issue) => !first(issue))];
}

/**
 * @param {Slot} slot
 * @param {number[]} queued
 * @returns {boolean}
 */
function queuedSlot(slot, queued) {
  return slot.queued === true || queued.includes(slot.issue);
}

/**
 * @param {TickState} state
 * @param {import('./config.mjs').FlowConfig['labelCaps']} caps
 * @returns {Map<string, number>}
 */
function labelRoom({ slots, labels, waits = [], scopes }, caps = {}) {
  const count = (/** @type {string} */ label) =>
    slots.filter((slot) => (labels[slot.issue] ?? []).includes(label)).length +
    waits.filter((wait) => (scopes[wait.issue]?.labels ?? []).includes(label)).length;
  return new Map(Object.entries(caps).map(([label, cap]) => [label, cap - count(label)]));
}

/**
 * @template {QueueIssue} T
 * @param {Map<string, number>} room
 * @param {QueueIssue | undefined} allowed
 * @param {T[]} claims
 * @param {T[]} candidates
 * @param {(issue: QueueIssue) => boolean} [takes]
 * @returns {{ claims: T[], candidates: T[], capped: { number: number, title: string, cause: string }[] }}
 */
function labelCap(room, allowed, claims, candidates, takes = () => true) {
  const left = new Map(room);
  const take = (/** @type {QueueIssue} */ issue) => {
    for (const [label, rest] of left) if (issue.labels.includes(label)) left.set(label, rest - 1);
  };
  if (allowed !== undefined) take(allowed);
  /** @type {{ number: number, title: string, cause: string }[]} */
  const capped = [];
  const fits = (/** @type {QueueIssue} */ issue) => {
    if (issue.number === allowed?.number) return true;
    const full = [...left].find(([label, rest]) => rest <= 0 && issue.labels.includes(label));
    if (full === undefined) {
      if (takes(issue)) take(issue);
      return true;
    }
    capped.push({ number: issue.number, title: issue.title, cause: `cap ${full[0]}` });
    return false;
  };
  return { claims: claims.filter(fits), candidates: candidates.filter(fits), capped };
}

/**
 * @param {QueueIssue[]} queue
 * @param {TickState} state
 * @param {string} priority
 * @param {Hold | undefined} hold
 * @param {{ room: Map<string, number>, resumes: Candidate[], turn?: (issue: QueueIssue) => boolean }} cap
 * @returns {{ isFront: (issue: QueueIssue) => boolean, front: QueueIssue[], readyIssues: QueueIssue[], capped: ReturnType<typeof labelCap>['capped'] }}
 */
function cappedWalk(queue, { queued, pause }, priority, hold, { room, resumes, turn = () => true }) {
  const isFront = (/** @type {QueueIssue} */ issue) => queued.includes(issue.number) || issue.labels.includes(priority);
  const front = queue.filter(isFront).filter((issue) => hold === undefined || hold.issues.includes(issue.number) || pause?.allow === issue.number);
  const rest = queue.filter((issue) => !isFront(issue) && (hold === undefined || hold.issues.includes(issue.number)));
  const allowed = [...resumes, ...queue].find((issue) => issue.number === pause?.allow);
  const takes = (/** @type {QueueIssue} */ issue) => !rest.includes(issue) || turn(issue);
  const { candidates, capped } = labelCap(room, allowed, resumes, [...front, ...rest], takes);
  return {
    isFront,
    front: front.filter((issue) => candidates.includes(issue)),
    readyIssues: rest.filter((issue) => candidates.includes(issue)),
    capped,
  };
}

/**
 * @param {TickState} state
 * @param {Session[]} list
 * @param {import('./config.mjs').FlowConfig['labels']} labels
 * @param {number} free
 * @param {Map<string, number>} room
 * @param {Out} out
 * @returns {{ lost: Record<string, string>, resumes: Candidate[], capped: ReturnType<typeof labelCap>['capped'] }}
 */
function lostClaims({ claims, slots, waits = [], scopes, notices, hold }, list, labels, free, room, out) {
  /** @type {Record<string, string>} */
  const lost = {};
  /** @type {Candidate[]} */
  const due = [];
  const first = claims.filter((claim, index) => claims.findIndex((other) => other.issue === claim.issue) === index);
  for (const { issue, branch, path } of first.sort((a, b) => a.issue - b.issue)) {
    const scope = scopes[issue];
    if (
      slots.some((slot) => slot.issue === issue) ||
      waits.some((wait) => wait.issue === issue) ||
      liveSession(undefined, branch, path, list) ||
      scope?.labels.includes(labels.parked) ||
      (scope?.blockedBy ?? []).length > 0
    )
      continue;
    const firstSeen = notices.lost?.[issue] ?? out.time;
    lost[issue] = firstSeen;
    if (out.now - Date.parse(firstSeen) > out.stallMs && !held(out, issue) && (hold === undefined || hold.issues.includes(issue)))
      due.push({ number: issue, title: scope?.title ?? '', labels: scope?.labels ?? [] });
  }
  const asking = [...slots, ...unanswered(waits)].some((slot) => slot.resumedClaim === true && slot.question !== undefined);
  const owner = due.filter((claim) => claim.labels.includes(labels.question));
  const allowed = asking ? [] : owner.slice(0, 1);
  const asked = due.filter((claim) => !owner.includes(claim) || allowed.includes(claim));
  const cap = labelCap(
    room,
    asked.find((claim) => claim.number === out.pause?.allow),
    asked,
    [],
  );
  return { lost, resumes: cap.claims.slice(0, Math.max(0, free)), capped: cap.capped };
}

/**
 * @param {Notices} notices
 * @param {Record<string, string>} lost
 * @returns {Notices}
 */
function withLost({ lost: _stored, ...notices }, lost) {
  return Object.keys(lost).length > 0 ? { ...notices, lost } : notices;
}

/**
 * @param {TickState} state
 * @param {import('./config.mjs').FlowConfig} config
 * @param {Map<number, string>} problems
 * @param {{ resumes: Candidate[], capped: ReturnType<typeof labelCap>['capped'], busy: boolean }} cap
 * @param {Out} out
 * @returns {{ lift: boolean, hold: Hold | undefined, notices: Notices }}
 */
function holdRules(state, { labels }, problems, { resumes, capped, busy }, out) {
  const { hold, scopes, slots, log, queue, queued, blocked, notices } = state;
  const next = { ...notices };
  delete next.hold;
  if (hold === undefined) return { lift: false, hold, notices: next };
  const since = Date.parse(hold.at);
  const slotted = (/** @type {number} */ number) => slots.some((slot) => slot.issue === number);
  const closed = (/** @type {number} */ number) => scopes[number] === undefined;
  const released = (/** @type {number} */ number) =>
    !slotted(number) &&
    log.some(
      (entry) => entry.action === 'release' && entry.issue === number && entry.reason === 'without a merge' && Date.parse(entry.time) >= since,
    );
  if (hold.issues.every((number) => closed(number) || released(number))) {
    const parts = hold.issues.map((number) => `#${number} ${closed(number) ? 'closed' : 'released without a merge'}`);
    push(out, hold.issues.find((number) => !closed(number)) ?? null, `hold lifted, ${parts.join(', ')}`, `hold at ${hold.at}`);
    return { lift: true, hold: undefined, notices: next };
  }
  const pushed = notices.hold?.at === hold.at ? notices.hold.pushed : [];
  const capOf = (/** @type {number} */ number) => capped.find((entry) => entry.number === number)?.cause;
  const startable = [...openQueue(queue, slots, labels, queued).map((issue) => issue.number), ...resumes.map((claim) => claim.number)].filter(
    (number) => capOf(number) === undefined,
  );
  const stuck = hold.issues.filter((number) => !closed(number) && !slotted(number) && !startable.includes(number) && !pushed.includes(number));
  for (const number of stuck) {
    const issueLabels = scopes[number]?.labels ?? [];
    const label = [labels.parked, labels.question].find((name) => issueLabels.includes(name));
    const cause =
      label !== undefined
        ? `label ${label}`
        : (capOf(number) ?? (blocked.includes(number) ? 'blocked' : (problems.get(number) ?? 'not in the queue')));
    push(out, number, `held #${number} cannot start: ${cause}`, `hold at ${hold.at}`);
  }
  const all = [...pushed, ...stuck];
  const idleAt = idleRule(hold, { busy, startable, closed, slotted }, notices, out);
  if (all.length > 0 || idleAt !== undefined) next.hold = { at: hold.at, pushed: all, idleAt };
  return { lift: false, hold, notices: next };
}

/**
 * @param {Hold} hold
 * @param {{ busy: boolean, startable: number[], closed: (number: number) => boolean, slotted: (number: number) => boolean }} facts
 * @param {Notices} notices
 * @param {Out} out
 * @returns {string | undefined} The time of the last idle line
 */
function idleRule(hold, { busy, startable, closed, slotted }, notices, out) {
  if (busy || hold.issues.some((number) => startable.includes(number))) return undefined;
  const last = notices.hold?.at === hold.at ? notices.hold.idleAt : undefined;
  if (last !== undefined && out.now - Date.parse(last) <= out.stallMs) return last;
  const waiting = hold.issues.filter((number) => !closed(number) && !slotted(number)).map((number) => `#${number}`);
  if (waiting.length === 0) return undefined;
  push(out, null, `hold since ${hold.at} has no busy slot, waiting for ${waiting.join(' ')}`, `hold at ${hold.at}`);
  return out.time;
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
function workLines({ slots, tabs, labels, queued, ownId, mainRoot }, list) {
  const own = (/** @type {Session} */ session) =>
    slots.some((slot) => liveSession(slot.sessionId, slot.branch, worktreePath(mainRoot, slot.branch), [session])) ||
    tabs.some((record) => recordSession(record, [session], mainRoot));
  const tag = (/** @type {Slot} */ slot) => (queuedSlot(slot, queued) ? 'queued ' : '');
  return [
    ...slots.map(
      (slot) => `work #${slot.issue} ${tag(slot)}${bracket(labels[slot.issue] ?? [])} ${slot.branch} ${worktreePath(mainRoot, slot.branch)}`,
    ),
    ...list
      .filter(
        (session) =>
          session.sessionId !== ownId &&
          session.name !== ORCHESTRATOR &&
          (session.cwd === mainRoot || session.cwd.startsWith(`${mainRoot}/`)) &&
          !own(session),
      )
      .map((session) => `work - ${session.cwd} ${session.name ?? '-'}`),
  ];
}

/**
 * @param {LogEntry[]} log
 * @param {number} number
 * @param {number} since
 * @returns {LogEntry | undefined}
 */
function lastSkip(log, number, since) {
  return log.findLast((logged) => logged.action === 'skip' && logged.issue === number && Date.parse(logged.time) >= since);
}

/**
 * @param {TickState} state
 * @param {Out} out
 * @returns {number}
 */
function skipSince(state, out) {
  return Date.parse(state.notices.proposal ?? out.time) - out.stallMs;
}

/**
 * @param {TickState} state
 * @param {Candidate[]} candidates
 * @param {number[]} remaining
 * @param {string} priority
 * @param {string} time
 * @param {{ front: QueueIssue[], window: number, ready: QueueIssue[], next: Candidate[], regroup: (kept: number[], room: number) => { order: Candidate[], next: Candidate[] } } | undefined} grouped
 * @param {number} stallMs
 * @returns {{ lines: string[], pick: PickKey, log: LogEntry[], first: Candidate | undefined }}
 */
function keptLines(
  { slots, labels, scopes, assigned, trees, pause, hold, queued, pick, log },
  candidates,
  remaining,
  priority,
  time,
  grouped,
  stallMs,
) {
  const entry = (/** @type {number} */ number, /** @type {string[]} */ issueLabels, marked = false) => ({
    number,
    scope: scopes[number]?.scope ?? null,
    priority: marked || issueLabels.includes(priority),
  });
  const later = [...(grouped?.front ?? []), ...(grouped?.ready ?? [])].filter((issue) => !candidates.some((shown) => shown.number === issue.number));
  const sections = {
    candidates: candidates.map((issue) => entry(issue.number, issue.labels)),
    slots: slots.map((slot) => entry(slot.issue, labels[slot.issue] ?? [], queuedSlot(slot, queued))),
    assigned: [...assigned].sort((a, b) => a - b).map((number) => entry(number, scopes[number]?.labels ?? [])),
    trees: Object.entries(trees).sort(([a], [b]) => a.localeCompare(b)),
    allow: pause?.allow,
    hold: hold?.issues,
    queued: remaining.length > 0 ? remaining : undefined,
    later: later.length > 0 ? later.map((issue) => entry(issue.number, issue.labels)) : undefined,
  };
  const digest = (/** @type {unknown} */ value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const key = digest(sections);
  const parts = Object.fromEntries(
    Object.entries(sections).flatMap(([name, value]) =>
      value === undefined ? [] : [[name, name === 'trees' ? Object.fromEntries(/** @type {[string, string][]} */ (value)) : digest(value)]],
    ),
  );
  /** @type {Candidate | undefined} */
  let first;
  const candidate = (/** @type {Candidate} */ issue) => {
    first ??= issue;
    return `candidate ${issue.number} ${queued.includes(issue.number) ? 'queued ' : ''}${issue.tag ? `${issue.tag} ` : ''}${bracket(issue.labels)} ${issue.title}`;
  };
  if (pick?.key !== key) {
    const lines = [...candidates, ...(grouped?.next ?? [])].map(candidate);
    return {
      lines,
      pick: { key, at: time, parts },
      log: pick === undefined ? [] : [resetEntry(pick, Object.keys(sections), parts, log, time)],
      first,
    };
  }
  const since = Math.max(Date.parse(pick.at), Date.parse(time) - stallMs);
  const skipOf = (/** @type {number} */ number) => lastSkip(log, number, since);
  let room = grouped?.window ?? candidates.length;
  const lines = (grouped?.front ?? candidates).flatMap((issue) => {
    const skip = skipOf(issue.number);
    if (skip) return [`kept ${issue.number} ${skip.reason}`];
    if (room === 0) return [];
    room -= 1;
    return [candidate(issue)];
  });
  if (grouped === undefined) return { lines, pick, log: [], first };
  const skipped = grouped.ready.flatMap((issue) => {
    const skip = skipOf(issue.number);
    return skip ? [{ number: issue.number, reason: skip.reason }] : [];
  });
  const rest = grouped.regroup(
    skipped.map((issue) => issue.number),
    room,
  );
  return {
    lines: [...lines, ...skipped.map((issue) => `kept ${issue.number} ${issue.reason}`), ...[...rest.order, ...rest.next].map(candidate)],
    pick,
    log: [],
    first,
  };
}

/**
 * @param {PickKey} pick
 * @param {string[]} order
 * @param {NonNullable<PickKey['parts']>} parts
 * @param {LogEntry[]} log
 * @param {string} time
 * @returns {LogEntry}
 */
function resetEntry(pick, order, parts, log, time) {
  const since = Date.parse(pick.at);
  const skipped = [
    ...new Set(log.filter((logged) => logged.action === 'skip' && Date.parse(logged.time) >= since).map((logged) => `#${logged.issue}`)),
  ];
  const evidence = (/** @type {string[]} */ changed) => [...skipped, ...changed].join(' ') || '-';
  if (pick.parts === undefined) return { time, action: 'pick-reset', issue: null, reason: 'no parts', evidence: evidence([]) };
  const before = pick.parts;
  const names = order.filter((name) => JSON.stringify(before[name]) !== JSON.stringify(parts[name]));
  const oldTrees = /** @type {Record<string, string>} */ (before.trees ?? {});
  const newTrees = /** @type {Record<string, string>} */ (parts.trees ?? {});
  const paths = [...new Set([...Object.keys(oldTrees), ...Object.keys(newTrees)])]
    .filter((path) => oldTrees[path] !== newTrees[path])
    .sort((a, b) => a.localeCompare(b));
  return { time, action: 'pick-reset', issue: null, reason: names.join(' '), evidence: evidence(paths) };
}

/**
 * @param {Candidate | undefined} first
 * @param {TickState} state
 * @param {string} priority
 * @param {string[]} wait
 * @param {string[]} lines
 * @param {{ issue: number, title: string, cause: string }[]} skipped
 * @param {Candidate | undefined} resume
 * @returns {NextPick}
 */
function nextPick(first, { queued, pause, hold }, priority, wait, lines, skipped, resume) {
  if (resume !== undefined) return { issue: resume.number, title: resume.title || null, reason: null, rules: ['resume'] };
  if (first === undefined) {
    const kept = lines.find((line) => line.startsWith('kept '));
    const reason = wait.length > 0 ? wait.map((line) => line.slice('wait '.length)).join(', ') : (kept ?? 'no ready issue');
    return { issue: null, title: null, reason, ...(skipped.length > 0 ? { skipped } : {}) };
  }
  const rules = [
    ...(queued.includes(first.number) ? ['queue'] : []),
    ...(first.labels.includes(priority) ? [priority] : []),
    ...(pause?.allow === first.number ? ['pause'] : []),
    ...(hold?.issues.includes(first.number) ? ['hold'] : []),
    ...(first.tag ? [first.tag] : []),
  ];
  return { issue: first.number, title: first.title || null, reason: null, rules };
}

/** @param {string[]} lines */
export function quiet(lines) {
  return lines.every((line) => /^(kept|work|wait|queued)( |$)/.test(line));
}

/**
 * @param {TickState} state
 * @param {import('./config.mjs').FlowConfig} config
 * @param {Out} out
 * @returns {{ dequeue: number[], problems: Map<number, string>, startable: number[], queue: QueueIssue[] }}
 */
function queueRules({ slots, scopes, queued, queueProblems, queue }, { labels }, out) {
  const slotOf = (/** @type {number} */ number) => slots.find((held) => held.issue === number);
  const dequeue = queued.filter((number) => scopes[number] === undefined || slotOf(number) !== undefined);
  for (const number of dequeue) {
    const held = slotOf(number);
    out.log.push({ time: out.time, action: 'queue-rm', issue: number, reason: held ? 'slot' : 'closed', evidence: held ? held.branch : 'not open' });
    if (held) mark(out, number, { queued: true });
  }
  const problems = new Map(
    queued
      .filter((number) => !dequeue.includes(number))
      .flatMap((number) => {
        const label = [labels.parked, labels.question].find((name) => scopes[number]?.labels.includes(name));
        const reason = queueProblems[number]?.startsWith('author ') || label === undefined ? queueProblems[number] : `label ${label}`;
        return reason === undefined ? [] : [/** @type {[number, string]} */ ([number, reason])];
      }),
  );
  const startable = queued.filter((number) => !dequeue.includes(number) && !problems.has(number));
  const outside = startable
    .filter((number) => !queue.some((issue) => issue.number === number))
    .map((number) => ({ number, title: scopes[number]?.title ?? '', labels: scopes[number]?.labels ?? [] }));
  return { dequeue, problems, startable, queue: [...outside, ...queue] };
}

/**
 * @param {string} key
 * @returns {number}
 */
function groupNumber(key) {
  return Number(key.slice(key.indexOf(':') + 1));
}

/**
 * @param {TickState} state
 * @param {import('./config.mjs').FlowConfig} config
 * @param {Out} out
 * @returns {import('./groups.mjs').GroupSlot[]}
 */
function groupSlots({ slots, labels, queued, pause }, config, out) {
  return slots.map((slot) => {
    const groupless = queuedSlot(slot, queued) || (labels[slot.issue] ?? []).includes(config.labels.priority) || pause?.allow === slot.issue;
    if (groupless && slot.group !== undefined) mark(out, slot.issue, { group: undefined });
    const group = groupless ? undefined : slot.group;
    return { issue: slot.issue, ...(group !== undefined && { group }), ...(slot.question !== undefined && { question: slot.question }) };
  });
}

/**
 * @param {TickState} state
 * @param {import('./config.mjs').FlowConfig} config
 * @param {QueueIssue[]} readyIssues
 * @returns {string[]}
 */
function allowedGroup({ pause, scopes, queued, slots, labels }, config, readyIssues) {
  const allow = pause?.allow;
  const slot = slots.find((record) => record.issue === allow);
  const groupSlot = slot !== undefined && !queuedSlot(slot, queued) && !(labels[slot.issue] ?? []).includes(config.labels.priority);
  if (allow === undefined || !(groupSlot || readyIssues.some((issue) => issue.number === allow))) return [];
  return [scopes[allow]?.group?.key ?? `issue:${allow}`];
}

/**
 * @param {TickState} state
 * @param {import('./config.mjs').FlowConfig} config
 * @param {{ queue: QueueIssue[], hold: Hold | undefined, free: number, room: Map<string, number>, resumes: Candidate[] }} facts
 * @param {Out} out
 */
function turnWalk(state, config, { queue, hold, free, room, resumes }, out) {
  const { pause, scopes } = state;
  const groupOf = (/** @type {QueueIssue} */ issue) => scopes[issue.number]?.group ?? { key: `issue:${issue.number}`, name: issue.title };
  const slots = groupSlots(state, config, out);
  const since = skipSince(state, out);
  const pick = (/** @type {ReturnType<typeof cappedWalk>} */ walk, /** @type {Record<string, import('./groups.mjs').GroupEntry>} */ groups) => {
    const ready = walk.readyIssues.filter((issue) => issue.number !== pause?.allow).map((issue) => ({ issue: issue.number, group: groupOf(issue) }));
    const limit = Math.max(0, free + 2 - walk.front.length);
    const keep = allowedGroup(state, config, walk.readyIssues);
    const skipped = pause || out.stop ? [] : ready.map(({ issue }) => issue).filter((issue) => lastSkip(state.log, issue, since));
    return { ready, turns: pickGroups({ slots, groups, ready, kept: [], skipped, keep, time: out.time, limit }, config) };
  };
  const first = cappedWalk(queue, state, config.labels.priority, hold, { room, resumes });
  const firstTurns = pick(first, state.groups).turns;
  const turned = new Set(Object.keys(firstTurns.groups).filter((key) => firstTurns.groups[key]?.turnAt !== undefined));
  const hasTurn = (/** @type {QueueIssue} */ issue) => turned.has(groupOf(issue).key);
  /** @returns {ReturnType<typeof cappedWalk> & ReturnType<typeof pick>} */
  const settle = () => {
    const walk = cappedWalk(queue, state, config.labels.priority, hold, { room, resumes, turn: hasTurn });
    const picked = pick(walk, firstTurns.groups);
    const fresh = Object.entries(picked.turns.groups).filter(([key, group]) => group.turnAt !== undefined && !turned.has(key));
    for (const [key] of fresh) turned.add(key);
    return fresh.length === 0 ? { ...walk, ...picked } : settle();
  };
  const { ready, turns, ...walk } = settle();
  return { ...walk, groupOf, ready, slots, turns, changes: [...firstTurns.turns, ...turns.turns] };
}

/**
 * @param {TickState} state
 * @param {import('./config.mjs').FlowConfig} config
 * @param {{ queue: QueueIssue[], open: QueueIssue[], problems: Map<number, string>, free: number, room: Map<string, number>, starts: Candidate[], resumes: Candidate[], lostCapped: ReturnType<typeof labelCap>['capped'], busy: boolean }} facts
 * @param {Out} out
 */
function holdWalk(state, config, { queue, open, problems, free, room, starts, resumes, lostCapped, busy }, out) {
  const walkOf = (/** @type {Hold | undefined} */ held) => turnWalk(state, config, { queue: open, hold: held, free, room, resumes }, out);
  const heldWalk = walkOf(state.hold);
  const { lift, hold, notices } = holdRules(
    { ...state, queue },
    config,
    problems,
    { resumes: starts, capped: [...lostCapped, ...heldWalk.capped], busy },
    out,
  );
  return { lift, hold, holdNotices: notices, walk: hold === state.hold ? heldWalk : walkOf(hold) };
}

/**
 * @param {TickState} state
 * @param {import('./config.mjs').FlowConfig} config
 * @param {{ queue: QueueIssue[], walk: ReturnType<typeof turnWalk>, free: number }} facts
 * @param {Out} out
 * @returns {{ turns: ReturnType<typeof pickGroups>, waiting: string[], ready: number, skips: Skip[], candidates: Candidate[], grouped: Parameters<typeof keptLines>[5], capped: ReturnType<typeof labelCap>['capped'] }}
 */
function groupRules(state, config, { queue, walk, free }, out) {
  const { pause } = state;
  const { isFront, front, readyIssues, capped, groupOf, ready, slots, turns, changes } = walk;
  for (const change of changes)
    out.log.push({ time: out.time, action: 'turn', issue: groupNumber(change.group), reason: change.reason, evidence: change.group });
  const groups = turns.groups;
  const waiting = turns.waiting.map((key) => `wait group #${groupNumber(key)} ${ready.find((entry) => entry.group.key === key)?.group.name}`);
  const since = skipSince(state, out);
  const unheld = [...front, ...readyIssues].filter((issue) => !held(out, issue.number));
  const skips = unheld.flatMap((issue) => {
    const skip = lastSkip(state.log, issue.number, since);
    return skip ? [{ number: issue.number, reason: skip.reason }] : [];
  });
  const hasTurn = (/** @type {string} */ key) => turns.groups[key]?.turnAt !== undefined;
  const skipped = new Set(skips.map((skip) => skip.number));
  const stalled = Object.keys(turns.groups)
    .filter(hasTurn)
    .every((key) => ready.some((entry) => entry.group.key === key));
  const waits = stalled
    ? unheld.filter((issue) => !isFront(issue) && issue.number !== pause?.allow && !hasTurn(groupOf(issue).key) && !skipped.has(issue.number)).length
    : 0;
  const open = unheld.length - skips.length - waits;
  if (out.stop || free <= 0) return { turns, waiting, ready: open, skips, candidates: [], grouped: undefined, capped };
  if (pause)
    return {
      turns,
      waiting,
      ready: open,
      skips,
      candidates: queue.filter((issue) => !held(out, issue.number)).slice(0, free + 2),
      grouped: undefined,
      capped,
    };
  const tagged = (/** @type {import('./groups.mjs').NextEntry} */ entry, /** @type {string} */ tag) => ({
    .../** @type {QueueIssue} */ (readyIssues.find((issue) => issue.number === entry.issue)),
    tag: `${tag} #${groupNumber(entry.group)}`,
  });
  const lines = (/** @type {ReturnType<typeof pickGroups>} */ result) => ({
    order: result.order.map((entry) => tagged(entry, entry.tag)),
    next: result.next.map((entry) => tagged(entry, 'next')),
  });
  const regroup = (/** @type {number[]} */ kept, /** @type {number} */ room) =>
    lines(pickGroups({ slots, groups, ready, kept, time: out.time, limit: room }, config));
  const first = lines(turns);
  const candidates = [...front.slice(0, free + 2), ...first.order];
  const turnReady = readyIssues.filter((issue) => hasTurn(groupOf(issue).key));
  return {
    turns,
    waiting,
    ready: open,
    skips,
    candidates,
    grouped: { front, window: free + 2, ready: turnReady, next: first.next, regroup },
    capped,
  };
}

/**
 * @param {TickState} state
 * @param {import('./config.mjs').FlowConfig['labels']} labels
 * @returns {OwnerBlocker[]}
 */
function ownerBlockers({ scopes, slots, waits = [], assigned }, labels) {
  const numbers = Object.keys(scopes).map(Number);
  /** @type {Map<number, number[]>} */
  const blocked = new Map();
  for (const number of numbers)
    for (const blocker of scopes[number]?.blockedBy ?? []) blocked.set(blocker, [...(blocked.get(blocker) ?? []), number]);
  const owned = (/** @type {number} */ number) => {
    const has = (/** @type {string | undefined} */ label) => label !== undefined && (scopes[number]?.labels ?? []).includes(label);
    const free = ![...slots, ...waits].some((slot) => slot.issue === number);
    return (
      !has(labels.parked) &&
      (has(labels.question) || (free && (assigned.includes(number) || has(labels.ownerSteps)) && (scopes[number]?.blockedBy ?? []).length === 0))
    );
  };
  return numbers
    .filter(owned)
    .map((issue) => {
      const seen = new Set([issue]);
      const stack = [issue];
      while (stack.length > 0)
        for (const next of blocked.get(/** @type {number} */ (stack.pop())) ?? [])
          if (!seen.has(next)) {
            seen.add(next);
            stack.push(next);
          }
      seen.delete(issue);
      return { issue, title: oneLine(scopes[issue]?.title ?? ''), blocks: [...seen].sort((a, b) => a - b) };
    })
    .sort((a, b) => b.blocks.length - a.blocks.length || a.issue - b.issue);
}

/**
 * @param {TickState} state
 * @param {import('./config.mjs').FlowConfig['labels']} labels
 * @returns {ParkedIssue[]}
 */
function parkedIssues({ scopes }, labels) {
  return Object.keys(scopes)
    .map(Number)
    .filter((issue) => (scopes[issue]?.labels ?? []).includes(labels.parked))
    .sort((a, b) => a - b)
    .map((issue) => ({ issue, title: oneLine(scopes[issue]?.title ?? '') }));
}

/**
 * @param {WaitRecord[]} waits
 * @returns {WaitRecord[]}
 */
function unanswered(waits) {
  return waits.filter((wait) => wait.question !== undefined && wait.answer === undefined);
}

/**
 * @param {TickState} state
 * @param {string | undefined} planning
 * @returns {Approval[]}
 */
function approvals({ slots, labels, scopes, waits = [] }, planning) {
  if (planning === undefined) return [];
  return [
    ...slots.filter((slot) => slot.question !== undefined && (labels[slot.issue] ?? []).includes(planning)),
    ...unanswered(waits).filter((wait) => (scopes[wait.issue]?.labels ?? []).includes(planning)),
  ]
    .map((slot) => ({ issue: slot.issue, title: oneLine(scopes[slot.issue]?.title ?? '') }))
    .sort((a, b) => a.issue - b.issue);
}

/**
 * @param {{ createdAt: string, id: number, attempt: number }} a
 * @param {{ createdAt: string, id: number, attempt: number }} b
 * @returns {number}
 */
function chronological(a, b) {
  return Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id - b.id || a.attempt - b.attempt;
}

/**
 * @param {DeployReads} reads
 * @param {Notices} notices
 * @returns {{ runs: Record<string, Record<string, string>>, failures: Record<string, DeployFailure> }}
 */
function deployOutcome({ runs, fresh, recheck }, { runs: stored = {}, deployFailures = {} }) {
  /** @type {Record<string, Record<string, string>>} */
  const cache = {};
  const known = runs.flatMap((run) => {
    const key = `${run.id}:${run.attempt}`;
    const jobs = fresh[key] ?? stored[key];
    if (jobs === undefined) return [];
    cache[key] = jobs;
    return [{ run, jobs }];
  });
  const failures = { ...deployFailures };
  for (const [job, failure] of Object.entries(deployFailures)) {
    const read = recheck[failure.id];
    if (read !== undefined && read.attempt > failure.attempt && read.jobs[job] === 'success') delete failures[job];
  }
  for (const { run, jobs } of known.sort((a, b) => chronological(a.run, b.run)))
    for (const [job, conclusion] of Object.entries(jobs)) {
      const failure = failures[job];
      if (conclusion === 'failure' && failure === undefined)
        failures[job] = { id: run.id, attempt: run.attempt, createdAt: run.createdAt, workflowName: run.workflowName };
      if (conclusion === 'success' && failure !== undefined && chronological(run, failure) > 0) delete failures[job];
    }
  return { runs: cache, failures };
}

/**
 * @param {string[]} issueLabels
 * @param {import('./config.mjs').FlowConfig['labels']} labels
 * @returns {string}
 */
function actionText(issueLabels, labels) {
  if (issueLabels.includes(labels.question)) return 'answer the question';
  if (labels.ownerSteps !== undefined && issueLabels.includes(labels.ownerSteps)) return 'do the owner steps';
  return 'assigned with no slot';
}

/**
 * @param {string} text
 * @returns {string}
 */
function oneLine(text) {
  return text.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ');
}

const FORK_PULL = 'PR of a fork';

/**
 * @param {import('./adapters/index.mjs').PullRequest} pull
 * @returns {[action: string, name: string]}
 */
function pullAction(pull) {
  return pull.isCrossRepository ? [`review or close the ${FORK_PULL}`, ''] : ['merge or close the PR', pull.title];
}

/**
 * @param {import('./adapters/index.mjs').PullRequest} pull
 * @returns {FailedPull}
 */
function failedPull({ number, title, failedChecks, isCrossRepository }) {
  return isCrossRepository
    ? { number, title: FORK_PULL, checks: [String(failedChecks.length)] }
    : { number, title: oneLine(title), checks: failedChecks.map(oneLine) };
}

/**
 * @param {TickState} state
 * @param {import('./config.mjs').FlowConfig} config
 * @param {number} now
 * @returns {{ entries: OwnerEntry[], failedPulls: FailedPull[], seen: Record<string, string>, deploy: ReturnType<typeof deployOutcome> | undefined }}
 */
function ownerQueue(state, config, now) {
  const { labels, ownerQueue: settings } = config;
  const { scopes, slots, notices, waits = [] } = state;
  const time = new Date(now).toISOString();
  const seen = notices.ownerQueue ?? {};
  const first = (/** @type {string} */ key) => seen[key] ?? time;
  const title = (/** @type {number} */ issue) => scopes[issue]?.title ?? '';
  const blockers = ownerBlockers(state, labels);
  const blocksOf = (/** @type {number} */ issue) => blockers.find((blocker) => blocker.issue === issue)?.blocks.length ?? 0;
  const outcome = state.deploy === undefined ? undefined : deployOutcome(state.deploy, notices);
  /** @type {Map<string, OwnerEntry>} */
  const found = new Map();
  /** @param {OwnerEntry['kind']} kind @param {number} issue @param {string | undefined} since @param {string} action @param {string} [name] */
  const add = (kind, issue, since, action, name = title(issue)) => {
    const key = `#${issue}`;
    if (!found.has(key))
      found.set(key, {
        kind,
        key,
        number: issue,
        since: since ?? first(key),
        blocks: blocksOf(issue),
        action: name === '' ? action : `${action}: ${oneLine(name)}`,
      });
  };
  const approved = approvals(state, labels.planning);
  const asking = [...slots.filter((slot) => slot.question !== undefined), ...unanswered(waits)];
  for (const { issue } of approved) add('approval', issue, asking.find((slot) => slot.issue === issue)?.questionAt, 'approve the draft');
  for (const slot of asking) add('question', slot.issue, slot.questionAt, 'answer the stored question');
  for (const { issue } of blockers) add('action', issue, undefined, actionText(scopes[issue]?.labels ?? [], labels));
  const owned = new Set([...slots, ...waits].map((slot) => slot.branch));
  const wait = settings.pullRequestHours * 60 * 60 * 1000;
  const unowned = state.pullRequests.filter(
    (pull) => (pull.isCrossRepository || !owned.has(pull.headRefName)) && now - Date.parse(pull.createdAt) > wait,
  );
  const failedPulls = unowned.filter((pull) => pull.failedChecks.length > 0).map(failedPull);
  for (const pull of unowned)
    if (pull.failedChecks.length === 0 && (!pull.unfinished || Object.hasOwn(seen, `#${pull.number}`)))
      add('pr', pull.number, pull.createdAt, ...pullAction(pull));
  for (const [job, failure] of Object.entries(outcome?.failures ?? {})) {
    const key = `deploy:${job}`;
    found.set(key, {
      kind: 'deploy',
      key,
      number: null,
      since: failure.createdAt,
      blocks: 0,
      action: `job ${job} failed in run ${failure.id} of ${failure.workflowName}`,
    });
  }
  const entries = [...found.values()].sort(
    (a, b) =>
      Number(b.kind === 'deploy') - Number(a.kind === 'deploy') ||
      b.blocks - a.blocks ||
      Date.parse(a.since) - Date.parse(b.since) ||
      a.key.localeCompare(b.key),
  );
  const seenNow = Object.fromEntries(entries.map(({ key }) => [key, first(key)]).sort(([a], [b]) => String(a).localeCompare(String(b))));
  return { entries, failedPulls, seen: seenNow, deploy: outcome };
}

/**
 * @param {Notices} notices
 * @param {ReturnType<typeof ownerQueue>} queue
 * @returns {Notices}
 */
function withOwnerQueue({ runs: _runs, deployFailures: _failures, ...notices }, { seen, deploy }) {
  return { ...notices, ownerQueue: seen, ...(deploy && { runs: deploy.runs, deployFailures: deploy.failures }) };
}

/**
 * @param {OwnerEntry} entry
 * @param {number} now
 * @returns {string}
 */
function ownerRef({ kind, number, since }, now) {
  return `${kind} ${number === null ? '-' : `#${number}`} ${age(now - Date.parse(since))}`;
}

/**
 * @param {OwnerEntry} entry
 * @param {number} now
 * @returns {string}
 */
export function ownerLine(entry, now) {
  return `${ownerRef(entry, now)} blocks ${entry.blocks} ${entry.action}`;
}

/**
 * @param {OwnerEntry[]} entries
 * @param {Notices} previous
 * @param {import('./config.mjs').FlowConfig} config
 * @param {Out} out
 * @returns {Partial<Notices>} the day of a digest that this tick printed
 */
function ownerPushes(entries, { ownerQueue: seen, ownerDigest }, { cost, ownerQueue: settings }, out) {
  const room = PUSH_LIMIT - 1 - 'push owner '.length;
  if (seen !== undefined)
    for (const entry of entries) {
      if (Object.hasOwn(seen, entry.key) || entry.kind === 'question' || entry.kind === 'approval') continue;
      const line = ownerLine(entry, out.now);
      push(out, entry.number, `owner ${line.length > room ? `${line.slice(0, room - 3)}...` : line}`, `new owner queue entry ${entry.key}`);
    }
  const day = calendarDay(out.now, cost.timeZone);
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: cost.timeZone, hour: 'numeric', hourCycle: 'h23' }).format(out.now));
  if (entries.length === 0 || ownerDigest === day || hour < settings.digestHour) return {};
  const parts = entries.map((entry) => `${ownerRef(entry, out.now)} ${entry.action}`);
  const named = (/** @type {number} */ shown) => `digest ${parts.length} entries: ${parts.slice(0, shown).join('; ')}`;
  const more = (/** @type {number} */ shown) => (shown < parts.length ? ` and ${parts.length - shown} more` : '');
  let shown = parts.length;
  while (shown > 1 && named(shown).length + more(shown).length > room) shown -= 1;
  const text = named(shown);
  const rest = more(shown);
  const fitted = text.length + rest.length > room ? `${text.slice(0, room - rest.length - 3)}...` : text;
  push(out, null, `owner ${fitted}${rest}`, `${parts.length} entries in the owner queue`);
  return { ownerDigest: day };
}

/**
 * @param {TickState} state
 * @param {import('./config.mjs').FlowConfig} config
 * @param {number} now
 * @returns {TickPlan}
 */
export function planTick(state, config, now) {
  const { slots, tabs, stop, pause, sessions, notices, ownId, mainRoot } = state;
  if (sessions === undefined || !sessionsKnown(sessions, ownId))
    return { lines: ['unknown'], marks: [], notices, log: [], pick: state.pick, lift: false, dequeue: [], waitDrops: [], groups: undefined };
  const time = new Date(now).toISOString();
  const block = openBlock(state.log);
  if (block) {
    const entry = { time, action: 'ask', issue: null, reason: `block ${block.reason}`, evidence: `block at ${block.time}` };
    const next = { issue: null, title: null, reason: entry.reason };
    return {
      lines: [`ask block ${block.reason}`],
      marks: [],
      notices,
      log: [entry],
      pick: state.pick,
      lift: false,
      dequeue: [],
      waitDrops: [],
      groups: undefined,
      next,
    };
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
    questions: [],
    pushes: [],
    proposals: [],
  };
  const states = slots.map((slot) => ({ slot, status: stateOf(slot, mainRoot, sessions, now) }));
  for (const { slot, status } of states) slotRules(slot, status, out);
  const { waitDrops, waits } = waitRules(state, out);
  const current = { ...state, waits };
  const { dequeue, problems, startable, queue } = queueRules(state, config, out);
  const free = config.slotCap - slots.length;
  const room = labelRoom(current, config.labelCaps);
  const open = openQueue(queue, slots, config.labels, startable);
  const answered = answeredResumes(state, waits, sessions, free, out);
  const { lost, resumes, capped: lostCapped } = lostClaims(current, sessions, config.labels, free - answered.length, room, out);
  const starts = [...answered, ...resumes];
  const busy = states.some(({ status }) => status === 'busy');
  const { lift, hold, holdNotices, walk } = holdWalk(state, config, { queue, open, problems, free, room, starts, resumes, lostCapped, busy }, out);
  const { turns, waiting, ready, skips, candidates, grouped, capped } = groupRules(state, config, { queue: open, walk, free }, out);
  const ownerPlan = ownerQueue(current, config, now);
  const owned = withOwnerQueue(
    withLost(flowPushes({ ...state, hold, notices: holdNotices }, config, { busy, free, ready, skips }, out), lost),
    ownerPlan,
  );
  const next = { ...owned, ...ownerPushes(ownerPlan.entries, notices, config, out) };
  const wait = out.stop
    ? ['wait stop']
    : [
        ...(pause ? [`wait pause ${pause.reason}`] : []),
        ...(hold ? [`wait hold ${hold.issues.join(' ')}`] : []),
        ...(free <= 0 ? [`wait full ${slots.length} of ${config.slotCap}`] : []),
      ];
  const remaining = state.queued.filter((number) => !dequeue.includes(number));
  const kept = keptLines({ ...state, hold }, candidates, remaining, config.labels.priority, time, grouped, out.stallMs);
  const milestones =
    out.stop || pause || hold ? [] : state.closable.filter((entry) => !tabs.some((record) => record.name === `close-${entry.argument}`));
  const planning = out.stop || pause || hold ? [] : state.planning;
  const lines = [
    ...closeTabLines(state, sessions, now),
    ...out.respawns,
    ...out.nudges,
    ...out.asks,
    ...out.questions,
    ...out.pushes,
    ...out.proposals,
    ...state.parents
      .filter((parent) => parent.completed === parent.total)
      .map((parent) => `close-parent ${parent.number} all ${parent.total} sub-issues closed`),
    ...milestones.map((entry) => `open-milestone ${entry.argument} ${entry.title}`),
    ...planning.map((entry) => `plan ${entry.step} ${entry.milestone}`),
    ...wait,
    ...[...problems].map(([number, reason]) => `queued ${number} ${reason}`),
    ...capped.filter((entry) => state.queued.includes(entry.number)).map((entry) => `queued ${entry.number} ${entry.cause}`),
    ...starts.map((claim) => `candidate ${claim.number} resume ${bracket(claim.labels)} ${claim.title}`),
    ...kept.lines,
    ...workLines(state, sessions),
    ...waiting,
  ].map(oneLine);
  const marks = [...out.marks].map(([issue, fields]) => ({ issue, fields }));
  const unqueued = capped.filter((entry) => !state.queued.includes(entry.number));
  const firstCaps = unqueued.filter((entry, index) => unqueued.findIndex((other) => other.cause === entry.cause) === index);
  const skipped = [...firstCaps, ...state.skipped]
    .filter((entry) => !slots.some((slot) => slot.issue === entry.number) && !state.queued.includes(entry.number))
    .slice(0, config.slotCap + 2)
    .map(({ number, title, cause }) => ({ issue: number, title, cause }));
  const upNext = nextPick(kept.first, { ...state, hold }, config.labels.priority, [...wait, ...waiting], kept.lines, skipped, starts[0]);
  return {
    lines,
    marks,
    notices: next,
    log: [...out.log, ...kept.log],
    pick: kept.pick,
    lift,
    dequeue,
    waitDrops,
    groups: turns.groups,
    next: upNext,
    owner: ownerBlockers(current, config.labels),
    approvals: approvals(current, config.labels.planning),
    parked: parkedIssues(state, config.labels),
    ownerQueue: ownerPlan.entries,
    failedPulls: ownerPlan.failedPulls,
  };
}
