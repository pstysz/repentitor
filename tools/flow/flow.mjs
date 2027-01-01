import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { actions } from './actions.mjs';
import { collaboratorRoles, repositoryOf } from './adapters/github.mjs';
import { createAdapters } from './adapters/index.mjs';
import { createPrintRunner } from './adapters/print.mjs';
import { formsOf, GLOBAL_FLAGS, helpText, usageText } from './commands.mjs';
import { cliOptions, inspectConfig, layerPaths, loadLayers, readLayers } from './config.mjs';
import { baseRemote, configCommand } from './config-command.mjs';
import { doctor } from './doctor.mjs';
import { freshness } from './fresh.mjs';
import { init } from './init.mjs';
import { judgeCall } from './judge.mjs';
import {
  addLine,
  addOnce,
  endSpell,
  flushOutbox,
  judgeCandidates,
  judgeProposal,
  judgeUpkeep,
  loopWake,
  RUNNER_FAILED,
  readOutbox,
  runnerWatch,
  withConfig,
} from './loop.mjs';
import { ownerWatch } from './owner.mjs';
import { collectFacts, formatRow, nextStep, sessionForeground, sessionsKnown, slotState, tabName } from './resume.mjs';
import { authorProblem, blockerProblem, boardProblem, branchProblem, claimProblem, parseBranch, startProblem } from './start-issue.mjs';
import { dueWaits, openBlock, ownerLine, planTick, quiet, stalledSince } from './tick.mjs';
import {
  closesCycle,
  fixComment,
  keysOf,
  PARK_COMMENT,
  planUpkeep,
  UNPARK_COMMENT,
  upkeepBatch,
  upkeepComment,
  upkeepLines,
  VERDICT_SHAPE,
  verdictList,
} from './upkeep.mjs';
import { WATCH_POLL_MS, watchFacts, watchLoop } from './watch.mjs';

export const flowPath = fileURLToPath(import.meta.url);
export { usageText };

const STOP_WAIT_MINUTES = 60;

export const PHASES = ['started', 'planned', 'implemented', 'reviewed', 'pr-open', 'merged'];

/**
 * @typedef {{
 *   issue: number,
 *   number?: number,
 *   group?: string | undefined,
 *   branch: string,
 *   claimedAt: string,
 *   ready: boolean,
 *   pid: number,
 *   reserved?: boolean,
 *   phase?: string,
 *   passed?: string[],
 *   sessionId?: string,
 *   head?: string,
 *   phaseAt?: string,
 *   resumedAt?: string,
 *   heartbeat?: string,
 *   question?: string,
 *   questionAt?: string,
 *   questionAskedAt?: string | undefined,
 *   turns?: number,
 *   terminal?: string,
 *   nudges?: number,
 *   nudgedAt?: string,
 *   resumes?: number,
 *   askedAt?: string | undefined,
 *   askedFor?: string | undefined,
 *   queued?: boolean,
 *   resumedClaim?: boolean,
 * }} Slot
 * @typedef {Slot & { releasedAt: string, answer?: string, answerAt?: string }} WaitRecord
 * @typedef {{ name: string, terminal?: string, sessionId?: string, branch?: string, issue?: number, milestone?: string, at: string }} TabRecord
 * @typedef {{ at: string, reason: string, allow?: number }} Pause
 * @typedef {{ at: string, issues: number[] }} Hold
 * @typedef {{ issues: number[], at?: string }} Queue
 * @typedef {Record<string, import('./groups.mjs').GroupEntry>} Groups
 * @typedef {{ name: string, issue: number | null, branch: string, pid: number, at: string }} NamedLock
 * @typedef {{ status: 'claimed' | 'rerun' | 'continued', reaped?: number[] } | { status: 'refused', reason: string, full?: true, reaped?: number[] }} Decision
 */

/**
 * @param {string} gitCommonDir
 * @param {string} stateDir
 * @returns {string}
 */
export function slotsDir(gitCommonDir, stateDir) {
  return join(gitCommonDir, stateDir, 'slots');
}

/**
 * @param {string} gitCommonDir
 * @param {string} stateDir
 * @returns {string}
 */
export function tabsDir(gitCommonDir, stateDir) {
  return join(gitCommonDir, stateDir, 'tabs');
}

/**
 * @param {string} gitCommonDir
 * @param {Record<string, string | undefined>} env
 * @returns {string | undefined}
 */
export function stateHome(gitCommonDir, { XDG_STATE_HOME: xdg = '', HOME: home }) {
  const base = isAbsolute(xdg) ? xdg : home && join(home, '.local', 'state');
  return base ? join(base, 'flow', realpathSync(gitCommonDir)) : undefined;
}

/**
 * @param {string | undefined} home
 * @returns {string}
 */
function writableHome(home) {
  if (home === undefined) throw new Error('flow needs HOME or XDG_STATE_HOME for its state home');
  return home;
}

/**
 * @param {string} dir
 * @param {number} issue
 * @returns {string}
 */
function slotPath(dir, issue) {
  if (!isIssue(issue)) throw new Error(`issue ${issue} is not a positive safe integer`);
  return join(dir, `${issue}.json`);
}

/**
 * @param {number} issue
 * @returns {boolean}
 */
function isIssue(issue) {
  return Number.isSafeInteger(issue) && issue > 0;
}

/**
 * @param {string} dir
 * @param {string} name
 * @returns {string}
 */
function tempPath(dir, name) {
  return join(dir, `.${name}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`);
}

/**
 * @param {unknown} error
 * @param {string} code
 * @returns {boolean}
 */
function hasCode(error, code) {
  return error instanceof Error && 'code' in error && error.code === code;
}

/**
 * @param {string} path
 * @returns {any}
 */
export function readJson(path) {
  const text = readText(path);
  return text === undefined ? undefined : JSON.parse(text);
}

/**
 * @param {string} path
 * @returns {string | undefined}
 */
function readText(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    if (hasCode(error, 'ENOENT')) return undefined;
    throw error;
  }
}

/**
 * @param {string} dir
 * @param {number} issue
 * @returns {any}
 */
function readRecord(dir, issue) {
  const record = readJson(slotPath(dir, issue));
  return record?.issue === issue ? record : undefined;
}

/**
 * @param {string} dir
 * @returns {any[]}
 */
function listRecords(dir) {
  /** @type {string[]} */
  let names;
  try {
    names = readdirSync(dir);
  } catch (error) {
    if (hasCode(error, 'ENOENT')) return [];
    throw error;
  }
  return names
    .flatMap((name) => {
      const issue = Number(name.slice(0, -'.json'.length));
      const record = name === `${issue}.json` && isIssue(issue) ? readRecord(dir, issue) : undefined;
      return record === undefined ? [] : [record];
    })
    .sort((a, b) => a.issue - b.issue);
}

/**
 * @param {string} dir
 * @returns {Slot[]}
 */
export function listSlots(dir) {
  return listRecords(dir);
}

/**
 * @param {string} dir
 * @returns {TabRecord[]}
 */
export function listTabs(dir) {
  /** @type {string[]} */
  let names;
  try {
    names = readdirSync(dir);
  } catch (error) {
    if (hasCode(error, 'ENOENT')) return [];
    throw error;
  }
  return names
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => readJson(join(dir, name)))
    .filter((tab) => isTabName(tab?.name));
}

/**
 * @param {unknown} name
 * @returns {name is string}
 */
function isTabName(name) {
  return typeof name === 'string' && name !== '' && name !== '.' && name !== '..' && basename(name) === name && !name.includes('\0');
}

/**
 * @param {string} dir
 * @param {string} name
 * @returns {string}
 */
function tabPath(dir, name) {
  if (!isTabName(name)) throw new Error(`tab name ${name} is not a single path segment`);
  return join(dir, `${name}.json`);
}

/**
 * @param {string} path
 * @returns {boolean}
 */
function remove(path) {
  try {
    unlinkSync(path);
    return true;
  } catch (error) {
    if (hasCode(error, 'ENOENT')) return false;
    throw error;
  }
}

/**
 * @param {string} dir
 * @returns {string}
 */
function lockPath(dir) {
  return join(dir, '.lock');
}

/**
 * @param {string} dir
 * @param {string} [path]
 * @param {object} [owner]
 * @returns {boolean}
 */
function tryLock(dir, path = lockPath(dir), owner = {}) {
  const tmp = tempPath(dir, 'lock');
  writeFileSync(tmp, JSON.stringify({ ...owner, pid: process.pid, at: new Date().toISOString() }));
  try {
    linkSync(tmp, path);
    return true;
  } catch (error) {
    if (hasCode(error, 'EEXIST')) return false;
    throw error;
  } finally {
    unlinkSync(tmp);
  }
}

/**
 * @param {string} dir
 * @returns {{ pid: number, at: string } | undefined}
 */
function lockHolder(dir) {
  return readJson(lockPath(dir));
}

export class PrintedError extends Error {
  /**
   * @param {string} message
   * @param {number} [exitCode]
   */
  constructor(message, exitCode = 1) {
    super(message);
    this.exitCode = exitCode;
  }
}

export class RunnerError extends Error {
  exitCode = RUNNER_FAILED;
}

const pause = new Int32Array(new SharedArrayBuffer(4));

/**
 * @param {number} ms
 */
function sleep(ms) {
  Atomics.wait(pause, 0, 0, ms);
}

/**
 * @param {string} dir
 */
function acquire(dir) {
  while (!tryLock(dir)) {
    const holder = lockHolder(dir);
    if (holder && !isRunning(holder.pid)) {
      const current = lockHolder(dir);
      if (current?.pid !== holder.pid || current.at !== holder.at) continue;
      throw new Error(`flow lock held by pid ${holder.pid} since ${holder.at}. If that process is gone, run node ${flowPath} unlock`);
    }
    sleep(20);
  }
}

/**
 * @template T
 * @param {string} dir
 * @param {() => T} fn
 * @returns {T}
 */
function withLock(dir, fn) {
  mkdirSync(dir, { recursive: true });
  acquire(dir);
  try {
    return fn();
  } finally {
    unlinkSync(lockPath(dir));
  }
}

/**
 * @param {string} dir
 * @returns {boolean}
 */
export function unlock(dir) {
  return remove(lockPath(dir));
}

/**
 * @param {string} stateRoot
 * @returns {string}
 */
function namedLocksDir(stateRoot) {
  return join(stateRoot, 'locks');
}

/**
 * @param {string} stateRoot
 * @returns {NamedLock[]}
 */
export function listNamedLocks(stateRoot) {
  const dir = namedLocksDir(stateRoot);
  /** @type {string[]} */
  let names;
  try {
    names = readdirSync(dir);
  } catch (error) {
    if (hasCode(error, 'ENOENT')) return [];
    throw error;
  }
  return names
    .filter((file) => file.endsWith('.json'))
    .sort()
    .flatMap((file) => {
      const lock = readJson(join(dir, file));
      return lock === undefined ? [] : [{ name: file.slice(0, -'.json'.length), ...lock }];
    });
}

/**
 * @param {NamedLock} lock
 * @returns {string}
 */
function namedLockText({ issue, branch, pid, at }) {
  return `#${issue ?? '-'} ${branch} pid ${pid} since ${at}`;
}

/**
 * @template T
 * @param {string} stateRoot
 * @param {string} name
 * @param {{ issue: number | null, branch: string }} owner
 * @param {() => T} fn
 * @param {{ waitMs?: number, pollMs?: number }} [options]
 * @returns {T}
 */
export function withNamedLock(stateRoot, name, owner, fn, { waitMs = 420000, pollMs = 1000 } = {}) {
  const dir = namedLocksDir(stateRoot);
  const path = join(dir, `${name}.json`);
  mkdirSync(dir, { recursive: true });
  const deadline = Date.now() + waitMs;
  while (!tryLock(dir, path, owner)) {
    const holder = readJson(path);
    if (holder && !isRunning(holder.pid)) {
      withLock(dir, () => {
        const current = readJson(path);
        if (current && !isRunning(current.pid)) remove(path);
      });
    } else if (holder) {
      if (Date.now() >= deadline) throw new Error(`lock ${name} held by ${namedLockText(holder)}`);
      sleep(pollMs);
    }
  }
  try {
    return fn();
  } finally {
    remove(path);
  }
}

/**
 * @param {string} dir
 * @param {number} issue
 * @returns {Slot | undefined}
 */
export function findSlot(dir, issue) {
  return readRecord(dir, issue);
}

/**
 * @param {string} dir
 * @param {Slot} slot
 */
function writeSlot(dir, slot) {
  const path = slotPath(dir, slot.issue);
  const tmp = tempPath(dir, String(slot.issue));
  writeFileSync(tmp, JSON.stringify(slot));
  renameSync(tmp, path);
}

/**
 * @param {string} dir
 * @param {TabRecord} record
 */
export function writeTab(dir, record) {
  const path = tabPath(dir, record.name);
  mkdirSync(dir, { recursive: true });
  const tmp = tempPath(dir, record.name);
  writeFileSync(tmp, JSON.stringify(record));
  renameSync(tmp, path);
}

/**
 * @param {string} dir
 * @param {string} name
 * @returns {boolean}
 */
export function removeTab(dir, name) {
  return remove(tabPath(dir, name));
}

/**
 * @param {string} dir
 * @param {Slot} slot
 */
function recordTab(dir, { branch, issue, terminal, sessionId }) {
  const name = typeof branch === 'string' ? tabName(branch) : undefined;
  if (!isTabName(name)) return;
  writeTab(join(dirname(dir), 'tabs'), {
    name,
    ...(terminal && { terminal }),
    ...(sessionId && { sessionId }),
    branch,
    issue,
    at: new Date().toISOString(),
  });
}

/**
 * @param {string} home
 * @returns {string}
 */
function waitsDir(home) {
  return join(home, 'waits');
}

/**
 * @param {string | undefined} home
 * @returns {WaitRecord[]}
 */
export function listWaits(home) {
  return home === undefined ? [] : listRecords(waitsDir(home));
}

/**
 * @param {string | undefined} home
 * @param {number} issue
 * @returns {WaitRecord | undefined}
 */
export function findWait(home, issue) {
  return home === undefined ? undefined : readRecord(waitsDir(home), issue);
}

/**
 * @param {string | undefined} home
 * @param {WaitRecord} wait
 */
function putWait(home, wait) {
  const folder = waitsDir(writableHome(home));
  const path = slotPath(folder, wait.issue);
  mkdirSync(folder, { recursive: true });
  const tmp = tempPath(folder, String(wait.issue));
  writeFileSync(tmp, JSON.stringify(wait));
  renameSync(tmp, path);
}

/**
 * @param {string} dir
 * @param {string | undefined} home
 * @param {WaitRecord} wait
 */
export function writeWait(dir, home, wait) {
  withLock(dir, () => putWait(home, wait));
}

/**
 * @param {string} dir
 * @param {string | undefined} home
 * @param {number} issue
 * @param {(wait: WaitRecord) => WaitRecord | undefined} change
 * @returns {WaitRecord | undefined}
 */
export function changeWait(dir, home, issue, change) {
  return withLock(dir, () => {
    const wait = findWait(home, issue);
    const changed = wait && change(wait);
    if (changed) putWait(home, changed);
    return changed;
  });
}

/**
 * @param {string} dir
 * @param {string | undefined} home
 * @param {number} issue
 * @returns {boolean}
 */
export function removeWait(dir, home, issue) {
  return withLock(dir, () => home !== undefined && remove(slotPath(waitsDir(home), issue)));
}

/**
 * @param {string} dir
 * @param {string | undefined} home
 * @param {number} issue
 * @param {string} questionAt
 * @returns {boolean}
 */
