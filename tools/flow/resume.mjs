import { existsSync } from 'node:fs';
import { changeSlot, clearStop, isRunning, listSlots, RunnerError, readGroups, readSessions, stateOf } from './flow.mjs';

/** @typedef {import('./flow.mjs').Slot} Slot */
/** @typedef {ReturnType<import('./adapters/index.mjs').Sessions['list']>[number]} Session */
/** @typedef {{ worktree: boolean, pr: string, commit: string }} Facts */
/** @typedef {'start' | 'plan' | 'implement' | 'review' | 'pr' | 'checks' | 'cleanup' | 'owner'} Step */

export const RESUME_GRACE_MS = 5 * 60 * 1000;

/** @type {Record<string, Step>} */
const PHASE_STEPS = { started: 'plan', planned: 'implement', implemented: 'review', reviewed: 'pr', 'pr-open': 'checks', merged: 'cleanup' };

/**
 * @param {Session[] | undefined} list
 * @param {string | undefined} ownId
 * @returns {boolean}
 */
export function sessionsKnown(list, ownId) {
  if (list === undefined) return false;
  return ownId === undefined || list.some((session) => session.sessionId === ownId);
}

/**
 * @param {string} branch
 * @returns {string}
 */
export function tabName(branch) {
  return branch.slice(branch.indexOf('/') + 1);
}

/**
 * @param {string | undefined} sessionId
 * @param {string} branch
 * @param {string} worktree
 * @param {Session[]} list
 * @returns {Session | undefined}
 */
export function liveSession(sessionId, branch, worktree, list) {
  const name = tabName(branch);
  return list.find(
    (session) =>
      (sessionId !== undefined && session.sessionId === sessionId) ||
      session.name === name ||
      session.cwd === worktree ||
      session.cwd.startsWith(`${worktree}/`),
  );
}

/**
 * @param {{ runner: Pick<import('./adapters/index.mjs').Runner, 'foreground'>, read: (command: string[]) => string }} deps
 * @param {string} terminal
 * @param {{ pid: number }[]} sessions
 * @returns {number | undefined}
 */
export function sessionForeground({ runner, read }, terminal, sessions) {
  const foreground = runner.foreground(terminal);
  if (foreground === undefined) return undefined;
  const runs = sessions.some(({ pid }) => foreground === pid || foreground === Number(read(['ps', '-o', 'ppid=', '-p', String(pid)])));
  return runs ? foreground : undefined;
}

/**
 * @param {Slot} slot
 * @param {string} worktree
 * @param {Session[] | undefined} list
 * @param {number} now
 * @param {boolean} startRunning
 * @returns {string}
 */
export function slotState(slot, worktree, list, now, startRunning) {
  if (list === undefined) return '?';
  const live = liveSession(slot.sessionId, slot.branch, worktree, list);
  if (live) return live.status;
  if (startRunning || (slot.reserved && now - Date.parse(slot.claimedAt) < RESUME_GRACE_MS)) return 'starting';
  if (slot.resumedAt !== undefined && now - Date.parse(slot.resumedAt) < RESUME_GRACE_MS) return 'resuming';
  return 'orphan';
}

/**
 * @param {Slot} slot
 * @param {{ worktree: boolean, pr: string, ahead?: number }} facts
 * @returns {Step}
 */
export function nextStep(slot, facts) {
  if (facts.pr === 'MERGED') return 'cleanup';
  if (facts.pr === 'CLOSED') return 'owner';
  if (facts.pr === 'OPEN') return 'checks';
  const cutOff = !slot.ready && slot.phase !== undefined && facts.worktree && !isRunning(slot.pid);
  if (slot.reserved || (!slot.ready && !cutOff)) return 'start';
  if (!facts.worktree) return 'owner';
  return PHASE_STEPS[slot.phase ?? ''] ?? ((facts.ahead ?? 0) > 0 ? 'implement' : 'plan');
}

/**
 * @param {Slot} slot
 * @param {string} worktree
 * @param {(command: string[]) => string} read
 * @param {{ pullRequestState: (branch: string) => string }} [tracker]
 * @returns {Facts}
 */
export function collectFacts(slot, worktree, read, tracker) {
  const exists = existsSync(worktree);
  return {
    worktree: exists,
    pr: tracker ? tracker.pullRequestState(slot.branch) : 'none',
    commit: exists ? read(['git', '-C', worktree, 'log', '-1', '--format=%h %ct']) : '',
  };
}

/**
 * @param {number} ms
 * @returns {string}
 */
