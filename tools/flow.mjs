import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { linkSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { isMainModule } from './main-module.mjs';

/**
 * @param {string} text
 * @returns {{ slotCap: number, stateDir: string }}
 */
export function parseConfig(text) {
  const { slotCap, stateDir } = JSON.parse(text);
  if (!Number.isInteger(slotCap) || slotCap <= 0) throw new Error('flow.config.json: slotCap must be a positive integer');
  if (typeof stateDir !== 'string' || stateDir === '' || isAbsolute(stateDir)) {
    throw new Error('flow.config.json: stateDir must be a non-empty relative path');
  }
  return { slotCap, stateDir };
}

const config = parseConfig(readFileSync(new URL('../flow.config.json', import.meta.url), 'utf8'));

export const SLOT_CAP = config.slotCap;

/** @typedef {{ issue: number, branch: string, claimedAt: string, ready: boolean, pid: number }} Slot */

/**
 * @param {string} gitCommonDir
 * @returns {string}
 */
export function slotsDir(gitCommonDir) {
  return join(gitCommonDir, config.stateDir, 'slots');
}

/**
 * @param {string} dir
 * @param {number} issue
 * @returns {string}
 */
function slotPath(dir, issue) {
  return join(dir, `${issue}.json`);
}

/**
 * @param {string} dir
 * @param {number} issue
 * @returns {string}
 */
function lockPath(dir, issue) {
  return join(dir, `.${issue}.rerun`);
}

/**
 * @param {string} dir
 * @param {number} issue
 * @returns {string}
 */
function tempPath(dir, issue) {
  return join(dir, `.${issue}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`);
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
 * @param {string} dir
 * @returns {Slot[]}
 */
export function listSlots(dir) {
  /** @type {string[]} */
  let names;
  try {
    names = readdirSync(dir);
  } catch (error) {
    if (hasCode(error, 'ENOENT')) return [];
    throw error;
  }
  /** @type {Slot[]} */
  const slots = [];
  for (const name of names.filter((candidate) => /^\d+\.json$/.test(candidate))) {
    try {
      slots.push(JSON.parse(readFileSync(join(dir, name), 'utf8')));
    } catch (error) {
      if (!hasCode(error, 'ENOENT')) throw error;
    }
  }
  return slots.sort((a, b) => a.issue - b.issue);
}

/**
 * @param {string} dir
 * @param {number} issue
 * @returns {boolean}
 */
export function release(dir, issue) {
  try {
    unlinkSync(lockPath(dir, issue));
  } catch (error) {
    if (!hasCode(error, 'ENOENT')) throw error;
  }
  try {
    unlinkSync(slotPath(dir, issue));
    return true;
  } catch (error) {
    if (hasCode(error, 'ENOENT')) return false;
    throw error;
  }
}

/**
 * @param {string} dir
 * @param {number} issue
 */
export function markReady(dir, issue) {
  const slot = /** @type {Slot} */ (JSON.parse(readFileSync(slotPath(dir, issue), 'utf8')));
  const tmp = tempPath(dir, issue);
  writeFileSync(tmp, JSON.stringify({ ...slot, ready: true }));
  renameSync(tmp, slotPath(dir, issue));
}

/**
 * @param {number} pid
 * @returns {boolean}
 */
function isRunning(pid) {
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
 * @param {{ branch: string, ready: boolean, pid: number }} held
 * @param {string} branch
 * @returns {boolean}
 */
export function isRerun(held, branch) {
  return held.branch === branch && !held.ready && !isRunning(held.pid);
}

/**
 * @param {string} dir
 * @param {number} issue
 * @returns {Slot}
 */
function readSlot(dir, issue) {
  return JSON.parse(readFileSync(slotPath(dir, issue), 'utf8'));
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
 * @param {number} issue
 * @param {string} branch
 * @param {string} tmp
 * @returns {{ status: 'rerun' } | { status: 'refused', reason: string }}
 */
function takeOver(dir, issue, branch, tmp) {
  const held = readSlot(dir, issue);
  if (!isRerun(held, branch)) return refusal(issue, held);
  try {
    linkSync(tmp, lockPath(dir, issue));
  } catch (error) {
    if (hasCode(error, 'EEXIST')) return refusal(issue, held);
    throw error;
  }
  try {
    const current = readSlot(dir, issue);
    if (!isRerun(current, branch)) return refusal(issue, current);
    const own = tempPath(dir, issue);
    writeFileSync(own, JSON.stringify({ ...current, pid: process.pid }));
    renameSync(own, slotPath(dir, issue));
    return { status: 'rerun' };
  } finally {
    unlinkSync(lockPath(dir, issue));
  }
}

/**
 * @param {string} dir
 * @param {number} issue
 * @param {string} branch
 * @param {(slot: Slot) => boolean} isStale
 * @returns {{ status: 'claimed' | 'rerun' } | { status: 'refused', reason: string }}
 */
export function claim(dir, issue, branch, isStale) {
  mkdirSync(dir, { recursive: true });
  const tmp = tempPath(dir, issue);
  /** @type {Slot} */
  const slot = { issue, branch, claimedAt: new Date().toISOString(), ready: false, pid: process.pid };
  writeFileSync(tmp, JSON.stringify(slot));
  try {
    linkSync(tmp, slotPath(dir, issue));
  } catch (error) {
    if (!hasCode(error, 'EEXIST')) throw error;
    return takeOver(dir, issue, branch, tmp);
  } finally {
    unlinkSync(tmp);
  }
  try {
    for (const other of listSlots(dir)) {
      if (other.issue !== issue && isStale(other)) release(dir, other.issue);
    }
  } catch (error) {
    release(dir, issue);
    throw error;
  }
  const held = listSlots(dir).length;
  if (held > SLOT_CAP) {
    release(dir, issue);
    return { status: 'refused', reason: `${held} of ${SLOT_CAP} slots are held` };
  }
  return { status: 'claimed' };
}

/**
 * @param {Slot[]} slots
 * @returns {string}
 */
export function formatStatus(slots) {
  return [
    `${slots.length} of ${SLOT_CAP} slots`,
    ...slots.map((slot) => `#${slot.issue} ${slot.branch} claimed ${slot.claimedAt} ${slot.ready ? 'ready' : 'starting'}`),
  ].join('\n');
}

/**
 * @param {(command: string[]) => string} read
 * @returns {(slot: Slot) => boolean}
 */
export function staleLookup(read) {
  /** @type {string[] | undefined} */
  let worktrees;
  return (slot) => {
    if (!isRunning(slot.pid)) {
      worktrees ??= read(['git', 'worktree', 'list', '--porcelain']).split('\n');
      if (!worktrees.includes(`branch refs/heads/${slot.branch}`)) return true;
    }
    return read(['gh', 'issue', 'view', String(slot.issue), '--json', 'state', '--jq', '.state']) !== 'OPEN';
  };
}

/**
 * @param {string[]} argv
 */
function main(argv) {
  const [command, issueArg, branch] = argv;
  const usage = 'usage: node tools/flow.mjs claim <issue> <branch> | release <issue> | status';
  const gitCommonDir = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  }).trim();
  const dir = slotsDir(gitCommonDir);
  if (command === 'status') {
    console.log(formatStatus(listSlots(dir)));
    return;
  }
  const issue = Number(issueArg);
  if (!Number.isInteger(issue) || issue <= 0) throw new Error(usage);
  if (command === 'claim' && branch) {
    const read = (/** @type {string[]} */ command) => {
      const [file, ...args] = /** @type {[string, ...string[]]} */ (command);
      return execFileSync(file, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
    };
    const result = claim(dir, issue, branch, staleLookup(read));
    if (result.status === 'refused') throw new Error(result.reason);
    console.log(result.status);
  } else if (command === 'release') {
    console.log(release(dir, issue) ? 'released' : 'not held');
  } else {
    throw new Error(usage);
  }
}

if (isMainModule(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