export function releaseWaiting(dir, home, issue, questionAt) {
  return withLock(dir, () => {
    const slot = findSlot(dir, issue);
    if (!slot?.question || slot.questionAt !== questionAt) return false;
    /** @type {WaitRecord} */
    const moved = { ...slot, issue, releasedAt: new Date().toISOString() };
    const { answer: _answer, answerAt: _answerAt, ...wait } = moved;
    putWait(home, wait);
    recordTab(dir, slot);
    remove(slotPath(dir, issue));
    if (slot.group !== undefined) startWait(dir, slot.group);
    return true;
  });
}

/**
 * @param {string} dir
 * @param {number} issue
 * @param {boolean} [record]
 * @returns {boolean}
 */
export function release(dir, issue, record = true) {
  return withLock(dir, () => {
    const slot = findSlot(dir, issue);
    if (slot && record) recordTab(dir, slot);
    const removed = remove(slotPath(dir, issue));
    if (slot?.group !== undefined) startWait(dir, slot.group);
    return removed;
  });
}

/**
 * @param {string} dir
 * @param {string} key
 */
function startWait(dir, key) {
  const groups = readGroups(dir);
  const entry = groups[key];
  if (entry?.turnAt === undefined || listSlots(dir).some((slot) => slot.group === key)) return;
  writeState(dirname(dir), 'groups', { ...groups, [key]: { ...entry, waitAt: new Date().toISOString() } });
}

/**
 * @param {string} dir
 * @param {number} issue
 * @param {Partial<Slot>} [fields]
 */
export function markReady(dir, issue, fields = {}) {
  withLock(dir, () => {
    const slot = findSlot(dir, issue);
    if (slot?.pid !== process.pid) throw new Error(`slot of issue ${issue} is not held by this process`);
    writeSlot(dir, { ...slot, ...fields, ready: true });
  });
}

/**
 * @param {string} dir
 * @param {number} issue
 * @param {Partial<Slot>} fields
 * @returns {Slot}
 */
export function updateSlot(dir, issue, fields) {
  const updated = changeSlot(dir, issue, (slot) => ({ ...slot, ...fields }));
  if (!updated) throw new Error(`slot of issue ${issue} is not held`);
  return updated;
}

/**
 * @param {string} dir
 * @param {number} issue
 * @param {(slot: Slot) => Slot | undefined} change
 * @returns {Slot | undefined}
 */
export function changeSlot(dir, issue, change) {
  return withLock(dir, () => {
    const slot = findSlot(dir, issue);
    const changed = slot && change(slot);
    if (changed) writeSlot(dir, changed);
    return changed;
  });
}

/**
 * @param {string} gitCommonDir
 * @param {string} stateDir
 * @returns {string}
 */
export function stopPath(gitCommonDir, stateDir) {
  return join(gitCommonDir, stateDir, 'STOP');
}

/**
 * @param {string} path
 * @returns {{ at: string } | undefined}
 */
export function readStop(path) {
  return readJson(path);
}

/**
 * @param {string} path
 * @returns {{ at: string }}
 */
export function writeStop(path) {
  mkdirSync(dirname(path), { recursive: true });
  const stop = { at: new Date().toISOString() };
  try {
    writeFileSync(path, JSON.stringify(stop), { flag: 'wx' });
    return stop;
  } catch (error) {
    const held = hasCode(error, 'EEXIST') ? readStop(path) : undefined;
    if (!held) throw error;
    return held;
  }
}

/**
 * @param {string} path
 * @returns {boolean}
 */
export function clearStop(path) {
  return remove(path);
}

/**
 * @param {string} gitCommonDir
 * @param {string} stateDir
 * @returns {string}
 */
export function pausePath(gitCommonDir, stateDir) {
  return join(gitCommonDir, stateDir, 'PAUSE');
}

/**
 * @param {string} path
 * @returns {Pause | undefined}
 */
export function readPause(path) {
  return readJson(path);
}

/**
 * @param {string} path
 * @param {string} reason
 * @returns {Pause}
 */
export function writePause(path, reason) {
  mkdirSync(dirname(path), { recursive: true });
  const record = { at: new Date().toISOString(), reason };
  try {
    writeFileSync(path, JSON.stringify(record), { flag: 'wx' });
    return record;
  } catch (error) {
    const held = hasCode(error, 'EEXIST') ? readPause(path) : undefined;
    if (!held) throw error;
    return held;
  }
}

/**
 * @param {string} path
 * @returns {boolean}
 */
export function clearPause(path) {
  return remove(path);
}

/**
 * @param {string} path
 * @param {number} issue
 * @returns {Pause}
 */
function allowPause(path, issue) {
  const record = readPause(path);
  if (!record) throw new Error('not paused');
  const allowed = { ...record, allow: issue };
  const tmp = tempPath(dirname(path), 'PAUSE');
  writeFileSync(tmp, JSON.stringify(allowed));
  renameSync(tmp, path);
  return allowed;
}

/**
 * @param {Pause} record
 * @returns {string}
 */
export function pauseLine({ at, reason, allow }) {
  return `paused since ${at}: ${reason}${allow === undefined ? '' : `, allows #${allow}`}`;
}

/**
 * @param {string} gitCommonDir
 * @param {string} stateDir
 * @returns {string}
 */
export function holdPath(gitCommonDir, stateDir) {
  return join(gitCommonDir, stateDir, 'HOLD');
}

/**
 * @param {string} path
 * @returns {Hold | undefined}
 */
export function readHold(path) {
  return readJson(path);
}

/**
 * @param {string} path
 * @param {number[]} issues
 * @param {string} [at]
 * @returns {Hold}
 */
export function writeHold(path, issues, at = new Date().toISOString()) {
  mkdirSync(dirname(path), { recursive: true });
  const record = { at, issues: [...new Set(issues)].sort((a, b) => a - b) };
  const tmp = tempPath(dirname(path), 'HOLD');
  writeFileSync(tmp, JSON.stringify(record));
  renameSync(tmp, path);
  return record;
}

/**
 * @param {string} path
 * @param {Hold} [read]
 * @returns {boolean}
 */
export function clearHold(path, read) {
  if (read !== undefined) {
    const current = readHold(path);
    if (current?.at !== read.at || current.issues.join() !== read.issues.join()) return false;
  }
  return remove(path);
}

/**
 * @param {Hold} record
 * @returns {string}
 */
export function holdLine({ at, issues }) {
  return `hold since ${at}: ${issues.map((issue) => `#${issue}`).join(' ')}`;
}

/**
 * @param {string} gitCommonDir
 * @param {string} stateDir
 * @returns {string}
 */
export function queuePath(gitCommonDir, stateDir) {
  return join(gitCommonDir, stateDir, 'QUEUE');
}

/**
 * @param {string} path
 * @returns {number[]}
 */
export function readQueue(path) {
  /** @type {Queue | undefined} */
  const queue = readJson(path);
  return queue?.issues ?? [];
}

/**
 * @param {string} dir
 * @param {string} path
 * @param {(issues: number[]) => number[]} change
 * @returns {number[]}
 */
function changeQueue(dir, path, change) {
  return withLock(dir, () => {
    const issues = change(readQueue(path));
    if (issues.length === 0) {
      remove(path);
      return issues;
    }
    mkdirSync(dirname(path), { recursive: true });
    const tmp = tempPath(dirname(path), 'QUEUE');
    writeFileSync(tmp, JSON.stringify({ issues, at: new Date().toISOString() }));
    renameSync(tmp, path);
    return issues;
  });
}

/**
 * @param {number[]} issues
 * @returns {string}
 */
function queueLine(issues) {
  return issues.length === 0 ? 'no queue' : `queue ${issues.map((issue) => `#${issue}`).join(' ')}`;
}

/**
 * @param {number} pid
 * @returns {boolean}
 */
export function isRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (hasCode(error, 'ESRCH')) return false;
    if (hasCode(error, 'EPERM')) return true;
    throw error;
  }
}

/**
 * @param {Slot} held
 * @param {string} branch
 * @param {boolean} reserved
 * @param {boolean} worktree
 * @returns {{ status: 'claimed' | 'rerun' | 'continued' } | undefined}
 */
function heldDecision(held, branch, reserved, worktree) {
  if (held.branch !== branch || isRunning(held.pid)) return undefined;
  if (!held.ready && !(held.reserved && !reserved)) return { status: worktree && held.phase !== undefined ? 'continued' : 'rerun' };
  if (!held.ready) return { status: worktree ? 'continued' : 'claimed' };
  return worktree ? { status: 'continued' } : undefined;
}

/**
 * @param {number} issue
 * @param {Slot} held
 * @returns {{ status: 'refused', reason: string }}
 */
function refusal(issue, held) {
  return { status: 'refused', reason: `issue ${issue} is held by ${held.branch}, ${held.ready ? 'ready' : 'starting'}` };
}

/**
 * @param {string} dir
 * @param {Slot[]} stale
 * @returns {number[]}
 */
function reap(dir, stale) {
  /** @type {number[]} */
  const reaped = [];
  for (const old of stale) {
    const current = findSlot(dir, old.issue);
    if (current && current.pid === old.pid && current.claimedAt === old.claimedAt) {
      recordTab(dir, current);
      remove(slotPath(dir, old.issue));
      if (current.phase === 'merged')
        appendLog(dirname(dir), {
          time: new Date().toISOString(),
          action: 'release',
          issue: old.issue,
          reason: 'merged',
          evidence: 'phase merged, reaped by a claim',
        });
      if (current.group !== undefined) startWait(dir, current.group);
      reaped.push(old.issue);
    }
  }
  return reaped;
}

/**
 * @param {Slot[]} slots
 * @param {number} issue
 * @param {string} branch
 * @param {number} slotCap
 * @param {boolean} [reserved]
 * @param {boolean} [worktree]
 * @returns {Decision}
 */
export function decide(slots, issue, branch, slotCap, reserved = false, worktree = false) {
  const held = slots.find((slot) => slot.issue === issue);
  if (held) return heldDecision(held, branch, reserved, worktree) ?? refusal(issue, held);
  if (slots.length >= slotCap) return { status: 'refused', reason: `${slots.length} of ${slotCap} slots are held`, full: true };
  return { status: worktree ? 'continued' : 'claimed' };
}

/**
 * @param {Slot | undefined} held
 * @param {'claimed' | 'rerun' | 'continued'} status
 * @param {number} issue
 * @param {string} branch
 * @param {boolean} reserved
 * @returns {Slot}
 */
function claimedSlot(held, status, issue, branch, reserved) {
  if (held && status === 'rerun') return { ...held, ...(reserved && { reserved }) };
  if (held && status === 'continued') {
    const { reserved: _reserved, ...kept } = held;
    return { ...kept, ready: false };
  }
  return {
    issue,
    branch,
    claimedAt: new Date().toISOString(),
    ready: false,
    pid: process.pid,
    ...(reserved && { reserved }),
    ...(held?.terminal && { terminal: held.terminal }),
  };
}

/**
 * @param {string} dir
 * @returns {Groups}
 */
export function readGroups(dir) {
  return readJson(join(dirname(dir), 'groups.json')) ?? {};
}

/**
 * @param {Slot[]} slots
 * @param {number} issue
 * @param {number} slotCap
 * @param {string | undefined} key
 * @param {Groups} groups
 * @returns {number}
 */
export function slotNumber(slots, issue, slotCap, key, groups) {
  const held = slots.find((slot) => slot.issue === issue);
  if (held?.number !== undefined) return held.number;
  const taken = new Set(slots.map((slot) => slot.number));
  const counts = (/** @type {string} */ other) =>
    other !== key && groups[other]?.turnAt !== undefined && (!other.startsWith('issue:') || slots.some((slot) => slot.group === other));
  const otherHomes = new Set(Object.entries(groups).flatMap(([other, { home: otherHome }]) => (counts(other) ? [otherHome] : [])));
  const home = key === undefined ? undefined : groups[key]?.home;
  const yields = key?.startsWith('issue:') && otherHomes.has(home);
  if (home !== undefined && home <= slotCap && !taken.has(home) && !yields) return home;
  for (let number = 1; number <= slotCap; number++) {
    if (!taken.has(number) && !otherHomes.has(number)) return number;
  }
  let number = 1;
  while (taken.has(number)) number++;
  return number;
}

/**
 * @param {string} dir
 * @param {number} issue
 * @returns {Decision | undefined}
 */
export function pauseRefusal(dir, issue) {
  const paused = readPause(join(dirname(dir), 'PAUSE'));
  return paused && paused.allow !== issue ? { status: 'refused', reason: pauseLine(paused) } : undefined;
}

/**
 * @param {string} dir
 * @param {number} issue
 * @param {string} branch
 * @param {(slot: Slot) => boolean} isStale
 * @param {number} slotCap
 * @param {boolean} [reserved]
 * @param {string} [sessionId]
 * @param {boolean} [worktree]
 * @param {{ key: string, name: string }} [group]
 * @returns {Decision}
 */
export function claim(dir, issue, branch, isStale, slotCap, reserved = false, sessionId = undefined, worktree = false, group = undefined) {
  const refused = pauseRefusal(dir, issue);
  if (refused) return refused;
  const stale = listSlots(dir).filter((slot) => isStale(slot));
  return withLock(dir, () => {
    const reaped = reap(dir, stale);
    const slots = listSlots(dir);
    const result = decide(slots, issue, branch, slotCap, reserved, worktree);
    if (result.status !== 'refused') {
      const held = slots.find((slot) => slot.issue === issue);
      const groups = readGroups(dir);
      const key = held ? held.group : group?.key;
      const number = slotNumber(slots, issue, slotCap, key, groups);
      writeSlot(dir, {
        ...claimedSlot(held, result.status, issue, branch, reserved),
        number,
        ...(key && { group: key }),
        pid: process.pid,
        ...(sessionId && { sessionId }),
      });
      if (group && group.key === key) writeHome(dir, { groups, group, slots, held, issue, number });
      if (!held) remove(join(dirname(dir), `${PROPOSAL}.json`));
    }
    return withReaped(result, reaped);
  });
}

/**
 * @param {Decision} result
 * @param {number[]} reaped
 * @returns {Decision}
 */
function withReaped(result, reaped) {
  return reaped.length > 0 ? { ...result, reaped } : result;
}

/**
 * @param {string} dir
 * @param {{ groups: Groups, group: { key: string, name: string }, slots: Slot[], held: Slot | undefined, issue: number, number: number }} claimed
 */
function writeHome(dir, { groups, group, slots, held, issue, number }) {
  const firstOfGroup = held?.number === undefined && !slots.some((slot) => slot.issue !== issue && slot.group === group.key);
  const home = firstOfGroup ? number : groups[group.key]?.home;
  writeState(dirname(dir), 'groups', { ...groups, [group.key]: { ...groups[group.key], name: group.name, ...(home !== undefined && { home }) } });
}

/**
 * @param {string} dir
 * @param {number} issue
 * @param {{ name: string }[]} labels
 * @param {{ key: string, name: string }} group
 * @param {string} priority
 * @returns {{ key: string, name: string } | undefined}
 */
export function claimGroup(dir, issue, labels, group, priority) {
  const state = dirname(dir);
  if (labels.some((label) => label.name === priority)) return undefined;
  if (readQueue(join(state, 'QUEUE')).includes(issue)) return undefined;
  if (readPause(join(state, 'PAUSE'))?.allow === issue) return undefined;
  return group;
}

const TURN_FIELDS = /** @type {const} */ (['turnAt', 'waitAt']);

/**
 * @param {string} dir
 * @param {Groups} before
 * @param {Groups} after
 */