export function age(ms) {
  const minutes = Math.max(0, Math.floor(ms / 60000));
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h` : `${minutes}m`;
}

/**
 * @param {Slot} slot
 * @param {string} state
 * @param {Facts} facts
 * @param {number} now
 * @param {boolean} [own] true when the caller's session holds the slot
 * @returns {string}
 */
export function formatRow(slot, state, facts, now, own = false) {
  const [sha, time] = facts.commit.split(' ');
  const commit = sha && time ? `${sha} ${age(now - Number(time) * 1000)}` : '-';
  const heartbeat = slot.heartbeat ? age(now - Date.parse(slot.heartbeat)) : '-';
  return `#${slot.issue} slot ${slot.number ?? '-'} ${slot.group ?? '-'} ${slot.branch} ${slot.phase ?? '-'} ${state} ${commit} heartbeat ${heartbeat}${own ? ' this-session' : ''}${slot.queued ? ' queued' : ''}`;
}

/**
 * @param {Slot[]} slots
 * @param {string[]} states
 * @returns {{ open: Slot[], skip: { slot: Slot, state: string }[] }}
 */
export function resumePlan(slots, states) {
  return {
    open: slots.filter((_, index) => states[index] === 'orphan'),
    skip: slots.flatMap((slot, index) => (states[index] === 'orphan' ? [] : [{ slot, state: String(states[index]) }])),
  };
}

/**
 * @param {string} dir
 * @param {number} issue
 * @param {number} now
 * @returns {boolean}
 */
export function claimResume(dir, issue, now) {
  const resumedAt = new Date(now).toISOString();
  const claimed = changeSlot(dir, issue, (slot) =>
    slot.resumedAt !== undefined && now - Date.parse(slot.resumedAt) < RESUME_GRACE_MS ? undefined : { ...slot, resumedAt },
  );
  return claimed !== undefined;
}

/**
 * @param {string} dir
 * @param {number} issue
 * @param {number} now
 */
function releaseResume(dir, issue, now) {
  const resumedAt = new Date(now).toISOString();
  changeSlot(dir, issue, ({ resumedAt: held, ...rest }) => (held === resumedAt ? rest : undefined));
}

/**
 * @param {import('./adapters/index.mjs').Runner} runner
 * @param {Parameters<import('./adapters/index.mjs').Runner['start']>[0]} worker
 * @returns {ReturnType<import('./adapters/index.mjs').Runner['start']>}
 */
export function startTab(runner, worker) {
  try {
    return runner.start(worker);
  } catch (error) {
    throw new RunnerError(error instanceof Error ? error.message : String(error));
  }
}

/**
 * @param {{ dir: string, mainRoot: string, runner: import('./adapters/index.mjs').Runner, now: number, args?: string[] }} options
 * @param {Slot} slot
 * @param {string} [answer]
 * @returns {boolean}
 */
export function openTab({ dir, mainRoot, runner, now, args }, slot, answer) {
  if (!claimResume(dir, slot.issue, now)) return false;
  const name = tabName(slot.branch);
  /** @type {string | undefined} */
  let terminal;
  try {
    terminal = startTab(runner, {
      name,
      folder: mainRoot,
      prompt: `/flow:flow-resume ${slot.issue}${answer === undefined ? '' : ` Owner answer to the stored question: ${answer}`}`,
      ...(args && { args }),
      ...(slot.sessionId && { resume: slot.sessionId }),
      ...(slot.group && { group: { key: slot.group, name: readGroups(dir)[slot.group]?.name ?? slot.group } }),
    });
  } catch (error) {
    releaseResume(dir, slot.issue, now);
    throw error;
  }
  changeSlot(dir, slot.issue, ({ terminal: _old, ...held }) => ({ ...held, ...(terminal && { terminal }) }));
  return true;
}

/**
 * @param {{
 *   dir: string,
 *   stopFile: string,
 *   mainRoot: string,
 *   runner: import('./adapters/index.mjs').Runner,
 *   sessions: import('./adapters/index.mjs').Sessions,
 *   ownId: string | undefined,
 *   now: number,
 *   args?: string[],
 *   dryRun: boolean,
 *   print: (line: string) => void,
 * }} options
 * @returns {number}
 */
export function resume(options) {
  const { dir, stopFile, mainRoot, sessions, ownId, now, dryRun, print } = options;
  const list = readSessions(sessions);
  if (!sessionsKnown(list, ownId)) throw new Error('session state unknown: run outside the sandbox');
  const slots = listSlots(dir);
  const { open, skip } = resumePlan(
    slots,
    slots.map((slot) => stateOf(slot, mainRoot, list, now)),
  );
  if (dryRun) for (const slot of open) print(`would open #${slot.issue} ${mainRoot}`);
  for (const { slot, state } of skip) print(`skip #${slot.issue} ${state}`);
  if (dryRun) return 0;
  clearStop(stopFile);
  let opened = 0;
  let failed = 0;
  for (const slot of open) {
    try {
      if (openTab(options, slot)) opened += 1;
      else print(`skip #${slot.issue} resuming`);
    } catch (error) {
      failed += 1;
      print(`failed #${slot.issue}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (failed > 0) throw new Error(`tabs failed: ${failed}, tabs opened: ${opened}`);
  return opened;
}
