import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { layerPaths, loadLayers } from './flow/config.mjs';
import { gitCommonDir, readCommand, readJson, withNamedLock } from './flow/flow.mjs';
import { isMainModule } from './main-module.mjs';

const SLOT_FILE = '.emulator-slot.json';
const COMPOSED_FILE = 'firebase.worktree.json';
const LOCK_NAME = 'emulator';

/**
 * @param {any} firebase
 * @param {number} slot
 * @param {number} step
 * @returns {any}
 */
export function slotConfig(firebase, slot, step) {
  const copy = structuredClone(firebase);
  const emulators = copy.emulators ?? {};
  copy.emulators = emulators;
  emulators.hub = { port: 4400, ...emulators.hub };
  emulators.logging = { port: 4500, ...emulators.logging };
  emulators.firestore = { websocketPort: 9150, ...emulators.firestore };
  for (const emulator of Object.values(emulators)) {
    if (typeof emulator !== 'object' || emulator === null) continue;
    for (const key of ['port', 'websocketPort']) {
      if (typeof emulator[key] === 'number') emulator[key] += slot * step;
    }
  }
  return copy;
}

/**
 * @param {any} firebase
 * @param {number} slotCap
 * @param {number} step
 * @returns {number | undefined}
 */
export function portClash(firebase, slotCap, step) {
  const seen = new Set();
  for (let slot = 0; slot <= slotCap; slot++) {
    const ports = Object.values(slotConfig(firebase, slot, step).emulators).flatMap((emulator) =>
      typeof emulator === 'object' && emulator !== null ? [emulator.port, emulator.websocketPort].filter((port) => typeof port === 'number') : [],
    );
    for (const port of ports) {
      if (seen.has(port)) return port;
    }
    for (const port of ports) seen.add(port);
  }
  return undefined;
}

/**
 * @param {Record<string, string | undefined>} env
 * @param {string} root
 * @returns {Record<string, string | undefined>}
 */
export function javaEnv(env, root) {
  const file = join(root, '.java-version');
  if (env.JENV_VERSION !== undefined || !existsSync(file)) return env;
  // The jenv shim looks for a version file from the folder of the emulator jar first, so a home .java-version beats the checkout's.
  return { ...env, JENV_VERSION: readFileSync(file, 'utf8').trim() };
}

/**
 * @param {string | undefined} value
 * @param {number} slotCap
 * @returns {number | undefined}
 */
function parseSlot(value, slotCap) {
  const slot = value !== undefined && /^\d+$/.test(value) ? Number(value) : 0;
  return slot >= 1 && slot <= slotCap ? slot : undefined;
}

/**
 * @param {string} root
 * @param {Record<string, string | undefined>} env
 * @param {(command: string[]) => string} read
 */
function loadFlowConfig(root, env, read) {
  return loadLayers(layerPaths({ configPath: join(root, 'flow.config.json'), commonDir: gitCommonDir(read), env }));
}

/**
 * @param {string[]} argv
 * @param {{ env: Record<string, string | undefined>, root: string, log: (line: string) => void, read: (command: string[]) => string, runner: (args: string[]) => number }} deps
 * @returns {number}
 */
export function cli([command, ...rest], { env, root, log, read, runner }) {
  const slotPath = join(root, SLOT_FILE);
  if (command === 'setup') {
    const slot = parseSlot(env.FLOW_SLOT, loadFlowConfig(root, env, read).slotCap);
    if (slot === undefined) {
      rmSync(slotPath, { force: true });
      log('no slot: emulator runs take the lock');
    } else {
      writeFileSync(slotPath, `${JSON.stringify({ slot })}\n`);
    }
    return 0;
  }
  if (command !== 'exec' && command !== 'exec-default-ports') {
    throw new Error('usage: worktree-ports.mjs setup | exec <firebase args...> | exec-default-ports <firebase args...>');
  }
  const slotFile = command === 'exec' ? readJson(slotPath) : undefined;
  if (slotFile !== undefined) {
    const { emulatorPortStep } = readJson(join(root, 'flow.config.json'));
    const composed = slotConfig(readJson(join(root, 'firebase.json')), slotFile.slot, emulatorPortStep);
    writeFileSync(join(root, COMPOSED_FILE), `${JSON.stringify(composed, null, 2)}\n`);
    return runner(['--config', COMPOSED_FILE, ...rest]);
  }
  const branch = read(['git', 'branch', '--show-current']);
  const issue = /^[a-z]+\/(\d+)-/.exec(branch)?.[1];
  const stateRoot = join(gitCommonDir(read), loadFlowConfig(root, env, read).stateDir);
  return withNamedLock(stateRoot, LOCK_NAME, { issue: issue === undefined ? null : Number(issue), branch }, () => runner(rest));
}

if (isMainModule(import.meta.url)) {
  try {
    const root = process.cwd();
    process.exitCode = cli(process.argv.slice(2), {
      env: process.env,
      root,
      log: console.log,
      read: (command) => readCommand(command, root),
      runner: (args) => spawnSync('firebase', args, { stdio: 'inherit', cwd: root, env: javaEnv(process.env, root) }).status ?? 1,
    });
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