export function writeTurns(dir, before, after) {
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  const changed = keys.filter((key) => TURN_FIELDS.some((field) => before[key]?.[field] !== after[key]?.[field]));
  if (changed.length === 0) return;
  withLock(dir, () => {
    const groups = readGroups(dir);
    for (const key of changed) groups[key] = mergeTurn(groups[key], before[key], after[key]);
    writeState(dirname(dir), 'groups', groups);
  });
}

/**
 * @param {import('./groups.mjs').GroupEntry | undefined} file
 * @param {import('./groups.mjs').GroupEntry | undefined} before
 * @param {import('./groups.mjs').GroupEntry | undefined} after
 * @returns {import('./groups.mjs').GroupEntry}
 */
function mergeTurn(file, before, after) {
  const name = file?.name ?? after?.name;
  const entry = { ...file, ...(name !== undefined && { name }) };
  for (const field of TURN_FIELDS) {
    const value = after?.[field];
    if (value === before?.[field] || entry[field] !== before?.[field]) continue;
    if (value === undefined) delete entry[field];
    else entry[field] = value;
  }
  return entry;
}

/**
 * @param {string} branch
 * @returns {string}
 */
export function worktreeFolder(branch) {
  const folder = branch.replaceAll('/', '+');
  return ['', '.', '..'].includes(folder) ? `+${folder}` : folder;
}

/**
 * @param {string} mainRoot
 * @param {string} branch
 * @returns {string}
 */
export function worktreePath(mainRoot, branch) {
  return join(mainRoot, '.claude/worktrees', worktreeFolder(branch));
}

/**
 * @param {string[]} command
 * @param {string} [cwd]
 * @param {number} [maxBuffer]
 * @returns {string}
 */
export function readCommand(command, cwd, maxBuffer) {
  const [file, ...args] = /** @type {[string, ...string[]]} */ (command);
  return execFileSync(file, args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    ...(maxBuffer !== undefined && { maxBuffer }),
  }).trim();
}

const SERVER_ERROR = /\bHTTP 5\d\d\b/;
const READ_ATTEMPTS = 3;
const READ_RETRY_MS = 2000;

/**
 * @param {string[]} command
 * @param {string} [cwd]
 * @param {number} [maxBuffer]
 * @returns {string}
 */
export function retryingRead(command, cwd, maxBuffer) {
  const [file, ...args] = /** @type {[string, ...string[]]} */ (command);
  if (file !== 'gh') return readCommand(command, cwd, maxBuffer);
  for (let attempt = 1; ; attempt += 1) {
    const { status, stdout, stderr, error } = spawnSync(file, args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      ...(maxBuffer !== undefined && { maxBuffer }),
    });
    if (error) throw error;
    if (status === 0) {
      process.stderr.write(stderr);
      return stdout.trim();
    }
    if (attempt === READ_ATTEMPTS || !SERVER_ERROR.test(stderr)) throw new Error(`${stderr.trim()}\nCommand failed: ${command.join(' ')}`.trim());
    sleep(READ_RETRY_MS);
  }
}

/**
 * @param {(command: string[]) => string} read
 * @returns {string}
 */
export function gitCommonDir(read) {
  return read(['git', 'rev-parse', '--path-format=absolute', '--git-common-dir']);
}

/**
 * @param {(command: string[]) => string} read
 * @param {(issue: number) => string} issueState
 * @returns {(slot: Slot) => boolean}
 */
export function staleLookup(read, issueState) {
  /** @type {string[] | undefined} */
  let worktrees;
  return (slot) => {
    if (!slot.reserved && !isRunning(slot.pid)) {
      worktrees ??= read(['git', 'worktree', 'list', '--porcelain']).split('\n');
      const branchLine = `branch refs/heads/${slot.branch}`;
      const folder = `/${worktreeFolder(slot.branch)}`;
      const listed = worktrees.some((line) => line === branchLine || (line.startsWith('worktree ') && line.endsWith(folder)));
      if (!listed) return true;
    }
    return issueState(slot.issue) !== 'OPEN';
  };
}

/**
 * @param {(command: string[]) => string} read
 * @returns {import('./adapters/index.mjs').Exec}
 */
export function readOnlyExec(read) {
  return {
    read,
    write: (command) => {
      throw new Error(`read-only: ${command.join(' ')}`);
    },
  };
}

/**
 * @param {(command: string[]) => string} read
 * @param {string} root
 * @returns {import('./adapters/index.mjs').Exec}
 */
export function writingExec(read, root) {
  return { read, write: (command, cwd = root) => readCommand(command, cwd) };
}

/**
 * @param {string} dir
 * @param {number} issue
 * @param {string | undefined} phase
 * @param {(command: string[]) => string} read
 * @param {Record<string, string | undefined>} env
 * @param {string | undefined} terminal
 * @returns {string}
 */
function recordPhase(dir, issue, phase, read, env, terminal) {
  if (phase !== undefined && !PHASES.includes(phase)) throw new Error(`phase ${phase} is not in PHASES: ${PHASES.join(', ')}`);
  const sessionId = env.CLAUDE_CODE_SESSION_ID;
  const slot = changeSlot(dir, issue, (current) => {
    const passed = current.passed ?? (current.phase ? [current.phase] : []);
    return {
      ...current,
      ...(phase && {
        phase,
        passed: passed.includes(phase) ? passed : [...passed, phase],
        turns: 0,
        nudges: 0,
        resumes: 0,
        askedAt: undefined,
        askedFor: undefined,
      }),
      ...(sessionId && { sessionId }),
      ...(terminal && { terminal }),
      head: read(['git', 'rev-parse', 'HEAD']),
      phaseAt: new Date().toISOString(),
    };
  });
  if (!slot) throw new Error(`slot of issue ${issue} is not held`);
  return slot.phase ?? 'no phase';
}

/**
 * @typedef {{
 *   config: import('./config.mjs').FlowConfig,
 *   root: string,
 *   configPath: string | undefined,
 *   dryRun: boolean,
 *   wait: boolean,
 *   first: boolean,
 *   json: boolean,
 *   commonDir: string,
 *   dir: string,
 *   read: (command: string[], maxBuffer?: number) => string,
 *   env: Record<string, string | undefined>,
 *   adapters: () => ReturnType<typeof createAdapters>,
 *   writeTracker: () => import('./adapters/index.mjs').Tracker,
 *   writeRunner: () => import('./adapters/index.mjs').Runner,
 *   estimate: number,
 *   ledgers: string[],
 *   pollMs: number,
 *   timeout: number,
 * }} Context
 */

/**
 * @param {import('./adapters/index.mjs').Sessions} sessions
 * @returns {ReturnType<import('./adapters/index.mjs').Sessions['list']> | undefined}
 */
export function readSessions(sessions) {
  try {
    return sessions.list();
  } catch {
    return undefined;
  }
}

/**
 * @param {Slot} slot
 * @param {string} mainRoot
 * @param {ReturnType<import('./adapters/index.mjs').Sessions['list']> | undefined} list
 * @param {number} now
 * @returns {string}
 */
export function stateOf(slot, mainRoot, list, now) {
  const startRunning = !slot.ready && !slot.reserved && isRunning(slot.pid);
  return slotState(slot, worktreePath(mainRoot, slot.branch), list, now, startRunning);
}

/**
 * @param {Slot[]} slots
 * @param {string[]} states
 * @param {string} flowCli
 * @returns {string[]}
 */
export function orphanLines(slots, states, flowCli) {
  return slots.flatMap((slot, index) =>
    states[index] === 'orphan' ? [`#${slot.issue} ${slot.branch} claimed ${slot.claimedAt}: node ${flowCli} release ${slot.issue}`] : [],
  );
}

/**
 * @param {{ status: 'refused', reason: string, full?: true }} result
 * @param {Slot[]} slots
 * @param {string} commonDir
 * @param {import('./adapters/index.mjs').Sessions} sessions
 * @param {string | undefined} ownId
 * @returns {string}
 */
export function refusalText(result, slots, commonDir, sessions, ownId) {
  if (!result.full) return result.reason;
  const list = readSessions(sessions);
  if (!sessionsKnown(list, ownId)) return `${result.reason}\nsession state unknown: run outside the sandbox`;
  const now = Date.now();
  const states = slots.map((slot) => stateOf(slot, dirname(commonDir), list, now));
  return [result.reason, ...orphanLines(slots, states, flowPath)].join('\n');
}

/**
 * @param {Context} context
 * @returns {string}
 */
function status({ config, commonDir, dir, read, env, adapters, json }) {
  const slots = listSlots(dir);
  const list = readSessions(adapters().sessions);
  const known = sessionsKnown(list, env.CLAUDE_CODE_SESSION_ID);
  const stop = readStop(stopPath(commonDir, config.stateDir));
  const paused = readPause(pausePath(commonDir, config.stateDir));
  const hold = readHold(holdPath(commonDir, config.stateDir));
  const queued = readQueue(queuePath(commonDir, config.stateDir));
  const now = Date.now();
  const stored = readGroups(dir);
  const groups = Object.keys(stored)
    .filter((key) => stored[key]?.turnAt !== undefined)
    .sort()
    .map((key) => ({
      key,
      name: stored[key]?.name,
      home: stored[key]?.home,
      slots: slots.filter((slot) => slot.group === key).length,
    }));
  const states = slots.map((slot) => stateOf(slot, dirname(commonDir), known ? list : undefined, now));
  if (json) return JSON.stringify(statusJson({ config, commonDir, slots, states, stored, paused, hold, now }));
  /** @type {StatusFacts | undefined} */
  const facts = readJson(join(commonDir, config.stateDir, `${STATUS_FACTS}.json`));
  /** @type {Proposal | undefined} */
  const proposal = readJson(join(commonDir, config.stateDir, `${PROPOSAL}.json`));
  return [
    `${slots.length} of ${config.slotCap} slots`,
    ...(stop ? [`stopped since ${stop.at}`] : []),
    ...(paused ? [pauseLine(paused)] : []),
    ...(hold ? [holdLine(hold)] : []),
    ...(queued.length > 0 ? [queueLine(queued)] : []),
    ...(known ? [] : ['session state unknown: run outside the sandbox']),
    ...groups.map((group) => `group #${group.key.slice(group.key.indexOf(':') + 1)} ${group.name ?? '-'} slots ${group.slots}`),
    ...slots.map((slot, index) =>
      formatRow(
        slot,
        states[index] ?? '-',
        collectFacts(slot, worktreePath(dirname(commonDir), slot.branch), read),
        now,
        slot.sessionId !== undefined && slot.sessionId === env.CLAUDE_CODE_SESSION_ID,
      ),
    ),
    ...listNamedLocks(join(commonDir, config.stateDir)).map((lock) => `lock ${lock.name} ${namedLockText(lock)}`),
    ...(facts?.next && 'skipped' in facts.next ? facts.next.skipped : []).map(({ issue, cause }) => `skip #${issue} ${cause}`),
    ...(facts?.owner ?? []).map(({ issue, title, blocks }) => `owner #${issue} blocks ${blocks.length} ${title}`.trimEnd()),
    ...(facts?.approvals ?? []).map(({ issue, title }) => `approval #${issue} ${title}`.trimEnd()),
    ...(facts?.parked ?? []).map(({ issue, title }) => `parked #${issue} ${title}`.trimEnd()),
    ...(facts?.failedPulls ?? []).map(({ number, title, checks }) => `pr #${number} failed checks ${checks.join(', ')}: ${title}`),
    ...(proposal ? proposalParts(proposal) : []).map((part) => `proposal ${part}`),
  ].join('\n');
}

/**
 * @param {{ config: import('./config.mjs').FlowConfig, commonDir: string, slots: Slot[], states: string[], stored: Groups, paused: Pause | undefined, hold: Hold | undefined, now: number }} facts
 */
function statusJson({ config, commonDir, slots, states, stored, paused, hold, now }) {
  const stateRoot = join(commonDir, config.stateDir);
  /** @type {StatusFacts | undefined} */
  const facts = readJson(join(stateRoot, `${STATUS_FACTS}.json`));
  /** @type {Queue | undefined} */
  const queue = readJson(queuePath(commonDir, config.stateDir));
  /** @type {Proposal | undefined} */
  const proposal = readJson(join(stateRoot, `${PROPOSAL}.json`));
  const locks = listNamedLocks(stateRoot);
  const shown = slots.map((slot, index) => {
    const issue = facts?.issues[slot.issue];
    return {
      ...slot,
      state: states[index],
      title: issue?.title,
      group: slot.group ?? issue?.group,
      passed: slot.passed ?? (slot.phase ? [slot.phase] : []),
      question: slot.question === undefined ? undefined : firstQuestion(slot.question),
      stalled: stalledSince(slot, states[index] ?? '?', config.stallMinutes * 60000, now),
    };
  });
  const parents = facts?.parents ?? [];
  const keys = new Set([
    ...parents.map((parent) => parent.key),
    ...Object.keys(stored).filter((key) => stored[key]?.turnAt !== undefined),
    ...shown.flatMap((slot) => (slot.group === undefined ? [] : [slot.group])),
  ]);
  const groups = [...keys].sort().map((key) => {
    const number = Number(key.slice(key.indexOf(':') + 1));
    const parent = parents.find((entry) => entry.key === key);
    const chain = (parent?.chain ?? []).map(({ issue, title, state }) => {
      const slot = slots.find((record) => record.issue === issue);
      if (slot) return { issue, title, state: 'slot', slot: slot.number };
      return state === 'CLOSED' ? { issue, title, state: 'done' } : { issue, title };
    });
    return {
      key,
      number,
      name: stored[key]?.name ?? parent?.title ?? facts?.issues[number]?.title,
      home: stored[key]?.home,
      turnAt: stored[key]?.turnAt,
      waitAt: stored[key]?.waitAt,
      slots: slots.filter((slot) => slot.group === key).length,
      chain,
    };
  });
  return {
    slotCap: config.slotCap,
    factsAt: facts?.at,
    phases: PHASES,
    pause: paused,
    hold,
    queue,
    ...(locks.length > 0 && { locks }),
    next: facts?.next ?? { issue: null, title: null, reason: 'no tick yet' },
    ...(facts?.owner && { owner: facts.owner }),
    ...(facts?.approvals && { approvals: facts.approvals }),
    ...(facts?.parked && { parked: facts.parked }),
    ...(proposal && { proposal }),
    slots: shown,
    groups,
  };
}

/**
 * @param {Context} context
 * @param {number | undefined} issue
 * @returns {string}
 */
function paused({ config, commonDir, wait, pollMs }, issue) {
  const path = pausePath(commonDir, config.stateDir);
  for (;;) {
    const record = readPause(path);
    if (!record) return 'not paused';
    if (issue !== undefined && record.allow === issue) return `allowed #${issue}`;
    if (!wait) throw new PrintedError(pauseLine(record));
    sleep(pollMs);
  }
}

/**
 * @typedef {{ worktree: boolean, dirty?: boolean, head?: string, ahead?: number }} ShutdownFacts
 */

/**
 * @param {Slot} slot
 * @param {string} state
 * @param {() => ShutdownFacts} facts
 * @returns {{ settled: boolean, cause: string }}
 */
function shutdownRow(slot, state, facts) {
  if (state === 'busy') return { settled: false, cause: 'busy' };
  if (state === 'starting' || state === 'resuming') return { settled: false, cause: state };
  if (state === 'orphan' || slot.question !== undefined) return { settled: true, cause: state };
  const { worktree, dirty, head, ahead = 0 } = facts();
  if (!worktree) return { settled: true, cause: state };
  if (dirty) return { settled: false, cause: 'uncommitted' };
  if (slot.head === undefined ? ahead > 0 : head !== slot.head) return { settled: false, cause: 'commit after phase' };
  return { settled: true, cause: state };
}

/**
 * @param {Slot} slot
 * @param {string} worktree
 * @param {(command: string[]) => string} read
 * @param {string} baseRef
 * @returns {ShutdownFacts}
 */
