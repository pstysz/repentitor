import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative } from 'node:path';

/** @typedef {{ name: string, lockfile: string, install: string }} Manager */
/** @typedef {{ root: string, read: (command: string[]) => string, flowPath: string }} DetectOptions */

/** @type {Manager[]} */
export const MANAGERS = [
  { name: 'npm', lockfile: 'package-lock.json', install: 'npm ci' },
  { name: 'pnpm', lockfile: 'pnpm-lock.yaml', install: 'pnpm install --frozen-lockfile' },
  { name: 'yarn', lockfile: 'yarn.lock', install: 'yarn install --immutable' },
  { name: 'bun', lockfile: 'bun.lock', install: 'bun install --frozen-lockfile' },
];

/**
 * @param {(command: string[]) => string} read
 * @param {string[]} command
 * @returns {string | undefined}
 */
function tryRead(read, command) {
  try {
    return read(command);
  } catch {
    return undefined;
  }
}

/**
 * @param {string} url
 * @returns {{ host: string, ssh: boolean } | undefined}
 */
function originHost(url) {
  if (url.includes('://')) {
    const { hostname, protocol } = new URL(url);
    return hostname === '' ? undefined : { host: hostname, ssh: protocol.includes('ssh') };
  }
  const host = /^(?:[^@/]+@)?([^:/]+):/.exec(url)?.[1];
  return host === undefined ? undefined : { host, ssh: true };
}

/**
 * @param {(command: string[]) => string} read
 * @returns {string | undefined}
 */
function detectTracker(read) {
  const url = tryRead(read, ['git', 'config', '--get', 'remote.origin.url']);
  const origin = url === undefined ? undefined : originHost(url);
  if (origin === undefined) return undefined;
  const resolved = origin.ssh
    ? tryRead(read, ['ssh', '-G', origin.host])
        ?.split('\n')
        .find((line) => line.startsWith('hostname '))
        ?.slice('hostname '.length)
        .trim()
    : undefined;
  const host = resolved ?? origin.host;
  if (host !== 'github.com') throw new Error(`no tracker adapter for ${host}`);
  return 'github';
}

/**
 * @param {string} root
 * @returns {Record<string, unknown>}
 */
function scripts(root) {
  const path = join(root, 'package.json');
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')).scripts ?? {}) : {};
}

/**
 * @param {string} root
 * @returns {Record<string, string>}
 */
function detectManager(root) {
  const manager = MANAGERS.find(({ lockfile }) => existsSync(join(root, lockfile)));
  if (manager === undefined) return {};
  const detected = { lockfile: manager.lockfile, installCommand: manager.install, worktreeSetup: manager.install };
  const available = scripts(root);
  const mainCheck = 'check' in available ? `${manager.name} run check` : 'test' in available ? `${manager.name} test` : undefined;
  const gate = 'gate' in available ? `${manager.name} run gate` : mainCheck;
  return {
    ...detected,
    ...(mainCheck !== undefined && { mainCheckCommand: mainCheck }),
    ...(gate !== undefined && { gateCommand: gate }),
  };
}

/**
 * @param {DetectOptions} options
 * @returns {Record<string, string>}
 */
export function detect({ root, read, flowPath }) {
  /** @type {Record<string, string>} */
  const detected = detectManager(root);
  const baseRef = tryRead(read, ['git', 'symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']);
  if (baseRef !== undefined) detected.baseRef = baseRef;
  const tracker = detectTracker(read);
  if (tracker !== undefined) detected['adapters.tracker'] = tracker;
  const flowDir = relative(root, dirname(flowPath));
  if (flowDir !== '' && !flowDir.startsWith('..') && !isAbsolute(flowDir)) detected.flowDir = flowDir;
  return detected;
}
