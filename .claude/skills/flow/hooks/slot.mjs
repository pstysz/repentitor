import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, linkSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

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
 * @param {Record<string, string | undefined>} [env]
 * @returns {string}
 */
function run(cwd, command, args, env) {
  return execFileSync(command, args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

/**
 * @param {string} projectDir
 * @returns {{ stateDir: string, needsOwner: string, maxTurns: number } | undefined}
 */
export function readFlowConfig(projectDir) {
  const raw = readJson(join(projectDir, 'flow.config.json'));
  if (raw === undefined) return undefined;
  return { stateDir: raw.stateDir ?? 'flow', needsOwner: raw.labels?.needsOwner, maxTurns: raw.maxTurns ?? 200 };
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
  const slots = names
    .filter((name) => /^\d+\.json$/.test(name))
    .map((name) => readJson(join(dir, name)))
    .filter((slot) => slot !== undefined);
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
    const path = join(dir, `${issue}.json`);
    const slot = readJson(path);
    const changed = slot && change(slot);
    if (!changed) return false;
    const tmp = tempPath(dir, String(issue));
    writeFileSync(tmp, JSON.stringify(changed));
    renameSync(tmp, path);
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

/**
 * @param {string} cwd
 * @param {Record<string, string | undefined>} env
 * @returns {string | undefined}
 */
function ownerToken(cwd, env) {
  try {
    const url = run(cwd, 'git', ['remote', 'get-url', 'origin'], env);
    const owner = /[:/]([^/:]+)\/[^/]+$/.exec(url)?.[1];
    if (!owner) return undefined;
    return run(cwd, 'gh', ['auth', 'token', '-u', owner], env) || undefined;
  } catch {
    return undefined;
  }
}

/**
 * @param {string[]} args
 * @param {string} cwd
 * @param {Record<string, string | undefined>} env
 * @returns {string}
 */
export function gh(args, cwd, env) {
  return run(cwd, 'gh', args, { ...env, GH_TOKEN: env.GH_TOKEN || ownerToken(cwd, env) });
}