function shutdownFacts(slot, worktree, read, baseRef) {
  if (!existsSync(worktree)) return { worktree: false };
  const tracked = ['status', '--porcelain', '--untracked-files=no', '--ignore-submodules=all'];
  if (read(['git', '-c', 'core.fsmonitor=false', '-C', worktree, ...tracked]) !== '') return { worktree: true, dirty: true };
  if (slot.head !== undefined) return { worktree: true, head: read(['git', '-C', worktree, 'rev-parse', 'HEAD']) };
  return { worktree: true, ahead: Number(read(['git', '-C', worktree, 'rev-list', '--count', `${baseRef}..HEAD`])) };
}

/**
 * @param {Context} context
 * @returns {string}
 */
function stopNow(context) {
  return logCommand(context, 'stop', null, `stopped since ${writeStop(stopPath(context.commonDir, context.config.stateDir)).at}`);
}

/**
 * @param {Context} context
 * @returns {string}
 */
function stopWait(context) {
  const { config, commonDir, dir, read, env, adapters, pollMs, timeout } = context;
  const { sessions } = adapters();
  const unknown = 'session state unknown: run outside the sandbox';
  const knownList = () => {
    const list = readSessions(sessions);
    return sessionsKnown(list, env.CLAUDE_CODE_SESSION_ID) ? list : undefined;
  };
  let list = knownList();
  if (list === undefined) throw new PrintedError(unknown);
  stopNow(context);
  const mainRoot = dirname(commonDir);
  const end = Date.now() + timeout * 60000;
  const tag = (/** @type {Slot} */ slot) => `${slot.number ?? '-'} #${slot.issue} ${slot.phase ?? '-'}`;
  for (;;) {
    const now = Date.now();
    const known = list;
    const rows = listSlots(dir).map((slot) => {
      const state = stateOf(slot, mainRoot, known, now);
      const worktree = worktreePath(mainRoot, slot.branch);
      return { slot, state, ...shutdownRow(slot, state, () => shutdownFacts(slot, worktree, read, config.baseRef)) };
    });
    if (rows.every((row) => row.settled)) {
      logCommand(context, 'stop-wait', null, 'safe');
      return ['safe to shut down', ...rows.map((row) => `slot ${tag(row.slot)} ${row.state}`)].join('\n');
    }
    if (Date.now() >= end) {
      logCommand(context, 'stop-wait', null, 'timeout');
      const working = rows.filter((row) => !row.settled).map((row) => `working slot ${tag(row.slot)} ${row.cause}`);
      throw new PrintedError([`still working after ${timeout} min`, ...working].join('\n'), 2);
    }
    sleep(pollMs);
    list = knownList();
    if (list === undefined) {
      logCommand(context, 'stop-wait', null, 'unknown');
      throw new PrintedError(unknown);
    }
  }
}

/**
 * @param {string} question
 * @returns {string}
 */
function firstQuestion(question) {
  try {
    return JSON.parse(question).questions[0].question;
  } catch {
    return question.split('\n')[0] ?? '';
  }
}

/**
 * @param {Context} context
 * @param {number} issue
 * @returns {string}
 */
function next({ commonDir, dir, read, env, adapters, config }, issue) {
  const held = findSlot(dir, issue);
  const wait = held ? undefined : findWait(stateHome(commonDir, env), issue);
  const slot = held ?? wait;
  if (!slot) throw new Error(`slot of issue ${issue} is not held`);
  const worktree = worktreePath(dirname(commonDir), slot.branch);
  const facts = collectFacts(slot, worktree, read, adapters().tracker);
  const ahead = slot.phase === undefined && facts.worktree && Number(read(['git', '-C', worktree, 'rev-list', '--count', `${config.baseRef}..HEAD`]));
  return [
    `step ${nextStep(slot, { ...facts, ...(ahead && { ahead }) })}`,
    `worktree ${facts.worktree ? worktree : '-'}`,
    `branch ${slot.branch}`,
    `pr ${facts.pr}`,
    ...(wait?.answer ? [`answer ${wait.answer}`] : slot.question ? [`question ${slot.question}`] : []),
  ].join('\n');
}

/**
 * @param {number} ms
 * @param {string} timeZone
 * @returns {string}
 */
export function calendarDay(ms, timeZone) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
}

/**
 * @param {{ path: string, entries: { id: string, reserved: number, actual?: number }[] }[]} ledgers
 * @param {string} day
 * @param {string} timeZone
 * @returns {number}
 */
export function daySpend(ledgers, day, timeZone) {
  let spend = 0;
  for (const { path, entries } of ledgers) {
    for (const entry of entries) {
      const stamp = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(\d{3})Z-/.exec(entry.id);
      if (!stamp) throw new Error(`${path}: entry ${entry.id} has no run timestamp`);
      const [year, month, date, hour, minute, second, ms] = /** @type {[number, number, number, number, number, number, number]} */ (
        stamp.slice(1).map(Number)
      );
      if (calendarDay(Date.UTC(year, month - 1, date, hour, minute, second, ms), timeZone) === day) spend += entry.actual ?? entry.reserved;
    }
  }
  return spend;
}

/**
 * @param {number} amount
 * @returns {string}
 */
function usd(amount) {
  return `${amount.toFixed(4)} USD`;
}

/**
 * @param {number} estimate
 * @param {number} spend
 * @param {import('./config.mjs').FlowConfig['cost']} cost
 * @param {number} now
 * @returns {string}
 */
export function costVerdict(estimate, spend, cost, now) {
  const pastDay = spend + estimate > cost.dayLimit;
  if (estimate > cost.runLimit) {
    const day = pastDay ? ` The day spend ${usd(spend)} plus the estimate also passes ${usd(cost.dayLimit)}.` : '';
    return `ask: the estimate ${usd(estimate)} is above ${usd(cost.runLimit)}.${day} Ask the owner with the estimate.`;
  }
  if (pastDay) {
    const [year, month, date] = /** @type {[number, number, number]} */ (calendarDay(now, cost.timeZone).split('-').map(Number));
    const nextDay = new Date(Date.UTC(year, month - 1, date + 1)).toISOString().slice(0, 10);
    return `wait: the day spend ${usd(spend)} plus the estimate ${usd(estimate)} passes ${usd(cost.dayLimit)}. Wait for ${nextDay} in ${cost.timeZone} or an owner answer.`;
  }
  return 'run';
}

/**
 * @param {string} dir
 * @returns {string[]}
 */
function folderLedgers(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(dir, entry.name, 'ledger.json'));
  } catch (error) {
    if (hasCode(error, 'ENOENT')) return [];
    throw error;
  }
}

/**
 * @param {Context} context
 * @returns {string}
 */
function costCheck({ config, commonDir, estimate, ledgers }) {
  const paths = [...new Set([...folderLedgers(join(dirname(commonDir), config.cost.ledgers)), ...ledgers].map((path) => resolve(path)))];
  const read = paths.map((path) => ({ path, entries: readJson(path) ?? [] }));
  const now = Date.now();
  return costVerdict(estimate, daySpend(read, calendarDay(now, config.cost.timeZone), config.cost.timeZone), config.cost, now);
}

/**
 * @param {string} stateRoot
 * @param {import('./tick.mjs').LogEntry} entry
 */
export function appendLog(stateRoot, entry) {
  mkdirSync(stateRoot, { recursive: true });
  appendFileSync(join(stateRoot, 'log.jsonl'), `${JSON.stringify(entry)}\n`);
}

/**
 * @param {{ commonDir: string, config: { stateDir: string } }} context
 * @param {string} action
 * @param {number | null} issue
 * @param {string} reason
 * @returns {string}
 */
function logCommand({ commonDir, config }, action, issue, reason) {
  appendLog(join(commonDir, config.stateDir), { time: new Date().toISOString(), action, issue, reason, evidence: '' });
  return reason;
}

/**
 * @param {string} stateRoot
 * @returns {import('./tick.mjs').LogEntry[]}
 */
export function readLog(stateRoot) {
  let text;
  try {
    text = readFileSync(join(stateRoot, 'log.jsonl'), 'utf8');
  } catch (error) {
    if (hasCode(error, 'ENOENT')) return [];
    throw error;
  }
  return text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line));
}

/**
 * @param {string} stateRoot
 * @param {string} name
 * @param {unknown} value
 */
export function writeState(stateRoot, name, value) {
  mkdirSync(stateRoot, { recursive: true });
  const tmp = tempPath(stateRoot, name);
  writeFileSync(tmp, JSON.stringify(value));
  renameSync(tmp, join(stateRoot, `${name}.json`));
}

const WATCH_FACTS = 'watch-facts';
const STATUS_FACTS = 'status-facts';
const PROPOSAL = 'proposal';
const UPKEEP = 'upkeep';
const UPKEEP_BATCH = 'upkeep-batch';
const WATCH = 'watch';
export const OWNER_WATCH = 'owner-watch';
export const LOOP = 'loop';
export const CHANNEL = 'orchestrator';
const OUTBOX = 'outbox';
const WATCH_LOCK = { issue: null, branch: WATCH };
const PROPOSAL_LISTS = 'proposal needs value and unblock lists with at most 3 entries each and at least 1 entry in total';
const PROPOSAL_ENTRY = 'proposal entry needs a positive integer issue and a one-line reason';

/**
 * @typedef {{ number: number, title: string, state: string }} SubIssue
 * @typedef {{
 *   at: string,
 *   next: import('./tick.mjs').NextPick | undefined,
 *   owner?: import('./tick.mjs').OwnerBlocker[],
 *   approvals?: import('./tick.mjs').Approval[],
 *   parked?: import('./tick.mjs').ParkedIssue[],
 *   ownerQueue?: import('./tick.mjs').OwnerEntry[],
 *   failedPulls?: import('./tick.mjs').FailedPull[],
 *   issues: Record<string, { title: string | undefined, group: string }>,
 *   parents: { key: string, number: number, title: string | undefined, chain: { issue: number, title: string, state: string }[] }[],
 * }} StatusFacts
 * @typedef {{ issue: number, reason: string }} ProposalEntry
 * @typedef {{ value: ProposalEntry[], unblock: ProposalEntry[] }} ProposalLists
 * @typedef {ProposalLists & { at: string, spell: string }} Proposal
 */

/**
 * @param {ProposalLists} lists
 * @returns {string[]}
 */
function proposalParts({ value, unblock }) {
  /** @type {[string, ProposalEntry[]][]} */
  const criteria = [
    ['value', value],
    ['unblock', unblock],
  ];
  return criteria.flatMap(([criterion, entries]) =>
    entries.length === 0 ? [`${criterion} none`] : entries.map(({ issue, reason }) => `${criterion} #${issue} ${reason}`),
  );
}

/**
 * @param {unknown} list
 * @returns {ProposalEntry[]}
 */
function proposalEntries(list) {
  return /** @type {unknown[]} */ (list).map((entry) => {
    const { issue, reason } = /** @type {{ issue?: unknown, reason?: unknown }} */ (entry ?? {});
    if (typeof issue !== 'number' || !Number.isInteger(issue) || issue <= 0) throw new PrintedError(PROPOSAL_ENTRY);
    if (typeof reason !== 'string' || reason.trim() === '' || /[\r\n]/.test(reason)) throw new PrintedError(PROPOSAL_ENTRY);
    return { issue, reason };
  });
}

/**
 * @param {unknown} input
 * @param {Record<string, unknown>} open
 * @returns {ProposalLists}
 */
function proposalLists(input, open) {
  const { value, unblock } = /** @type {{ value?: unknown, unblock?: unknown }} */ (input ?? {});
  if (!Array.isArray(value) || !Array.isArray(unblock) || value.length > 3 || unblock.length > 3 || value.length + unblock.length === 0)
    throw new PrintedError(PROPOSAL_LISTS);
  const lists = { value: proposalEntries(value), unblock: proposalEntries(unblock) };
  const closed = [...lists.value, ...lists.unblock].find(({ issue }) => !Object.hasOwn(open, String(issue)));
  if (closed) throw new PrintedError(`#${closed.issue} is not open`);
  return lists;
}

/**
 * @param {SubIssue[]} subIssues
 * @param {Record<number, { blockedBy?: number[] }>} scopes
 * @returns {SubIssue[]}
 */
export function chainOrder(subIssues, scopes) {
  const open = subIssues.filter((issue) => issue.state !== 'CLOSED');
  const placed = subIssues.filter((issue) => issue.state === 'CLOSED');
  while (open.length > 0) {
    const pending = open.map((issue) => issue.number);
    const index = open.findIndex((issue) => !(scopes[issue.number]?.blockedBy ?? []).some((blocker) => pending.includes(blocker)));
    if (index === -1) return [...placed, ...open];
    placed.push(...open.splice(index, 1));
  }
  return placed;
}

/**
 * @param {Pick<import('./tick.mjs').TickState, 'scopes' | 'parents'>} facts
 * @param {import('./tick.mjs').NextPick | undefined} next
 * @param {import('./tick.mjs').OwnerBlocker[]} owner
 * @param {number} now
 * @param {import('./tick.mjs').Approval[]} approvals
 * @param {import('./tick.mjs').ParkedIssue[]} parked
 * @param {import('./tick.mjs').OwnerEntry[]} ownerQueue
 * @param {import('./tick.mjs').FailedPull[]} failedPulls
 * @returns {StatusFacts}
 */
function statusFacts({ scopes, parents }, next, owner, now, approvals, parked, ownerQueue, failedPulls) {
  return {
    at: new Date(now).toISOString(),
    next,
    ...(owner.length > 0 && { owner }),
    ...(approvals.length > 0 && { approvals }),
    ...(parked.length > 0 && { parked }),
    ...(ownerQueue.length > 0 && { ownerQueue }),
    ...(failedPulls.length > 0 && { failedPulls }),
    issues: Object.fromEntries(
      Object.entries(scopes).map(([number, issue]) => [number, { title: issue.title, group: issue.group?.key ?? `issue:${number}` }]),
    ),
    parents: parents.map((parent) => ({
      key: `parent:${parent.number}`,
      number: parent.number,
      title: parent.title,
      chain: chainOrder(parent.subIssues ?? [], scopes).map(({ number, title, state }) => ({ issue: number, title, state })),
    })),
  };
}

/**
 * @param {import('./adapters/index.mjs').Sessions} sessions
 * @returns {string | undefined}
 */
function readLoginExpiry(sessions) {
  try {
    return sessions.loginExpiresAt();
  } catch {
    return undefined;
  }
}

const TREE_READ_BUFFER = 256 * 1024 * 1024;

/**
 * @param {string} porcelain
 * @returns {{ issue: number, branch: string, path: string }[]}
 */
export function issueWorktrees(porcelain) {
  return porcelain.split('\n\n').flatMap((block) => {
    const lines = block.split('\n');
    const path = lines.find((line) => line.startsWith('worktree '))?.slice('worktree '.length);
    const branch = lines.find((line) => line.startsWith('branch refs/heads/'))?.slice('branch refs/heads/'.length);
    if (path === undefined || branch === undefined) return [];
    try {
      return [{ issue: parseBranch(branch, '').issue, branch, path }];
    } catch {
      return [];
    }
  });
}

/**
 * @param {(command: string[], maxBuffer?: number) => string} read
 * @param {string} porcelain
 * @returns {Record<string, string>}
 */
