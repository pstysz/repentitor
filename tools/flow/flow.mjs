import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { linkSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAdapters } from './adapters/index.mjs';
import { cliOptions, loadConfig } from './config.mjs';

const flowPath = fileURLToPath(import.meta.url);

export const PHASES = ['started', 'planned', 'implemented', 'reviewed', 'pr-open', 'merged'];

/**
 * @typedef {{
 *   issue: number,
 *   branch: string,
 *   claimedAt: string,
 *   ready: boolean,
 *   pid: number,
 *   reserved?: boolean,
 *   phase?: string,
 *   sessionId?: string,
 *   head?: string,
 *   phaseAt?: string,
 *   resumedAt?: string,
 *   heartbeat?: string,
 *   question?: string,
 * }} Slot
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
 * @param {string} dir
 * @param {number} issue
 * @returns {string}
 */
function slotPath(dir, issue) {
  return join(dir, `${issue}.json`);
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
function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    if (hasCode(error, 'ENOENT')) return undefined;
    throw error;
  }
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
    const slot = readJson(join(dir, name));
    if (slot !== undefined) slots.push(slot);
  }
  return slots.sort((a, b) => a.issue - b.issue);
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
 * @returns {boolean}
 */
function tryLock(dir) {
  const tmp = tempPath(dir, 'lock');
  writeFileSync(tmp, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
  try {
    linkSync(tmp, lockPath(dir));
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

const pause = new Int32Array(new SharedArrayBuffer(4));

/**
 * @param {string} dir
 */
function acquire(dir) {
  const deadline = Date.now() + 5000;
  while (!tryLock(dir)) {
    const holder = Date.now() >= deadline ? lockHolder(dir) : undefined;
    if (holder) {
      throw new Error(`flow lock held by pid ${holder.pid} since ${holder.at}. If that process is gone, run node ${flowPath} unlock`);
    }
    Atomics.wait(pause, 0, 0, 20);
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
 * @param {string} dir
 * @param {number} issue
 * @returns {Slot | undefined}
 */
function findSlot(dir, issue) {
  return readJson(slotPath(dir, issue));
}

/**
 * @param {string} dir
 * @param {Slot} slot
 */
function writeSlot(dir, slot) {
  const tmp = tempPath(dir, String(slot.issue));
  writeFileSync(tmp, JSON.stringify(slot));
  renameSync(tmp, slotPath(dir, slot.issue));
}

/**
 * @param {string} dir
 * @param {number} issue
 * @returns {boolean}
 */
export function release(dir, issue) {
  return withLock(dir, () => remove(slotPath(dir, issue)));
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
  return withLock(dir, () => {
    const slot = findSlot(dir, issue);
    if (!slot) throw new Error(`slot of issue ${issue} is not held`);
    const updated = { ...slot, ...fields };
    writeSlot(dir, updated);
    return updated;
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
function isRerun(held, branch) {
  return held.branch === branch && !held.ready && !isRunning(held.pid);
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
 */
function reap(dir, stale) {
  for (const old of stale) {
    const current = findSlot(dir, old.issue);
    if (current && current.pid === old.pid && current.claimedAt === old.claimedAt) remove(slotPath(dir, old.issue));
  }
}

/**
 * @param {Slot[]} slots
 * @param {number} issue
 * @param {string} branch
 * @param {number} slotCap
 * @param {boolean} [reserved]
 * @returns {{ status: 'claimed' | 'rerun' } | { status: 'refused', reason: string }}
 */
export function decide(slots, issue, branch, slotCap, reserved = false) {
  const held = slots.find((slot) => slot.issue === issue);
  if (held) return isRerun(held, branch) ? { status: held.reserved && !reserved ? 'claimed' : 'rerun' } : refusal(issue, held);
  if (slots.length >= slotCap) return { status: 'refused', reason: `${slots.length} of ${slotCap} slots are held` };
  return { status: 'claimed' };
}

/**
 * @param {string} dir
 * @param {number} issue
 * @param {string} branch
 * @param {(slot: Slot) => boolean} isStale
 * @param {number} slotCap
 * @param {boolean} [reserved]
 * @param {string} [sessionId]
 * @returns {{ status: 'claimed' | 'rerun' } | { status: 'refused', reason: string }}
 */
export function claim(dir, issue, branch, isStale, slotCap, reserved = false, sessionId) {
  const stale = listSlots(dir).filter((slot) => isStale(slot));
  return withLock(dir, () => {
    reap(dir, stale);
    const slots = listSlots(dir);
    const result = decide(slots, issue, branch, slotCap, reserved);
    if (result.status === 'rerun') {
      const held = /** @type {Slot} */ (slots.find((slot) => slot.issue === issue));
      writeSlot(dir, { ...held, pid: process.pid, ...(reserved && { reserved }), ...(sessionId && { sessionId }) });
    } else if (result.status === 'claimed') {
      writeSlot(dir, {
        issue,
        branch,
        claimedAt: new Date().toISOString(),
        ready: false,
        pid: process.pid,
        ...(reserved && { reserved }),
        ...(sessionId && { sessionId }),
      });
    }
    return result;
  });
}

/**
 * @param {Slot[]} slots
 * @param {number} slotCap
 * @returns {string}
 */
export function formatStatus(slots, slotCap) {
  return [
    `${slots.length} of ${slotCap} slots`,
    ...slots.map(
      (slot) => `#${slot.issue} ${slot.branch} claimed ${slot.claimedAt} ${slot.ready ? 'ready' : slot.reserved ? 'reserved' : 'starting'}`,
    ),
  ].join('\n');
}

/**
 * @param {string} branch
 * @returns {string}
 */
export function worktreeFolder(branch) {
  return branch.replace('/', '+');
}

/**
 * @param {string[]} command
 * @param {string} [cwd]
 * @returns {string}
 */
export function readCommand(command, cwd) {
  const [file, ...args] = /** @type {[string, ...string[]]} */ (command);
  return execFileSync(file, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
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
 * @param {string} dir
 * @param {number} issue
 * @param {string | undefined} phase
 * @param {(command: string[]) => string} read
 * @param {Record<string, string | undefined>} env
 * @returns {string}
 */
function recordPhase(dir, issue, phase, read, env) {
  if (phase !== undefined && !PHASES.includes(phase)) throw new Error(`phase ${phase} is not in PHASES: ${PHASES.join(', ')}`);
  const sessionId = env.CLAUDE_CODE_SESSION_ID;
  const slot = updateSlot(dir, issue, {
    ...(phase && { phase }),
    ...(sessionId && { sessionId }),
    head: read(['git', 'rev-parse', 'HEAD']),
    phaseAt: new Date().toISOString(),
  });
  return slot.phase ?? 'no phase';
}

/**
 * @param {string | undefined} command
 * @param {string} dir
 * @param {string} stopFile
 * @param {number} slotCap
 * @returns {string | undefined}
 */
function issueless(command, dir, stopFile, slotCap) {
  if (command === 'status') return formatStatus(listSlots(dir), slotCap);
  if (command === 'unlock') return unlock(dir) ? 'unlocked' : 'not locked';
  if (command === 'stop') return `stopped since ${writeStop(stopFile).at}`;
  return undefined;
}

/**
 * @param {string[]} argv
 */
function main(argv) {
  const { root, configPath, positionals } = cliOptions(argv);
  const [command, issueArg, arg] = positionals;
  const usage = `usage: node ${flowPath} claim <issue> <branch> | release <issue> | phase <issue> [phase] | status | stop | unlock [--root <dir>] [--config <file>]`;
  const config = loadConfig(configPath);
  const { slotCap, stateDir } = config;
  /** @param {string[]} words */
  const read = (words) => readCommand(words, root);
  const commonDir = gitCommonDir(read);
  const dir = slotsDir(commonDir, stateDir);
  const output = issueless(command, dir, stopPath(commonDir, stateDir), slotCap);
  if (output !== undefined) {
    console.log(output);
    return;
  }
  const issue = Number(issueArg);
  if (!Number.isInteger(issue) || issue <= 0) throw new Error(usage);
  if (command === 'claim' && arg) {
    const { tracker } = createAdapters(config, readOnlyExec(read), process.env);
    const result = claim(dir, issue, arg, staleLookup(read, tracker.issueState), slotCap, true);
    if (result.status === 'refused') throw new Error(result.reason);
    console.log(result.status);
  } else if (command === 'phase') {
    console.log(recordPhase(dir, issue, arg, read, process.env));
  } else if (command === 'release') {
    console.log(release(dir, issue) ? 'released' : 'not held');
  } else {
    throw new Error(usage);
  }
}

if (import.meta.main) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
