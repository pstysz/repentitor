import { worktreePath } from './flow.mjs';
import { liveSession } from './resume.mjs';
import { recordSession, WAIT_PUSH_MS } from './tick.mjs';

/** @typedef {import('./tick.mjs').TickState} TickState */
/**
 * @typedef {{
 *   slots: number[],
 *   waiting: number[],
 *   gone: string[],
 *   idleTabs: string[],
 *   stale: number[],
 *   waits: number[],
 *   stop: boolean,
 *   login: boolean,
 * }} Facts
 */

const MINUTE = 60 * 1000;
export const WATCH_POLL_MS = 20 * 1000;

/**
 * @param {Pick<TickState, 'slots' | 'tabs' | 'stop' | 'loginExpiresAt' | 'mainRoot'> & { sessions: NonNullable<TickState['sessions']> }} state
 * @param {import('./config.mjs').FlowConfig} config
 * @param {number} now
 * @returns {Facts}
 */
export function watchFacts({ slots, tabs, stop, sessions, loginExpiresAt, mainRoot }, config, now) {
  const live = slots.map((slot) => ({ slot, session: liveSession(slot.sessionId, slot.branch, worktreePath(mainRoot, slot.branch), sessions) }));
  const records = tabs.map((record) => ({ record, session: recordSession(record, sessions, mainRoot) }));
  const older = (/** @type {string | undefined} */ since, /** @type {number} */ ms) => since !== undefined && now - Date.parse(since) > ms;
  return {
    slots: slots.map((slot) => slot.issue),
    waiting: live.filter(({ session }) => session?.status === 'waiting').map(({ slot }) => slot.issue),
    gone: [
      ...live.filter(({ session }) => session === undefined).map(({ slot }) => `#${slot.issue}`),
      ...records.filter(({ session }) => session === undefined).map(({ record }) => record.name),
    ],
    idleTabs: records.filter(({ session }) => session?.status === 'idle').map(({ record }) => record.name),
    stale: slots.filter((slot) => older(slot.heartbeat, config.stallMinutes * MINUTE)).map((slot) => slot.issue),
    waits: slots.filter((slot) => older(slot.waitingSince, WAIT_PUSH_MS)).map((slot) => slot.issue),
    stop: stop !== undefined,
    login: loginExpiresAt !== undefined && Date.parse(loginExpiresAt) - now <= config.loginWarnHours * 60 * MINUTE,
  };
}

/**
 * @param {Facts} baseline
 * @param {Facts} current
 * @returns {string | undefined}
 */
export function watchEvent(baseline, current) {
  /**
   * @template {string | number} T
   * @param {T[]} before
   * @param {T[]} after
   * @param {(item: T) => string} line
   * @returns {string[]}
   */
  const joined = (before, after, line) => after.filter((item) => !before.includes(item)).map(line);
  return [
    ...joined(current.slots, baseline.slots, (issue) => `released #${issue}`),
    ...joined(baseline.waiting, current.waiting, (issue) => `waiting #${issue}`),
    ...joined(baseline.gone, current.gone, (name) => `gone ${name}`),
    ...joined(baseline.idleTabs, current.idleTabs, (name) => `idle ${name}`),
    ...joined(baseline.stale, current.stale, (issue) => `stale #${issue}`),
    ...joined(baseline.waits, current.waits, (issue) => `wait #${issue}`),
    ...(current.stop === baseline.stop ? [] : [current.stop ? 'stop written' : 'stop removed']),
    ...(current.login && !baseline.login ? ['login expires'] : []),
  ][0];
}

/**
 * @param {{ read: () => Facts | undefined, idleMs: number, pollMs: number, sleep: (ms: number) => void, now: () => number }} options
 * @returns {string}
 */
export function watchLoop({ read, idleMs, pollMs, sleep, now }) {
  const start = now();
  let baseline = read();
  if (baseline === undefined) return 'unknown';
  for (;;) {
    sleep(pollMs);
    const current = read();
    if (current === undefined) return 'unknown';
    const event = watchEvent(baseline, current);
    if (event !== undefined) return event;
    if (now() - start >= idleMs) return 'idle';
    baseline = current;
  }
}