function worktreeTrees(read, porcelain) {
  const paths = porcelain
    .split('\n')
    .filter((line) => line.startsWith('worktree '))
    .map((line) => line.slice('worktree '.length));
  return Object.fromEntries(
    paths.map((path) => {
      if (!existsSync(path)) return [path, '-'];
      const parts = [
        ['rev-parse', 'HEAD'],
        ['status', '--porcelain', '--ignore-submodules=all'],
        ['diff-index', '-p', '--ignore-submodules=all', 'HEAD'],
      ].map((args) => read(['git', '-c', 'core.fsmonitor=false', '--no-optional-locks', '-C', path, ...args], TREE_READ_BUFFER));
      return [path, createHash('sha256').update(parts.join('\0')).digest('hex')];
    }),
  );
}

const DEPLOY_JOB_READS = 5;

/**
 * @param {import('./config.mjs').FlowConfig} config
 * @param {import('./adapters/index.mjs').Tracker} tracker
 * @param {import('./tick.mjs').Notices} notices
 * @returns {import('./tick.mjs').DeployReads | undefined}
 */
function deployReads({ ownerQueue: { deployWorkflow }, baseRef }, tracker, { runs: cached = {}, deployFailures = {} }) {
  if (deployWorkflow === undefined) return undefined;
  const runs = tracker.workflowRuns(deployWorkflow, baseRef.slice(baseRef.indexOf('/') + 1));
  const jobsOf = (/** @type {number} */ id) => {
    const { attempt, jobs } = tracker.runJobs(id);
    return { attempt, jobs: Object.fromEntries(jobs.map((job) => [job.name, job.conclusion])) };
  };
  const key = (/** @type {import('./adapters/index.mjs').WorkflowRun} */ run) => `${run.id}:${run.attempt}`;
  const fresh = Object.fromEntries(
    runs
      .filter((run) => run.status === 'completed' && !Object.hasOwn(cached, key(run)))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, DEPLOY_JOB_READS)
      .map((run) => [key(run), jobsOf(run.id).jobs]),
  );
  const listed = new Set(runs.map((run) => run.id));
  const outside = new Set(
    Object.values(deployFailures)
      .map((failure) => failure.id)
      .filter((id) => !listed.has(id)),
  );
  return { runs, fresh, recheck: Object.fromEntries([...outside].map((id) => [id, jobsOf(id)])) };
}

/**
 * @param {Context} context
 * @param {Slot[]} slots
 * @param {ReturnType<typeof createAdapters>} adapters
 * @param {Hold | undefined} hold
 * @param {import('./tick.mjs').Notices} notices
 */
function trackerFacts({ config, read, commonDir }, slots, { tracker, sessions }, hold, notices) {
  const order = JSON.parse(read([...config.orderCommand.trim().split(/\s+/), '--json']));
  const queued = readQueue(queuePath(commonDir, config.stateDir));
  const scopes = tracker.scopes();
  const blocked = (hold?.issues ?? []).filter((number) => {
    const issue = scopes.find((candidate) => candidate.number === number);
    return (
      issue !== undefined &&
      !slots.some((slot) => slot.issue === number) &&
      ![config.labels.parked, config.labels.question].some((label) => issue.labels.includes(label)) &&
      blockerProblem(tracker.blockers(number)) !== null
    );
  });
  const parents = tracker.openParents();
  const isParent = (/** @type {number} */ number) => parents.some((parent) => parent.number === number);
  const worktrees = read(['git', 'worktree', 'list', '--porcelain']);
  const refs = {
    worktrees,
    local: read(['git', 'branch', '--format=%(refname:short)']),
    remote: read(['git', 'branch', '-r', '--format=%(refname:short)']),
  };
  const roles = tracker.authorRoles();
  const names = { parked: config.labels.parked, question: config.labels.question, inProgress: config.board.inProgress };
  /** @type {Map<number, string>} */
  const startProblems = new Map();
  for (const issue of scopes) {
    const problem = isParent(issue.number) ? null : startProblem({ ...issue, role: roles[issue.number] }, refs, names);
    if (problem !== null) startProblems.set(issue.number, problem);
  }
  /** @type {{ number: number, title: string, cause: string }[]} */
  const orderSkipped = (order.skipped ?? []).map((/** @type {{ number: number, title: string, cause: string }} */ entry) => ({
    number: entry.number,
    title: entry.title,
    cause: startProblems.get(entry.number) ?? entry.cause,
  }));
  const listed = new Set(orderSkipped.map((entry) => entry.number));
  const ordered = order.issues.map((/** @type {{ number: number }} */ issue) => issue.number);
  const tickOnly = new Set(
    [...ordered, ...[...startProblems.keys()].sort((a, b) => a - b)].filter((number) => startProblems.has(number) && !listed.has(number)),
  );
  const skipped = [
    ...orderSkipped,
    ...[...tickOnly].map((number) => ({
      number,
      title: scopes.find((issue) => issue.number === number)?.title ?? '',
      cause: /** @type {string} */ (startProblems.get(number)),
    })),
  ];
  const outside = queued.filter((number) => scopes.some((issue) => issue.number === number) && !slots.some((slot) => slot.issue === number));
  /** @type {Record<number, string>} */
  const queueProblems = {};
  for (const number of outside) {
    const issue = tracker.issue(number);
    const problem =
      authorProblem(roles[number]) ??
      claimProblem(issue, '') ??
      blockerProblem(tracker.blockers(number)) ??
      branchProblem(number, refs) ??
      boardProblem(issue.projectItems, config.board.inProgress) ??
      (isParent(number) ? 'has sub-issues' : null);
    if (problem !== null) queueProblems[number] = problem;
  }
  const assigned = scopes.filter((issue) => issue.assigned).map((issue) => issue.number);
  return {
    blocked,
    queue: order.issues.filter((/** @type {{ number: number }} */ issue) => !startProblems.has(issue.number) && !isParent(issue.number)),
    queued,
    queueProblems,
    skipped,
    closable: order.closable,
    planning: order.planning ?? [],
    parents,
    loginExpiresAt: readLoginExpiry(sessions),
    labels: Object.fromEntries(slots.map((slot) => [slot.issue, tracker.issue(slot.issue).labels.map((label) => label.name)])),
    scopes: Object.fromEntries(
      scopes.map((issue) => [
        issue.number,
        { title: issue.title, scope: issue.scope, labels: issue.labels, group: issue.group, blockedBy: issue.blockedBy },
      ]),
    ),
    assigned,
    trees: worktreeTrees(read, worktrees),
    claims: issueWorktrees(worktrees).filter((claim) => assigned.includes(claim.issue) && existsSync(claim.path)),
    pullRequests: tracker.openPullRequests(),
    deploy: deployReads(config, tracker, notices),
    issues: scopes,
    roles,
  };
}

/**
 * @param {Context} context
 * @param {string} stateRoot
 * @param {{ known: boolean, log: import('./tick.mjs').LogEntry[], issues: import('./upkeep.mjs').UpkeepIssue[], roles: Record<number, string>, slots: Slot[], now: number, reader: import('./adapters/index.mjs').Tracker }} state
 * @returns {ReturnType<typeof planUpkeep> | undefined}
 */
function runUpkeep(context, stateRoot, { known, log, issues, roles, slots, now, reader }) {
  if (!known || openBlock(log) !== undefined) return undefined;
  const time = new Date(now).toISOString();
  const result = planUpkeep({
    issues,
    slotted: slots.map((slot) => slot.issue),
    stored: readJson(join(stateRoot, `${UPKEEP}.json`)) ?? null,
    parkedLabel: context.config.labels.parked,
    time,
    collaborators: issues.map((issue) => issue.number).filter((number) => collaboratorRoles.includes(roles[number] ?? '')),
  });
  if (result.fixes.length === 0) return result;
  const tracker = context.writeTracker();
  /** @type {Map<number, boolean>} */
  const trusted = new Map();
  for (const { issue, blocker } of result.fixes) {
    if (!trusted.has(issue)) trusted.set(issue, authorProblem(reader.authorRole(issue)) === null);
    if (!trusted.get(issue)) continue;
    tracker.addBlocker(issue, blocker);
    tracker.comment(issue, fixComment(blocker));
    appendLog(stateRoot, { time, action: 'upkeep', issue, reason: 'link', evidence: `blocked by #${blocker}` });
  }
  return result;
}

/**
 * @param {string} stateRoot
 * @param {string} dir
 * @param {ReturnType<typeof planUpkeep> | undefined} upkeep
 * @param {string[]} lines
 * @returns {string[]}
 */
function storeUpkeep(stateRoot, dir, upkeep, lines) {
  if (upkeep === undefined) return lines;
  if (upkeep.changed) {
    withLock(dir, () => {
      /** @type {UpkeepState | undefined} */
      const current = readJson(join(stateRoot, `${UPKEEP}.json`));
      for (const [number, entry] of Object.entries(upkeep.state.issues)) {
        const judged = current?.issues[number]?.judged;
        if (judged !== undefined && (current?.issues[number]?.key === entry.key || judged === entry.key)) entry.judged = judged;
      }
      writeState(stateRoot, UPKEEP, upkeep.state);
    });
  }
  return upkeep.count > 0 ? [...lines, `${UPKEEP} ${upkeep.count}`] : lines;
}

/**
 * @typedef {import('./upkeep.mjs').UpkeepState} UpkeepState
 * @typedef {import('./upkeep.mjs').UpkeepIssue} UpkeepIssue
 */

/**
 * @param {string} text
 * @returns {string}
 */
