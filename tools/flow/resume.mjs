import { existsSync } from 'node:fs';

/** @typedef {import('./flow.mjs').Slot} Slot */
/** @typedef {ReturnType<import('./adapters/index.mjs').Sessions['list']>[number]} Session */
/** @typedef {{ worktree: boolean, pr: string, commit: string }} Facts */
/** @typedef {'start' | 'plan' | 'implement' | 'review' | 'pr' | 'report' | 'cleanup' | 'owner'} Step */

export const RESUME_GRACE_MS = 5 * 60 * 1000;

/** @type {Record<string, Step>} */
const PHASE_STEPS = { started: 'plan', planned: 'implement', implemented: 'review', reviewed: 'pr', 'pr-open': 'report', merged: 'cleanup' };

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
 * @param {Slot} slot
 * @param {string} worktree
 * @param {Session[] | undefined} list
 * @param {number} now
 * @param {boolean} startRunning
 * @returns {string}
 */
export function slotState(slot, worktree, list, now, startRunning) {
  if (list === undefined) return '?';
  const live = list.find(
    (session) =>
      (slot.sessionId !== undefined && session.sessionId === slot.sessionId) || session.cwd === worktree || session.cwd.startsWith(`${worktree}/`),
  );
  if (live) return live.status;
  if (startRunning) return 'starting';
  if (slot.resumedAt !== undefined && now - Date.parse(slot.resumedAt) < RESUME_GRACE_MS) return 'resuming';
  return 'orphan';
}

/**
 * @param {Slot} slot
 * @param {{ worktree: boolean, pr: string }} facts
 * @returns {Step}
 */
export function nextStep(slot, facts) {
  if (facts.pr === 'MERGED') return 'cleanup';
  if (facts.pr === 'CLOSED') return 'owner';
  if (facts.pr === 'OPEN') return 'report';
  if (!slot.ready || slot.reserved) return 'start';
  if (!facts.worktree) return 'owner';
  return PHASE_STEPS[slot.phase ?? ''] ?? 'plan';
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
function age(ms) {
  const minutes = Math.max(0, Math.floor(ms / 60000));
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h` : `${minutes}m`;
}

/**
 * @param {Slot} slot
 * @param {string} state
 * @param {Facts} facts
 * @param {number} now
 * @returns {string}
 */
export function formatRow(slot, state, facts, now) {
  const [sha, time] = facts.commit.split(' ');
  const commit = sha && time ? `${sha} ${age(now - Number(time) * 1000)}` : '-';
  const heartbeat = slot.heartbeat ? age(now - Date.parse(slot.heartbeat)) : '-';
  return `#${slot.issue} ${slot.branch} ${slot.phase ?? '-'} ${state} ${commit} heartbeat ${heartbeat}`;
}
