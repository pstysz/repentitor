import { stateOf } from './flow.mjs';
import { RESUME_GRACE_MS } from './resume.mjs';
import { recordSession } from './tick.mjs';

/** @typedef {import('./tick.mjs').TickState} TickState */
/**
 * @typedef {{
 *   slots: number[],
 *   waiting: number[],
 *   gone: string[],
 *   idleTabs: string[],
 *   stale: number[],
 *   questions: string[],
 *   busy: number[],
 *   stop: boolean,
 *   stopDue: boolean,
 *   pause: string | undefined,
 *   hold: string | undefined,
 *   queue: string | undefined,
 *   login: boolean,
 * }} Facts
 */

const MINUTE = 60 * 1000;
export const WATCH_POLL_MS = 20 * 1000;

/**
 * @param {Pick<TickState, 'slots' | 'tabs' | 'stop' | 'pause' | 'hold' | 'queued' | 'notices' | 'loginExpiresAt' | 'mainRoot'> & { sessions: NonNullable<TickState['sessions']> }} state
 * @param {import('./config.mjs').FlowConfig} config
 * @param {number} now
 * @returns {Facts}
 */
export function watchFacts({ slots, tabs, stop, pause, hold, queued, notices, sessions, loginExpiresAt, mainRoot }, config, now) {
  const states = slots.map((slot) => ({ slot, status: stateOf(slot, mainRoot, sessions, now) }));
  const records = tabs.map((record) => ({ record, session: recordSession(record, sessions, mainRoot) }));
  const older = (/** @type {string | undefined} */ since, /** @type {number} */ ms) => since !== undefined && now - Date.parse(since) > ms;
  const graced = (/** @type {import('./flow.mjs').TabRecord} */ record) =>
    record.milestone !== undefined && now - Date.parse(record.at) < RESUME_GRACE_MS;
  return {
    slots: slots.map((slot) => slot.issue),
    waiting: states.filter(({ status }) => status === 'waiting').map(({ slot }) => slot.issue),
    gone: [
      ...states.filter(({ status }) => status === 'orphan').map(({ slot }) => `#${slot.issue}`),
      ...records.filter(({ record, session }) => session === undefined && !graced(record)).map(({ record }) => record.name),
    ],
    idleTabs: records.filter(({ session }) => session?.status === 'idle').map(({ record }) => record.name),
    stale: slots.filter((slot) => older(slot.heartbeat, config.stallMinutes * MINUTE)).map((slot) => slot.issue),
    questions: slots
      .filter((slot) => slot.question !== undefined && slot.questionAskedAt === undefined)
      .map((slot) => `#${slot.issue} ${slot.questionAt}`),
    busy: states.filter(({ status }) => status === 'busy').map(({ slot }) => slot.issue),
    stop: stop !== undefined,
    stopDue: stop !== undefined && notices.stopAt !== stop.at,
    pause: pause && `${pause.at}${pause.allow === undefined ? '' : ` allows #${pause.allow}`}`,
    hold: hold && `${hold.at} ${hold.issues.map((issue) => `#${issue}`).join(' ')}`,
    queue: queued.length > 0 ? queued.map((issue) => `#${issue}`).join(' ') : undefined,
    login: loginExpiresAt !== undefined && Date.parse(loginExpiresAt) - now <= config.loginWarnHours * 60 * MINUTE,
  };
}

/**
 * @param {string} name
 * @param {string | undefined} before
 * @param {string | undefined} after
 * @returns {string}
 */
function fileEvent(name, before, after) {
  if (before === undefined) return `${name} written`;
  return after === undefined ? `${name} removed` : `${name} changed`;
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
    ...(current.stopDue && current.busy.length === 0 ? joined(baseline.waiting, current.waiting, (issue) => `waiting #${issue}`) : []),
    ...joined(baseline.gone, current.gone, (name) => `gone ${name}`),
    ...joined(baseline.idleTabs, current.idleTabs, (name) => `idle ${name}`),
    ...joined(baseline.stale, current.stale, (issue) => `stale #${issue}`),
    ...joined(baseline.questions, current.questions, (key) => `question ${key.split(' ')[0]}`),
    ...(current.stop === baseline.stop ? [] : [current.stop ? 'stop written' : 'stop removed']),
    ...(current.pause === baseline.pause ? [] : [fileEvent('pause', baseline.pause, current.pause)]),
    ...(current.hold === baseline.hold ? [] : [fileEvent('hold', baseline.hold, current.hold)]),
    ...(current.queue === baseline.queue ? [] : [fileEvent('queue', baseline.queue, current.queue)]),
    ...(current.login && !baseline.login ? ['login expires'] : []),
  ][0];
}

/**
 * @param {{ read: () => Facts | undefined, saved?: Facts | undefined, idleMs: number, pollMs: number, sleep: (ms: number) => void, now: () => number }} options
 * @returns {string}
 */
export function watchLoop({ read, saved, idleMs, pollMs, sleep, now }) {
  const start = now();
  let baseline = saved ?? read();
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