function collapsed(text) {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * @param {UpkeepIssue[]} issues
 * @param {number} number
 * @param {number} blocker
 * @param {string} parkedLabel
 * @returns {string | null}
 */
function cycleRefusal(issues, number, blocker, parkedLabel) {
  if (!closesCycle(issues, number, blocker)) return null;
  if (number === blocker) return `cycle #${number}`;
  const linked = issues.map((issue) => (issue.number === number ? { ...issue, blockedBy: [...issue.blockedBy, blocker] } : issue));
  const { state } = planUpkeep({ issues: linked, slotted: [], stored: null, parkedLabel, time: '' });
  const findings = state.issues[String(number)]?.findings ?? [];
  return /** @type {import('./upkeep.mjs').UpkeepFinding} */ (findings.find((finding) => finding.rule === 'cycle')).evidence;
}

/**
 * @param {Context} context
 * @param {number} number
 * @param {string} reason
 * @param {string} evidence
 * @param {((tracker: import('./adapters/index.mjs').Tracker) => void) | undefined} write
 * @param {string} [comment]
 */
function upkeepWrite({ commonDir, config, writeTracker }, number, reason, evidence, write, comment = evidence) {
  if (write) {
    const tracker = writeTracker();
    write(tracker);
    tracker.comment(number, upkeepComment(reason, comment));
  }
  appendLog(join(commonDir, config.stateDir), { time: new Date().toISOString(), action: UPKEEP, issue: number, reason, evidence });
}

/**
 * @param {Context} context
 * @param {UpkeepIssue} issue
 * @param {number} blocker
 * @param {string} reason
 * @returns {string}
 */
function linkBlocker(context, issue, blocker, reason) {
  if (!context.dryRun)
    upkeepWrite(context, issue.number, 'link', `Blocked by #${blocker}. ${reason}`, (tracker) => tracker.addBlocker(issue.number, blocker));
  issue.blockedBy.push(blocker);
  return `#${issue.number} blocked by #${blocker}`;
}

/**
 * @param {Context} context
 * @param {string[]} args
 * @param {string} usage
 * @returns {string}
 */
function linkCommand(context, args, usage) {
  const [number, blocker] = [Number(args[0]), Number(args[1])];
  const reason = args[2] ?? '';
  if (args.length !== 3 || ![number, blocker].every((value) => Number.isInteger(value) && value > 0) || reason.trim() === '') throw new Error(usage);
  const issues = context.adapters().tracker.scopes();
  const closed = [number, blocker].find((value) => !issues.some((issue) => issue.number === value));
  if (closed !== undefined) throw new PrintedError(`#${closed} not open`);
  const issue = /** @type {UpkeepIssue} */ (issues.find((candidate) => candidate.number === number));
  if (issue.blockedBy.includes(blocker)) return `#${number} already blocked by #${blocker}`;
  const cycle = cycleRefusal(issues, number, blocker, context.config.labels.parked);
  if (cycle !== null) throw new PrintedError(cycle);
  return linkBlocker(context, issue, blocker, reason);
}

/**
 * @param {string} file
 * @param {number[]} listed
 * @returns {ReturnType<typeof verdictList>}
 */
function readVerdicts(file, listed) {
  try {
    return verdictList(JSON.parse(readFileSync(resolve(file), 'utf8')), listed);
  } catch (error) {
    if (error instanceof SyntaxError || (error instanceof Error && error.message === VERDICT_SHAPE)) throw new PrintedError(VERDICT_SHAPE);
    throw error;
  }
}

/**
 * @param {Context} context
 * @param {number} number
 * @param {string} evidence
 * @returns {string}
 */
function noChange(context, number, evidence) {
  if (!context.dryRun) upkeepWrite(context, number, 'keep', evidence, undefined);
  return `#${number} ${evidence}`;
}

/**
 * @param {Context} context
 * @param {UpkeepIssue} issue
 * @param {number} target
 * @param {string} evidence
 * @param {UpkeepIssue[]} issues
 * @returns {{ refusal: string } | { line: string }}
 */
function linkAction(context, issue, target, evidence, issues) {
  if (!issues.some((candidate) => candidate.number === target)) return { refusal: `blocker #${target} not open` };
  if (!collapsed(issue.body).includes(collapsed(evidence))) return { refusal: 'quote not in body' };
  if (!new RegExp(`#${target}(?!\\d)`).test(evidence)) return { refusal: `quote does not name #${target}` };
  if (issue.blockedBy.includes(target)) return { line: noChange(context, issue.number, `already blocked by #${target}`) };
  const cycle = cycleRefusal(issues, issue.number, target, context.config.labels.parked);
  if (cycle !== null) return { refusal: cycle };
  return { line: linkBlocker(context, issue, target, `"${evidence}"`) };
}

/**
 * @param {Context} context
 * @param {UpkeepIssue} issue
 * @param {{ action: string, blocker?: number, evidence: string }} verdict
 * @param {UpkeepIssue[]} issues
 * @returns {{ refusal: string } | { line: string }}
 */
function verdictAction(context, issue, { action, blocker, evidence }, issues) {
  const parked = context.config.labels.parked;
  if (action === 'link') return linkAction(context, issue, /** @type {number} */ (blocker), evidence, issues);
  if (action === 'keep') {
    if (!context.dryRun) upkeepWrite(context, issue.number, action, evidence, undefined);
    return { line: `#${issue.number} keep` };
  }
  const add = action === 'park';
  if (issue.labels.includes(parked) === add) return { line: noChange(context, issue.number, `${action} unchanged`) };
  if (!context.dryRun) {
    const comment = add ? PARK_COMMENT : UNPARK_COMMENT;
    upkeepWrite(context, issue.number, action, evidence, (tracker) => tracker.label(issue.number, parked, add), comment);
  }
  issue.labels = add ? [...issue.labels, parked] : issue.labels.filter((label) => label !== parked);
  return { line: `#${issue.number} ${action}` };
}

/**
 * @param {import('./upkeep.mjs').UpkeepEntry | undefined} entry
 * @param {UpkeepIssue | undefined} issue
 * @param {boolean} judged
 * @param {boolean} slotted
 * @param {boolean} changed
 * @returns {string | null}
 */
function verdictGate(entry, issue, judged, slotted, changed) {
  if (!entry || entry.findings.length === 0 || !issue) return 'not flagged';
  if (judged) return 'judged';
  if (slotted) return 'slotted';
  if (changed) return 'changed';
  return null;
}

/**
 * @param {import('./adapters/index.mjs').Tracker} tracker
 * @param {{ issue: number, action: string }} verdict
 * @returns {string | null}
 */
function authorRefusal(tracker, { issue, action }) {
  return action === 'keep' ? null : authorProblem(tracker.authorRole(issue));
}

/**
 * @param {Context} context
 * @param {string} file
 * @returns {string}
 */
function applyCommand(context, file) {
  const { commonDir, config, dir, dryRun } = context;
  const stateRoot = join(commonDir, config.stateDir);
  /** @type {Record<string, string> | undefined} */
  const batch = readJson(join(stateRoot, `${UPKEEP_BATCH}.json`));
  if (batch === undefined) throw new PrintedError('no upkeep batch');
  const listed = Object.keys(batch).map(Number);
  const verdicts = readVerdicts(file, listed);
  /** @type {UpkeepState | undefined} */
  const stored = readJson(join(stateRoot, `${UPKEEP}.json`));
  const slotted = listSlots(dir).map((slot) => slot.issue);
  const { tracker } = context.adapters();
  const issues = tracker.scopes();
  const fresh = keysOf(issues);
  /** @type {Map<number, string | undefined>} */
  const judged = new Map();
  /** @type {string[]} */
  const lines = [];
  /**
   * @param {number} number
   * @param {string} reason
   * @param {string} evidence
   */
  const refuse = (number, reason, evidence) => {
    if (!dryRun) appendLog(stateRoot, { time: new Date().toISOString(), action: 'upkeep-refused', issue: number, reason, evidence });
    lines.push(`#${number} refused ${reason}`);
  };
  /**
   * @param {number} number
   * @returns {string | null}
   */
  const gate = (number) => {
    const entry = stored?.issues[String(number)];
    const printed = batch[String(number)];
    const issue = issues.find((candidate) => candidate.number === number);
    const changed = entry?.key !== printed || fresh.get(number) !== printed;
    const result = verdictGate(entry, issue, judged.has(number) || entry?.judged !== undefined, slotted.includes(number), changed);
    if (result === 'changed' && entry?.key === printed) judged.set(number, printed);
    return result;
  };
  for (const verdict of verdicts) {
    const refusal = gate(verdict.issue);
    if (refusal !== null) {
      refuse(verdict.issue, refusal, verdict.evidence);
      continue;
    }
    judged.set(verdict.issue, undefined);
    const author = authorRefusal(tracker, verdict);
    const issue = /** @type {UpkeepIssue} */ (issues.find((candidate) => candidate.number === verdict.issue));
    const result = author !== null ? { refusal: author } : verdictAction(context, issue, verdict, issues);
    if ('refusal' in result) refuse(verdict.issue, result.refusal, verdict.evidence);
    else lines.push(result.line);
  }
  for (const number of listed.filter((value) => !verdicts.some((verdict) => verdict.issue === value))) {
    const refusal = gate(number);
    refuse(number, refusal ?? 'no verdict', '');
    if (refusal === null) judged.set(number, undefined);
  }
  if (!dryRun) markJudged(stateRoot, dir, batch, judged, keysOf(issues));
  return lines.join('\n');
}

/**
 * @param {string} stateRoot
 * @param {string} dir
 * @param {Record<string, string>} batch
 * @param {Map<number, string | undefined>} judged
 * @param {Map<number, string>} keys
 */
function markJudged(stateRoot, dir, batch, judged, keys) {
  if (judged.size === 0) return;
  withLock(dir, () => {
    /** @type {UpkeepState | undefined} */
    const current = readJson(join(stateRoot, `${UPKEEP}.json`));
    if (!current) return;
    for (const [number, value] of judged) {
      const entry = current.issues[String(number)];
      const key = value ?? keys.get(number);
      if (entry && key !== undefined && [batch[String(number)], key].includes(entry.key)) entry.judged = key;
    }
    writeState(stateRoot, UPKEEP, current);
  });
}

/**
 * @param {string | undefined} command
 * @param {Context} context
 * @param {string[]} args
 * @param {string} usage
 * @returns {string | undefined}
 */
function upkeepCommand(command, context, args, usage) {
  if (command !== UPKEEP) return undefined;
  const [sub, ...rest] = args;
  if (sub === 'link') return linkCommand(context, rest, usage);
  if (sub === 'apply' && rest.length === 1 && rest[0]) return applyCommand(context, rest[0]);
  if (sub !== undefined) throw new Error(usage);
  const stateRoot = join(context.commonDir, context.config.stateDir);
  /** @type {UpkeepState | undefined} */
  const stored = readJson(join(stateRoot, `${UPKEEP}.json`));
  const lines = stored ? upkeepLines(stored) : [];
  if (stored && lines.length > 0) writeState(stateRoot, UPKEEP_BATCH, upkeepBatch(stored));
  return lines.join('\n');
}

/**
 * @param {Context} context
 * @param {number[]} queued
 * @param {number[]} dequeue
 * @returns {number[]}
 */
function dropQueued({ commonDir, config, dir }, queued, dequeue) {
  if (dequeue.length > 0) changeQueue(dir, queuePath(commonDir, config.stateDir), (current) => current.filter((number) => !dequeue.includes(number)));
  return queued.filter((number) => !dequeue.includes(number));
}

/**
 * @param {string} stateRoot
 * @param {import('./tick.mjs').OwnerBlocker[] | undefined} owner
 * @returns {import('./tick.mjs').OwnerBlocker[]}
 */
function ownerFacts(stateRoot, owner) {
  if (owner !== undefined) return owner;
  /** @type {StatusFacts | undefined} */
  const stored = readJson(join(stateRoot, `${STATUS_FACTS}.json`));
  return stored?.owner ?? [];
}

/**
 * @param {string} stateRoot
 * @param {import('./tick.mjs').Approval[] | undefined} approvals
 * @returns {import('./tick.mjs').Approval[]}
 */
function approvalFacts(stateRoot, approvals) {
  if (approvals !== undefined) return approvals;
  /** @type {StatusFacts | undefined} */
  const stored = readJson(join(stateRoot, `${STATUS_FACTS}.json`));
  return stored?.approvals ?? [];
}

/**
 * @param {string} stateRoot
 * @param {import('./tick.mjs').ParkedIssue[] | undefined} parked
 * @returns {import('./tick.mjs').ParkedIssue[]}
 */
function parkedFacts(stateRoot, parked) {
  if (parked !== undefined) return parked;
  /** @type {StatusFacts | undefined} */
  const stored = readJson(join(stateRoot, `${STATUS_FACTS}.json`));
  return stored?.parked ?? [];
}

/**
 * @param {string} stateRoot
 * @param {import('./tick.mjs').OwnerEntry[] | undefined} entries
 * @returns {import('./tick.mjs').OwnerEntry[]}
 */
function ownerQueueFacts(stateRoot, entries) {
  if (entries !== undefined) return entries;
  /** @type {StatusFacts | undefined} */
  const stored = readJson(join(stateRoot, `${STATUS_FACTS}.json`));
  return stored?.ownerQueue ?? [];
}

/**
 * @param {string} stateRoot
 * @param {import('./tick.mjs').FailedPull[] | undefined} pulls
 * @returns {import('./tick.mjs').FailedPull[]}
 */
function failedPullFacts(stateRoot, pulls) {
  if (pulls !== undefined) return pulls;
  /** @type {StatusFacts | undefined} */
  const stored = readJson(join(stateRoot, `${STATUS_FACTS}.json`));
  return stored?.failedPulls ?? [];
}

/**
 * @param {string | undefined} text
 * @param {number} now
 * @returns {{ text: string, count: number }}
 */
export function renderOwner(text, now) {
  /** @type {StatusFacts | undefined} */
  const facts = text === undefined ? undefined : JSON.parse(text);
  const entries = facts?.ownerQueue ?? [];
  if (entries.length === 0) return { text: 'owner queue empty', count: 0 };
  return { text: entries.map((entry) => ownerLine(entry, now)).join('\n'), count: entries.length };
}

/**
 * @param {Pick<Context, 'config' | 'commonDir' | 'env' | 'pollMs' | 'writeRunner'>} context
 * @param {{ print: (text: string) => void, warn: (text: string) => void, sleep: (ms: number) => void }} io
 * @returns {never}
 */
export function ownerWatchCommand({ config, commonDir, env, pollMs, writeRunner }, { print, warn, sleep }) {
  const stateRoot = join(commonDir, config.stateDir);
  writeState(stateRoot, OWNER_WATCH, { pid: process.pid, at: new Date().toISOString() });
  const runner = writeRunner();
  const terminal = runner.self(env);
  const path = join(stateRoot, `${STATUS_FACTS}.json`);
  return ownerWatch({
    read: () => readText(path),
    render: (text) => renderOwner(text, Date.now()),
    print,
    warn,
    ...(terminal === undefined ? {} : { rename: (/** @type {string} */ name) => runner.rename(terminal, name) }),
    sleep,
    pollMs,
  });
}

/**
 * @param {string} dir
 * @param {string | undefined} home
 * @param {string} stateRoot
 * @param {{ issue: number, questionAt: string }[]} due
 * @param {string} time
 */
function moveWaits(dir, home, stateRoot, due, time) {
  for (const { issue, questionAt } of due)
    if (releaseWaiting(dir, home, issue, questionAt))
      appendLog(stateRoot, { time, action: 'owner-wait', issue, reason: 'slot given back', evidence: `question at ${questionAt}` });
}

/**
 * @param {string} dir
 * @param {string | undefined} home
 * @param {string} stateRoot
 * @param {Pick<import('./tick.mjs').TickPlan, 'marks' | 'waitDrops'>} plan
 * @param {Slot[]} slots
 * @param {string} time
 */
function applyMarks(dir, home, stateRoot, { marks, waitDrops }, slots, time) {
  for (const { issue, fields } of marks)
    if (!changeSlot(dir, issue, (slot) => ({ ...slot, ...fields }))) changeWait(dir, home, issue, (wait) => ({ ...wait, ...fields }));
  for (const issue of waitDrops)
    if (removeWait(dir, home, issue))
      appendLog(stateRoot, {
        time,
        action: 'owner-wait',
        issue,
        reason: 'dropped',
        evidence: slots.some((slot) => slot.issue === issue) ? 'slot record held' : 'issue closed',
      });
}

/**
 * @typedef {{
 *   run: (argv: string[]) => import('./loop.mjs').RunResult,
 *   ask: (...args: [...Parameters<import('./loop.mjs').Judging['ask']>, folders: { cwd: string, addDirs?: string[] }]) => ReturnType<import('./loop.mjs').Judging['ask']>,
 *   sleep: (ms: number) => void,
 * }} LoopIo
 */

const SH_BUFFER = 256 * 1024 * 1024;
const FAILURE_TEXT = 300;
const FORWARD_AFTER = 3;

/**
 * @param {Pick<Context, 'config' | 'root'>} context
 * @returns {LoopIo}
 */
function loopIo({ config, root }) {
  return {
    run: (argv) => {
      const { status, stdout, stderr } = spawnSync(process.execPath, [flowPath, ...argv], { cwd: root, encoding: 'utf8', maxBuffer: SH_BUFFER });
      return { status: status ?? 1, stdout: status === 0 ? stdout : `${stdout}${stderr}` };
    },
    ask: (kind, input, schema, model, folders) =>
      judgeCall({
        exec: (command, args, options) => spawnSync(command, args, options),
        kind,
        model,
        input,
        schema,
        timeoutMs: config.stallMinutes * 60000,
        ...folders,
      }),
    sleep,
  };
}

/**
 * @param {Pick<Context, 'config' | 'commonDir' | 'configPath' | 'read' | 'env' | 'adapters' | 'writeRunner'>} context
 * @param {LoopIo} io
 * @returns {never}
 */
export function loopCommand({ config, commonDir, configPath, read, env, adapters, writeRunner }, { run, ask, sleep: wait }) {
  const home = writableHome(stateHome(commonDir, env));
  const stateRoot = join(commonDir, config.stateDir);
  const running = readJson(join(stateRoot, `${LOOP}.json`));
  if (running && isRunning(running.pid)) throw new Error(`loop already runs ${running.pid}`);
  writeState(stateRoot, LOOP, { pid: process.pid, at: new Date().toISOString() });
  const file = configPath === undefined ? undefined : resolve(configPath);
  const tabs = runnerWatch(run);
  const call = withConfig(tabs.run, file);
  const { sh, repo, roles } = loopTools(read, config, adapters);
  let box = readOutbox(readText(join(home, `${OUTBOX}.json`)));
  let unknown = false;
  const forward = (/** @type {string} */ line) => {
    if (line === 'unknown') unknown = true;
    box = line === 'unknown' ? addOnce(box, line) : addLine(box, line);
  };
  const judge = (/** @type {'candidate' | 'upkeep' | 'propose'} */ kind, /** @type {string[]} */ lines, /** @type {string[]} */ all) => {
    const folder = mkdtempSync(join(realpathSync(tmpdir()), 'flow-judge-'));
    try {
      const evidence = join(folder, 'evidence');
      mkdirSync(evidence);
      const tree = kind === 'candidate' ? exportTree(sh, config.baseRef, folder) : undefined;
      if (kind === 'candidate' && tree === undefined) {
        console.error('judge-failed conflicts');
        return;
      }
      const folders = tree === undefined ? { cwd: evidence } : { cwd: tree, addDirs: [evidence] };
      /** @type {import('./loop.mjs').Judging} */
      const deps = {
        call,
        sh,
        ask: (name, input, schema, model) => ask(name, input, schema, model, folders),
        write: (name, text) => {
          writeFileSync(join(evidence, name), text);
          return join(evidence, name);
        },
        roles,
        forward,
        config: { slotCap: config.slotCap, baseRef: config.baseRef, repo: repo(), parked: config.labels.parked },
      };
      if (kind === 'candidate') judgeCandidates(deps, lines, all);
      else if (kind === 'upkeep') judgeUpkeep(deps);
      else judgeProposal(deps, lines[0] ?? '');
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  };
  let first = true;
  let failures = 0;
  for (;;) {
    unknown = false;
    const failure = attempt(() => loopWake({ run: tabs.run, judge, forward, config: { file }, first }));
    if (failure !== undefined) {
      call(['note', 'flow-failed', '-', failure.command, failure.output]);
      failures += 1;
      if (!SERVER_ERROR.test(failure.output) || failures >= FORWARD_AFTER) {
        box = addOnce(box, `flow-failed ${failure.command} ${failure.output.replace(/\s+/g, ' ').slice(0, FAILURE_TEXT)}`);
      }
    } else if (!unknown) {
      box = endSpell(box);
      failures = 0;
    }
    box = addLine(box, tabs.endWake());
    box = deliverOutbox(box, {
      stateRoot,
      home,
      sessions: () => readSessions(adapters().sessions),
      runs: (terminal, sessions) => sessionForeground({ runner: writeRunner(), read }, terminal, sessions) !== undefined,
      send: (target, text) => writeRunner().send(target, text),
    });
    first = unknown || failure !== undefined;
    if (first) wait(config.idleWakeMinutes * 60000);
  }
}

/**
 * @param {() => ReturnType<typeof loopWake>} wake
 * @returns {{ command: string, output: string } | undefined}
 */
function attempt(wake) {
  try {
    const result = wake();
    return result.ok ? undefined : { command: result.command, output: result.output.trim() };
  } catch (error) {
    return { command: 'loop', output: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * @param {import('./loop.mjs').Judging['sh']} sh
 * @param {string} baseRef
 * @param {string} folder
 * @returns {string | undefined}
 */
function exportTree(sh, baseRef, folder) {
  const tree = join(folder, 'tree');
  const archive = join(folder, 'tree.tar');
  mkdirSync(tree);
  const exported =
    sh('git', ['archive', '--format=tar', '-o', archive, baseRef]).status === 0 && sh('tar', ['-xf', archive, '-C', tree]).status === 0;
  return exported ? tree : undefined;
}

/**
 * @param {(command: string[], maxBuffer?: number) => string} read
 * @param {import('./config.mjs').FlowConfig} config
 * @param {Context['adapters']} adapters
 */
function loopTools(read, config, adapters) {
  return {
    sh: (/** @type {string} */ command, /** @type {string[]} */ args) => {
      try {
        return { status: 0, stdout: read([command, ...args], SH_BUFFER) };
      } catch {
        return { status: 1, stdout: '' };
      }
    },
    roles: () => {
      try {
        return adapters().tracker.authorRoles();
      } catch {
        return undefined;
      }
    },
    repo: () => {
      const remote = baseRemote(read, config.baseRef);
      if (remote === undefined) throw new Error(`no git remote matches baseRef ${config.baseRef}`);
      return repositoryOf(read(['git', 'remote', 'get-url', remote])).nameWithOwner;
    },
  };
}

/**
 * @param {import('./loop.mjs').Outbox} box
 * @param {{ stateRoot: string, home: string, sessions: () => ReturnType<import('./adapters/index.mjs').Sessions['list']> | undefined, runs: (terminal: string, sessions: { pid: number }[]) => boolean, send: (terminal: string, text: string) => void }} channel
 * @returns {import('./loop.mjs').Outbox}
 */
function deliverOutbox(box, { stateRoot, home, sessions, runs, send }) {
  const log = (/** @type {string} */ action, /** @type {string} */ reason) =>
    appendLog(stateRoot, { time: new Date().toISOString(), action, issue: null, reason, evidence: '' });
  let next = box;
  try {
    const terminal = readJson(join(stateRoot, `${CHANNEL}.json`))?.terminal;
    const sent = flushOutbox(box, { sessions: sessions(), terminal, runs, send });
    next = sent.box;
    if (sent.message !== undefined) log('forward', sent.message);
  } catch (error) {
    log('forward-failed', error instanceof Error ? error.message : String(error));
  }
  writeState(home, OUTBOX, next);
  return next;
}

/**
 * @param {Context} context
 * @returns {string}
 */
function tick(context) {
  const { config, commonDir, dir, env } = context;
  const adapters = context.adapters();
  const stateRoot = join(commonDir, config.stateDir);
  const ownId = env.CLAUDE_CODE_SESSION_ID;
  const sessions = readSessions(adapters.sessions);
  const groups = readGroups(dir);
  const stop = readStop(stopPath(commonDir, config.stateDir));
  const log = readLog(stateRoot);
  const mainRoot = dirname(commonDir);
  const now = Date.now();
  const time = new Date(now).toISOString();
  const home = stateHome(commonDir, env);
  moveWaits(dir, home, stateRoot, dueWaits({ slots: listSlots(dir), sessions, stop, log, ownId, mainRoot }, config, now), time);
  const slots = listSlots(dir);
  const waits = listWaits(home);
  const known = sessionsKnown(sessions, ownId);
  const notices = readJson(join(stateRoot, 'notices.json')) ?? {};
  const tabs = listTabs(tabsDir(commonDir, config.stateDir));
  const pause = readPause(pausePath(commonDir, config.stateDir));
  const holdFile = holdPath(commonDir, config.stateDir);
  const hold = readHold(holdFile);
  const { issues, roles, ...facts } = known
    ? trackerFacts(context, slots, adapters, hold, notices)
    : {
        blocked: [],
        queue: [],
        queued: [],
        queueProblems: {},
        skipped: [],
        closable: [],
        planning: [],
        parents: [],
        loginExpiresAt: undefined,
        labels: {},
        scopes: {},
        assigned: [],
        trees: {},
        claims: [],
        pullRequests: [],
        deploy: undefined,
        issues: [],
        roles: {},
      };
  const pick = readJson(join(stateRoot, 'pick.json'));
  const plan = planTick({ slots, waits, tabs, stop, pause, hold, sessions, ...facts, groups, notices, log, ownId, mainRoot, pick }, config, now);
  const upkeep = runUpkeep(context, stateRoot, { known, log, issues, roles, slots: [...slots, ...waits], now, reader: adapters.tracker });
  const lifted = plan.lift && hold !== undefined && withLock(dir, () => clearHold(holdFile, hold));
  if (plan.lift && !lifted) return '';
  applyMarks(dir, home, stateRoot, plan, slots, time);
  if (plan.groups !== undefined) writeTurns(dir, groups, plan.groups);
  for (const entry of plan.log) appendLog(stateRoot, entry);
  const queued = dropQueued(context, facts.queued, plan.dequeue);
  if (JSON.stringify(plan.notices) !== JSON.stringify(notices)) writeState(stateRoot, 'notices', plan.notices);
  if (plan.pick !== undefined && plan.pick !== pick) writeState(stateRoot, 'pick', plan.pick);
  if (known && sessions !== undefined) {
    writeState(
      stateRoot,
      WATCH_FACTS,
      watchFacts(
        {
          slots,
          tabs,
          stop,
          pause,
          hold: lifted ? undefined : hold,
          queued,
          notices: plan.notices,
          sessions,
          loginExpiresAt: facts.loginExpiresAt,
          mainRoot,
        },
        config,
        now,
      ),
    );
    writeState(
      stateRoot,
      STATUS_FACTS,
      statusFacts(
        facts,
        plan.next,
        ownerFacts(stateRoot, plan.owner),
        now,
        approvalFacts(stateRoot, plan.approvals),
        parkedFacts(stateRoot, plan.parked),
        ownerQueueFacts(stateRoot, plan.ownerQueue),
        failedPullFacts(stateRoot, plan.failedPulls),
      ),
    );
  }
  return storeUpkeep(stateRoot, dir, upkeep, plan.lines).join('\n');
}

/**
 * @param {Context} context
 * @returns {string}
 */
function watch(context) {
  const { config, commonDir, dir, env, adapters, pollMs } = context;
  const { sessions } = adapters();
  const stateRoot = join(commonDir, config.stateDir);
  const self = { pid: process.pid, at: new Date().toISOString() };
  writeState(stateRoot, WATCH, self);
  const ownId = env.CLAUDE_CODE_SESSION_ID;
  const tabs = tabsDir(commonDir, config.stateDir);
  const stop = stopPath(commonDir, config.stateDir);
  const pause = pausePath(commonDir, config.stateDir);
  const hold = holdPath(commonDir, config.stateDir);
  const queue = queuePath(commonDir, config.stateDir);
  const noticesFile = join(commonDir, config.stateDir, 'notices.json');
  const result = watchLoop({
    saved: readJson(join(commonDir, config.stateDir, `${WATCH_FACTS}.json`)),
    read: () => {
      const list = readSessions(sessions);
      if (list === undefined || !sessionsKnown(list, ownId)) return undefined;
      const mainRoot = dirname(commonDir);
      const state = {
        slots: listSlots(dir),
        tabs: listTabs(tabs),
        stop: readStop(stop),
        pause: readPause(pause),
        hold: readHold(hold),
        queued: readQueue(queue),
        notices: readJson(noticesFile) ?? {},
        sessions: list,
        loginExpiresAt: readLoginExpiry(sessions),
      };
      return watchFacts({ ...state, mainRoot }, config, Date.now());
    },
    idleMs: config.idleWakeMinutes * 60 * 1000,
    pollMs,
    sleep,
    now: Date.now,
  });
  return withNamedLock(stateRoot, WATCH, WATCH_LOCK, () => {
    /** @type {{ pid: number, at: string } | undefined} */
    const current = readJson(join(stateRoot, `${WATCH}.json`));
    if (current?.pid !== self.pid || current.at !== self.at) {
      if (result === 'unknown') throw new PrintedError(result);
      return '';
    }
    const output = watchOutput(context, result, (lines) => writeState(stateRoot, WATCH, { ...self, lines }));
    writeState(stateRoot, WATCH, { ...self, lines: output });
    return output;
  });
}

/**
 * @param {Context} context
 * @param {string} result
 * @param {(lines: string) => void} save
 * @returns {string}
 */
function watchOutput(context, result, save) {
  try {
    if (result === 'unknown') throw new PrintedError(result);
    const text = tick(context);
    const lines = text === '' ? [] : text.split('\n');
    if (lines.length === 1 && lines[0] === 'unknown') throw new PrintedError('unknown');
    return quiet(lines) ? result : [result, ...lines].join('\n');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    save(error instanceof PrintedError && message === 'unknown' ? message : `failed ${collapsed(message)}`);
    throw error;
  }
}

/**
 * @param {Context} context
 * @returns {string}
 */
function watchMoved({ commonDir, config }) {
  const stateRoot = join(commonDir, config.stateDir);
  return withNamedLock(stateRoot, WATCH, WATCH_LOCK, () => {
    const path = join(stateRoot, `${WATCH}.json`);
    /** @type {{ pid: number, at: string, lines?: string } | undefined} */
    const moved = readJson(path);
    remove(path);
    if (moved?.lines !== undefined) return moved.lines;
    return moved !== undefined && isRunning(moved.pid) ? 'running' : '';
  });
}

/**
 * @param {string | undefined} command
 * @param {Context} context
 * @param {string[]} args
 * @param {string} usage
 * @returns {string | undefined}
 */
function pauseCommand(command, context, args, usage) {
  const path = pausePath(context.commonDir, context.config.stateDir);
  if (command === 'pause') {
    const reason = args.join(' ');
    if (reason.trim() === '') throw new Error(usage);
    const line = pauseLine(writePause(path, reason));
    logCommand(context, 'pause', null, reason);
    return line;
  }
  if (command === 'unpause') return logCommand(context, 'unpause', null, clearPause(path) ? 'unpaused' : 'not paused');
  if (command === 'paused') {
    const [issueArg = ''] = args;
    const issue = Number(issueArg);
    if (issueArg !== '-' && !(Number.isInteger(issue) && issue > 0)) throw new Error(usage);
    return paused(context, issueArg === '-' ? undefined : issue);
  }
  return undefined;
}

/**
 * @param {number[]} issues
 * @returns {string}
 */
function issueTags(issues) {
  return issues.map((issue) => `#${issue}`).join(' ');
}

/**
 * @param {string} path
 * @param {number[]} issues
 * @param {(reason: string) => void} log
 * @returns {string}
 */
function holdAdd(path, issues, log) {
  const current = readHold(path);
  const added = issues.filter((issue) => !current?.issues.includes(issue));
  if (current !== undefined && added.length === 0) {
    log('already held');
    return holdLine(current);
  }
  const hold = writeHold(path, [...(current?.issues ?? []), ...added], current?.at);
  log(issueTags(added));
  return holdLine(hold);
}

/**
 * @param {string} path
 * @param {number[]} issues
 * @param {(reason: string) => void} log
 * @returns {string}
 */
function holdRm(path, issues, log) {
  const current = readHold(path);
  if (current === undefined) {
    log('no hold');
    return 'no hold';
  }
  const removed = current.issues.filter((issue) => issues.includes(issue));
  if (removed.length === 0) {
    log('not held');
    return holdLine(current);
  }
  const left = current.issues.filter((issue) => !issues.includes(issue));
  if (left.length === 0) clearHold(path);
  const output = left.length === 0 ? 'hold cleared' : holdLine(writeHold(path, left, current.at));
  log(issueTags(removed));
  return output;
}

/**
 * @param {string | undefined} command
 * @param {Context} context
 * @param {string[]} args
 * @param {string} usage
 * @returns {string | undefined}
 */
function holdCommand(command, context, args, usage) {
  if (command !== 'hold') return undefined;
  const { commonDir, config, dir } = context;
  const path = holdPath(commonDir, config.stateDir);
  const entry = (/** @type {string} */ action) => (/** @type {string} */ reason) => {
    logCommand(context, action, null, reason);
  };
  if (args.length === 1 && args[0] === 'clear')
    return withLock(dir, () => {
      const cleared = clearHold(path);
      entry('hold-clear')(cleared ? 'cleared' : 'no hold');
      return cleared ? 'hold cleared' : 'no hold';
    });
  const [verb = '', ...rest] = args;
  const change = verb === 'add' || verb === 'rm';
  const issues = [...new Set((change ? rest : args).map(Number))].sort((a, b) => a - b);
  if (issues.length === 0 || !issues.every((issue) => Number.isInteger(issue) && issue > 0)) throw new Error(usage);
  return withLock(dir, () => {
    if (verb === 'add') return holdAdd(path, issues, entry('hold-add'));
    if (verb === 'rm') return holdRm(path, issues, entry('hold-rm'));
    const hold = writeHold(path, issues);
    entry('hold')(issueTags(hold.issues));
    return holdLine(hold);
  });
}

/**
 * @param {string | undefined} command
 * @param {Context} context
 * @param {string[]} args
 * @param {string} usage
 * @returns {string | undefined}
 */
function queueCommand(command, { commonDir, config, dir, first }, args, usage) {
  if (command !== 'queue') return undefined;
  const path = queuePath(commonDir, config.stateDir);
  const stateRoot = join(commonDir, config.stateDir);
  const entry = (/** @type {string} */ action, /** @type {number | null} */ issue, /** @type {string} */ reason) =>
    appendLog(stateRoot, { time: new Date().toISOString(), action, issue, reason, evidence: '' });
  const [verb, arg] = args;
  const issue = Number(arg);
  if (args.length !== 2 || !Number.isInteger(issue) || issue <= 0) throw new Error(usage);
  if (verb === 'add') {
    const issues = changeQueue(dir, path, (current) => {
      if (!first && current.includes(issue)) return current;
      return first ? [issue, ...current.filter((number) => number !== issue)] : [...current, issue];
    });
    entry('queue-add', issue, first ? 'first' : 'last');
    return queueLine(issues);
  }
  if (verb === 'rm' && !first) {
    let found = false;
    const issues = changeQueue(dir, path, (current) => {
      found = current.includes(issue);
      return current.filter((number) => number !== issue);
    });
    entry('queue-rm', issue, found ? 'removed' : 'not queued');
    return queueLine(issues);
  }
  throw new Error(usage);
}

/**
 * @param {string | undefined} command
 * @param {Context} context
 * @param {string[]} args
 * @param {string} usage
 * @returns {string | undefined}
 */
function proposeCommand(command, { commonDir, config, dir }, args, usage) {
  if (command !== 'propose') return undefined;
  const [file] = args;
  if (args.length !== 1 || !file) throw new Error(usage);
  const stateRoot = join(commonDir, config.stateDir);
  return withLock(dir, () => {
    /** @type {string | undefined} */
    const spell = readJson(join(stateRoot, 'notices.json'))?.proposal;
    if (spell === undefined) throw new PrintedError('no free-slot spell');
    /** @type {Proposal | undefined} */
    const sent = readJson(join(stateRoot, `${PROPOSAL}.json`));
    if (sent?.spell === spell) throw new PrintedError(`proposal sent for spell ${spell}`);
    /** @type {StatusFacts | undefined} */
    const facts = readJson(join(stateRoot, `${STATUS_FACTS}.json`));
    const lists = proposalLists(JSON.parse(readFileSync(resolve(file), 'utf8')), facts?.issues ?? {});
    const at = new Date().toISOString();
    writeState(stateRoot, PROPOSAL, { at, spell, ...lists });
    const proposed = readLog(stateRoot).findLast((logged) => logged.action === 'propose' && Date.parse(logged.time) >= Date.parse(spell));
    const skips = proposed?.reason.includes(' | ') ? proposed.reason.slice(proposed.reason.indexOf(' | ')) : '';
    const reason = `${proposalParts(lists).join(' | ')}${skips}`;
    appendLog(stateRoot, { time: at, action: 'proposal', issue: null, reason, evidence: `spell ${spell}` });
    return `proposal ${reason}`;
  });
}

/**
 * @param {string | undefined} command
 * @param {Context} context
 * @param {string[]} args
 * @param {string} usage
 * @returns {string | undefined}
 */
function lockedCommand(command, { config, root, commonDir, read }, args, usage) {
  if (command !== 'locked') return undefined;
  const [name, issueArg = '', shell] = args;
  const issue = Number(issueArg);
  if (!name || !shell || (issueArg !== '-' && !(Number.isInteger(issue) && issue > 0))) throw new Error(usage);
  const owner = { issue: issueArg === '-' ? null : issue, branch: read(['git', 'branch', '--show-current']) };
  withNamedLock(join(commonDir, config.stateDir), name, owner, () => {
    const { status } = spawnSync('sh', ['-c', shell], { cwd: root, stdio: 'inherit' });
    if (status !== 0) throw new Error(`locked ${name} failed: exit ${status}`);
  });
  return `locked ${name} done`;
}

/**
 * @param {string | undefined} command
 * @param {Context} context
 * @returns {string | undefined}
 */
function gate(command, { config, root, commonDir, env, read }) {
  if (command !== 'gate') return undefined;
  if (read(['git', 'status', '--porcelain']) !== '') throw new Error('gate needs a clean tree: commit first');
  const sha = read(['git', 'rev-parse', 'HEAD']);
  const passes = join(writableHome(stateHome(commonDir, env)), 'gate');
  if (readJson(join(passes, `${sha}.json`))?.result === 'pass') return `gate pass ${sha} reused`;
  mkdirSync(passes, { recursive: true });
  const branch = read(['git', 'branch', '--show-current']);
  withNamedLock(
    join(commonDir, config.stateDir),
    'gate',
    { issue: null, branch },
    () => {
      const { status } = spawnSync('sh', ['-c', config.gateCommand], { cwd: root, stdio: 'inherit' });
      if (status !== 0) throw new Error(`gate fail ${sha}`);
    },
    { waitMs: (config.stallMinutes * 60000) / 2 },
  );
  writeState(passes, sha, { result: 'pass', at: new Date().toISOString(), branch });
  return `gate pass ${sha}`;
}

/**
 * @param {string | undefined} command
 * @param {Context} context
 * @param {string[]} args
 * @param {string} usage
 * @returns {string | undefined}
 */
function watchCommand(command, context, args, usage) {
  if (command !== 'watch') return undefined;
  if (args.length > 1 || (args.length === 1 && args[0] !== 'moved')) throw new Error(usage);
  return args[0] === 'moved' ? watchMoved(context) : watch(context);
}

/**
 * @param {string | undefined} command
 * @param {Context} context
 * @returns {string | undefined}
 */
function issueless(command, context) {
  if (command === 'tick') return tick(context);
  if (command === 'status') return status(context);
  if (command === 'owner') return ownerWatchCommand(context, { print: console.log, warn: console.error, sleep });
  if (command === 'loop') return loopCommand(context, loopIo(context));
  if (command === 'unlock') {
    const slots = unlock(context.dir);
    const named = unlock(namedLocksDir(join(context.commonDir, context.config.stateDir)));
    return slots || named ? 'unlocked' : 'not locked';
  }
  if (command === 'stop') return context.wait ? stopWait(context) : stopNow(context);
  if (command === 'cost') return costCheck(context);
  return undefined;
}

/**
 * @param {string | undefined} label
 * @param {number} issue
 * @param {import('./adapters/index.mjs').Tracker} readTracker
 * @param {() => import('./adapters/index.mjs').Tracker} writeTracker
 * @param {() => boolean} [keepOpen]
 * @returns {string | undefined}
 */
function clearQuestionLabel(label, issue, readTracker, writeTracker, keepOpen = () => false) {
  if (!label) return undefined;
  try {
    const { state, labels } = readTracker.issue(issue);
    if (labels.some(({ name }) => name === label) && !(state === 'OPEN' && keepOpen())) writeTracker().label(issue, label, false);
    return undefined;
  } catch (error) {
    return `label failed: ${error instanceof Error ? error.message : String(error)}`;
  }
}

/**
 * @param {Decision} result
 * @param {string | undefined} label
 * @param {import('./adapters/index.mjs').Tracker} readTracker
 * @param {() => import('./adapters/index.mjs').Tracker} writeTracker
 */
export function clearReapedLabels({ reaped = [] }, label, readTracker, writeTracker) {
  for (const issue of reaped) clearQuestionLabel(label, issue, readTracker, writeTracker, () => true);
}

/**
 * @param {Context} context
 * @param {number} issue
 * @returns {string}
 */
function releaseCommand(context, issue) {
  const { config, commonDir, dir, read } = context;
  const held = findSlot(dir, issue);
  const phase = held?.phase;
  const asks = held?.question !== undefined || held?.resumedClaim === true;
  if (!release(dir, issue)) return 'not held';
  const labelFailure = clearQuestionLabel(
    config.labels.question,
    issue,
    context.adapters().tracker,
    context.writeTracker,
    () => asks && issueWorktrees(read(['git', 'worktree', 'list', '--porcelain'])).some((tree) => tree.issue === issue && existsSync(tree.path)),
  );
  appendLog(join(commonDir, config.stateDir), {
    time: new Date().toISOString(),
    action: 'release',
    issue,
    reason: phase === 'merged' ? 'merged' : 'without a merge',
    evidence: `phase ${phase ?? '-'}${labelFailure ? `, ${labelFailure}` : ''}`,
  });
  return 'released';
}

/**
 * @param {Context} context
 * @param {number} issue
 * @returns {string}
 */
function unclaimCommand(context, issue) {
  const { config, commonDir, dir, read } = context;
  const { tracker } = context.adapters();
  const state = tracker.issue(issue);
  const problem = claimProblem(state, tracker.login());
  if (problem) throw new Error(`${state.url}: ${problem}`);
  if (findSlot(dir, issue)) throw new Error(`#${issue} holds a slot`);
  const carried = branchProblem(issue, {
    worktrees: read(['git', 'worktree', 'list', '--porcelain']),
    local: read(['git', 'branch', '--format=%(refname:short)']),
    remote: read(['git', 'branch', '-r', '--format=%(refname:short)']),
  });
  if (carried) throw new Error(`#${issue} ${carried}`);
  const stateRoot = join(commonDir, config.stateDir);
  const released = readLog(stateRoot)
    .filter((entry) => entry.action === 'release' && entry.issue === issue)
    .at(-1);
  if (released?.reason !== 'merged') throw new Error(`#${issue} has no merged release`);
  const writer = context.writeTracker();
  for (const item of state.projectItems) if (item.status?.name === config.board.inProgress) writer.clearStatus(issue, item.title);
  if (state.assignees.length > 0) writer.unassign(issue);
  appendLog(stateRoot, {
    time: new Date().toISOString(),
    action: 'unclaim',
    issue,
    reason: 'returned to the pick',
    evidence: `release merged at ${released.time}`,
  });
  return `unclaimed #${issue}`;
}

/**
 * @param {string | undefined} command
 * @param {number} issue
 * @param {string | undefined} arg
 * @param {Context} context
 * @returns {string | undefined}
 */
function withIssue(command, issue, arg, context) {
  const { config, commonDir, dir, read, env } = context;
  if (command === 'phase') return recordPhase(dir, issue, arg, read, env, context.adapters().runner.self(env));
  if (command === 'release') return releaseCommand(context, issue);
  if (command === 'unclaim') return unclaimCommand(context, issue);
  if (command === 'next') return next(context, issue);
  if (command === 'fresh') return freshness({ number: issue, baseRef: config.baseRef, read, tracker: context.adapters().tracker }).join('\n');
  if (command === 'allow') {
    const { allow } = allowPause(pausePath(commonDir, config.stateDir), issue);
    logCommand(context, 'allow', issue, 'allowed');
    return `pause allows #${allow}`;
  }
  return undefined;
}

/**
 * @param {Context} context
 * @param {string} usage
 * @param {string[]} lines
 * @returns {import('./actions.mjs').Deps}
 */
function actionDeps({ config, root, dryRun, commonDir, dir, read, env }, usage, lines) {
  const shown = (/** @type {string} */ line) => lines.push(`would run: ${line}`);
  const exec = dryRun
    ? {
        read,
        write: (/** @type {string[]} */ command) => {
          shown(command.join(' '));
          return '';
        },
      }
    : writingExec(read, root);
  const adapters = createAdapters(config, exec, env);
  const printer = createPrintRunner(shown);
  const runner = dryRun ? { ...adapters.runner, start: printer.start, send: printer.send, kill: printer.kill } : adapters.runner;
  return { ...adapters, runner, config, commonDir, dir, read, env, now: Date.now(), dryRun, usage };
}

/**
 * @param {{ configPath: string | undefined, commonDir: string, env: Record<string, string | undefined>, root: string, reader: (command: string[], maxBuffer?: number) => string, fix: string | undefined, usage: string }} options
 * @returns {string}
 */
function doctorCommand({ configPath, commonDir, env, root, reader, fix, usage }) {
  const layers = readLayers(layerPaths({ configPath, commonDir, env }));
  const { lines, failed } = doctor(
    {
      layers,
      root,
      env,
      read: reader,
      ...(fix === undefined ? {} : { write: (/** @type {string[]} */ command) => readCommand(command, root) }),
      fix,
      flowPath,
      usage,
    },
    (writing) =>
      createAdapters(
        /** @type {import('./config.mjs').FlowConfig} */ (inspectConfig(layers).config),
        writing ? writingExec(reader, root) : readOnlyExec(reader),
        env,
      ),
  );
  if (failed) throw new PrintedError(lines.join('\n'));
  return lines.join('\n');
}

/**
 * @param {string | undefined} command
 * @returns {string}
 */
function usageFor(command) {
  return `${usageText(command)}\n${helpText(flowPath, command)}`;
}

/**
 * @param {string[]} argv
 * @returns {string | undefined}
 */
function commandOf(argv) {
  for (let index = 0; index < argv.length; index += 1) {
    const word = /** @type {string} */ (argv[index]);
    if (word === '--root' || word === '--config') index += 1;
    else if (!word.startsWith('--')) return word;
  }
  return undefined;
}

/**
 * @param {string[]} argv
 * @returns {ReturnType<typeof cliOptions>}
 */
function readOptions(argv) {
  try {
    return cliOptions(argv);
  } catch (error) {
    if (hasCode(error, 'ERR_PARSE_ARGS_INVALID_OPTION_VALUE') || hasCode(error, 'ERR_PARSE_ARGS_UNKNOWN_OPTION'))
      throw new Error(usageFor(commandOf(argv)));
    throw error;
  }
}

/**
 * @param {string | undefined} command
 * @param {string | undefined} second
 * @returns {import('./commands.mjs').Form[]}
 */
function selectedForms(command, second) {
  const forms = formsOf(command);
  const named = forms.filter((form) => form.sub !== undefined && form.sub === second);
  if (named.length > 0) return named;
  const plain = forms.filter((form) => form.sub === undefined);
  return plain.length > 0 ? plain : forms;
}

/**
 * @param {string | undefined} command
 * @param {string | undefined} text
 * @param {number} estimate
 * @param {string} usage
 */
function refuseBadEstimate(command, text, estimate, usage) {
  if (command === 'cost' && (text?.trim() === '' || !Number.isFinite(estimate) || estimate < 0)) throw new Error(usage);
}

/**
 * @param {string[]} words
 * @param {string[]} given
 * @param {string} usage
 */
function refuseGivenFlags([command, second], given, usage) {
  if (formsOf(command).length === 0) return;
  const allowed = new Set([...GLOBAL_FLAGS, ...selectedForms(command, second).flatMap((form) => form.flags)]);
  if (!given.every((name) => allowed.has(name))) throw new Error(usage);
}

/**
 * @param {(command: string[], maxBuffer?: number) => string} reader
 * @param {string} root
 * @param {boolean} injected
 * @param {import('./adapters/index.mjs').Exec['write'] | undefined} write
 * @returns {import('./adapters/index.mjs').Exec}
 */
function cliExec(reader, root, injected, write) {
  if (write) return { read: reader, write };
  return injected ? readOnlyExec(reader) : writingExec(reader, root);
}

/**
 * @param {string[]} argv
 * @param {Record<string, string | undefined>} env
 * @param {(command: string[], maxBuffer?: number) => string} [read]
 * @param {number} [pollMs]
 * @param {import('./adapters/index.mjs').Exec['write']} [write]
 * @param {number} [waitMinutes]
 * @returns {string}
 */
export function cli(argv, env, read, pollMs = WATCH_POLL_MS, write = undefined, waitMinutes = STOP_WAIT_MINUTES) {
  const { root, configPath, dryRun, wait, first, json, ledgers, user, local, project, fix, given, positionals } = readOptions(argv);
  const [command, issueArg, arg] = positionals;
  if (command === undefined) return helpText(flowPath);
  const usage = usageFor(command);
  refuseGivenFlags(positionals, given, usage);
  const estimate = Number(issueArg);
  refuseBadEstimate(command, issueArg, estimate, usage);
  const reader = read ?? ((/** @type {string[]} */ words, /** @type {number | undefined} */ maxBuffer) => retryingRead(words, root, maxBuffer));
  const writer = cliExec(reader, root, read !== undefined, write);
  const commonDir = gitCommonDir(reader);
  if (command === 'config')
    return configCommand(positionals.slice(1), { configPath, commonDir, env, read: reader, json, user, local, project, usage });
  if (command === 'doctor') return doctorCommand({ configPath, commonDir, env, root, reader, fix, usage });
  if (command === 'init') {
    const top = reader(['git', 'rev-parse', '--show-toplevel']);
    return init({ root: top, read: reader, flowPath, configPath, args: positionals.slice(1), dryRun, usage }).join('\n');
  }
  const config = loadLayers(layerPaths({ configPath, commonDir, env }));
  /** @type {Context} */
  const context = {
    config,
    root,
    configPath,
    dryRun,
    wait,
    first,
    json,
    commonDir,
    dir: slotsDir(commonDir, config.stateDir),
    read: reader,
    env,
    adapters: () => createAdapters(config, readOnlyExec(reader), env),
    writeTracker: () => createAdapters(config, writer, env).tracker,
    writeRunner: () => createAdapters(config, writer, env).runner,
    estimate,
    ledgers,
    pollMs,
    timeout: waitMinutes,
  };
  const output =
    watchCommand(command, context, positionals.slice(1), usage) ??
    issueless(command, context) ??
    pauseCommand(command, context, positionals.slice(1), usage) ??
    holdCommand(command, context, positionals.slice(1), usage) ??
    queueCommand(command, context, positionals.slice(1), usage) ??
    proposeCommand(command, context, positionals.slice(1), usage) ??
    upkeepCommand(command, context, positionals.slice(1), usage) ??
    lockedCommand(command, context, positionals.slice(1), usage) ??
    gate(command, context);
  if (output !== undefined) return output;
  const action = command !== undefined && Object.hasOwn(actions, command) ? actions[command] : undefined;
  if (action) {
    /** @type {string[]} */
    const lines = [];
    const result = action(positionals.slice(1), actionDeps(context, usage, lines));
    return [...lines, result].join('\n');
  }
  const issue = Number(issueArg);
  if (!Number.isInteger(issue) || issue <= 0) throw new Error(usage);
  const result = withIssue(command, issue, arg, context);
  if (result === undefined) throw new Error(usage);
  return result;
}

if (import.meta.main) {
  try {
    console.log(cli(process.argv.slice(2), process.env));
  } catch (error) {
    if (error instanceof PrintedError) console.log(error.message);
    else console.error(error instanceof Error ? error.message : String(error));
    process.exit(error instanceof PrintedError || error instanceof RunnerError ? error.exitCode : 1);
  }
}
