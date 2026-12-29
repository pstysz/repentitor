import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, linkSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * @typedef {{
 *   issue: number,
 *   branch: string,
 *   sessionId?: string,
 *   question?: string,
 *   questionAt?: string,
 *   heartbeat?: string,
 *   turns?: number,
 *   phase?: string,
 * }} Slot
 */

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
 * @param {string} name
 * @returns {string}
 */
function tempPath(dir, name) {
  return join(dir, `.${name}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`);
}

/**
 * @param {string} cwd
 * @param {string} command
 * @param {string[]} args
 * @returns {string}
 */
function run(cwd, command, args) {
  return execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

/**
 * @param {string} projectDir
 * @returns {{ stateDir: string, question: string, maxTurns: number, planDir: string | undefined } | undefined}
 */
export function readFlowConfig(projectDir) {
  /** @type {any} */
  let raw;
  try {
    const commonDir = run(projectDir, 'git', ['rev-parse', '--path-format=absolute', '--git-common-dir']);
    raw = readJson(join(dirname(commonDir), 'flow.config.json'));
  } catch (error) {
    if (hasCode(error, 'ENOENT') || (error instanceof Error && 'status' in error)) return undefined;
    throw error;
  }
  if (raw === undefined) return undefined;
  return {
    stateDir: raw.stateDir ?? 'flow',
    question: raw.labels?.question,
    maxTurns: raw.maxTurns ?? 200,
    planDir: typeof raw.planDir === 'string' && raw.planDir !== '' ? raw.planDir : undefined,
  };
}

/**
 * @param {string} cwd
 * @param {string} stateDir
 * @returns {string}
 */
export function stateRoot(cwd, stateDir) {
  return join(run(cwd, 'git', ['rev-parse', '--path-format=absolute', '--git-common-dir']), stateDir);
}

/**
 * @param {string} cwd
 * @returns {string | undefined}
 */
export function branchOf(cwd) {
  return run(cwd, 'git', ['branch', '--show-current']) || undefined;
}

/**
 * @returns {any}
 */
export function readInput() {
  return JSON.parse(readFileSync(0, 'utf8'));
}

/**
 * @param {string} dir
 * @param {number} issue
 * @returns {Slot | undefined}
 */
function readSlot(dir, issue) {
  const slot = Number.isSafeInteger(issue) && issue > 0 ? readJson(join(dir, `${issue}.json`)) : undefined;
  return slot?.issue === issue ? slot : undefined;
}

/**
 * @param {string} root
 * @param {string | undefined} sessionId
 * @param {string | undefined} branch
 * @returns {Slot | undefined}
 */
export function findSlot(root, sessionId, branch) {
  const dir = join(root, 'slots');
  /** @type {string[]} */
  let names;
  try {
    names = readdirSync(dir);
  } catch (error) {
    if (hasCode(error, 'ENOENT')) return undefined;
    throw error;
  }
  /** @type {Slot[]} */
  const slots = names.flatMap((name) => {
    const issue = Number(name.slice(0, -'.json'.length));
    const slot = name === `${issue}.json` ? readSlot(dir, issue) : undefined;
    return slot === undefined ? [] : [slot];
  });
  return (
    (sessionId === undefined ? undefined : slots.find((slot) => slot.sessionId === sessionId)) ??
    (branch === undefined ? undefined : slots.find((slot) => slot.branch === branch))
  );
}

/**
 * @param {string} dir
 * @returns {boolean | undefined}
 */
function tryLock(dir) {
  const tmp = tempPath(dir, 'lock');
  try {
    writeFileSync(tmp, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
  } catch (error) {
    if (hasCode(error, 'ENOENT')) return undefined;
    throw error;
  }
  try {
    linkSync(tmp, join(dir, '.lock'));
    return true;
  } catch (error) {
    if (hasCode(error, 'EEXIST')) return false;
    throw error;
  } finally {
    unlinkSync(tmp);
  }
}

const pause = new Int32Array(new SharedArrayBuffer(4));

/**
 * @param {string} root
 * @param {number} issue
 * @param {(slot: Slot) => Slot | undefined} change
 * @param {number} waitMs
 * @returns {boolean}
 */
export function changeSlot(root, issue, change, waitMs) {
  const dir = join(root, 'slots');
  const deadline = Date.now() + waitMs;
  for (let locked = tryLock(dir); !locked; locked = tryLock(dir)) {
    if (locked === undefined || Date.now() >= deadline) return false;
    Atomics.wait(pause, 0, 0, 20);
  }
  try {
    const slot = readSlot(dir, issue);
    const changed = slot && change(slot);
    if (!changed) return false;
    const tmp = tempPath(dir, String(issue));
    writeFileSync(tmp, JSON.stringify(changed));
    renameSync(tmp, join(dir, `${issue}.json`));
    return true;
  } finally {
    unlinkSync(join(dir, '.lock'));
  }
}

/**
 * @param {string} root
 * @param {{ action: string, issue: number, reason: string, evidence: string }} entry
 */
export function appendLog(root, entry) {
  appendFileSync(join(root, 'log.jsonl'), `${JSON.stringify({ time: new Date().toISOString(), ...entry })}\n`);
}
