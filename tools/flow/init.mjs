import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative } from 'node:path';
import { configErrors, SCHEMA } from './config.mjs';
import { parsedValue, parseTarget, writeAtomic } from './config-command.mjs';

/** @typedef {import('./config.mjs').SchemaEntry} SchemaEntry */
/** @typedef {{ name: string, lockfile: string, install: string }} Manager */
/** @typedef {{ root: string, read: (command: string[]) => string, flowPath: string }} DetectOptions */
/** @typedef {DetectOptions & { configPath: string | undefined, args: string[], dryRun: boolean, usage: string }} InitOptions */
/** @typedef {Record<string, unknown>} Values */

/** @type {Manager[]} */
export const MANAGERS = [
  { name: 'npm', lockfile: 'package-lock.json', install: 'npm ci' },
  { name: 'pnpm', lockfile: 'pnpm-lock.yaml', install: 'pnpm install --frozen-lockfile' },
  { name: 'yarn', lockfile: 'yarn.lock', install: 'yarn install --immutable' },
  { name: 'bun', lockfile: 'bun.lock', install: 'bun install --frozen-lockfile' },
];

/** @type {[string, string][]} */
const DERIVED = [
  ['worktreeSetup', 'installCommand'],
  ['gateCommand', 'mainCheckCommand'],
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
  const available = scripts(root);
  const mainCheck = 'check' in available ? `${manager.name} run check` : 'test' in available ? `${manager.name} test` : undefined;
  return {
    lockfile: manager.lockfile,
    installCommand: manager.install,
    ...(mainCheck !== undefined && { mainCheckCommand: mainCheck }),
    ...('gate' in available && { gateCommand: `${manager.name} run gate` }),
  };
}

/**
 * @param {string} root
 * @param {string} path
 * @returns {string | undefined}
 */
function insideRoot(root, path) {
  const inner = relative(root, path);
  return inner.startsWith('..') || isAbsolute(inner) ? undefined : inner;
}

/**
 * @template {Values} T
 * @param {T} values
 * @returns {T}
 */
function derive(values) {
  /** @type {Values} */
  const derived = { ...values };
  for (const [key, source] of DERIVED) {
    if (derived[key] === undefined && derived[source] !== undefined) derived[key] = derived[source];
  }
  return /** @type {T} */ (derived);
}

/**
 * @param {DetectOptions} options
 * @returns {Record<string, string>}
 */
function detectedValues({ root, read, flowPath }) {
  /** @type {Record<string, string>} */
  const detected = detectManager(root);
  const baseRef = tryRead(read, ['git', 'symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']);
  if (baseRef !== undefined) detected.baseRef = baseRef;
  const tracker = detectTracker(read);
  if (tracker !== undefined) detected['adapters.tracker'] = tracker;
  const flowDir = insideRoot(root, dirname(flowPath));
  if (flowDir) detected.flowDir = flowDir;
  return detected;
}

/**
 * @param {DetectOptions} options
 * @returns {Record<string, string>}
 */
export function detect(options) {
  return derive(detectedValues(options));
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, any>}
 */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * @param {Record<string, any>} data
 * @param {string} key
 * @returns {boolean}
 */
function hasLeaf(data, key) {
  /** @type {unknown} */
  let node = data;
  for (const name of key.split('.')) {
    if (!isRecord(node) || !Object.hasOwn(node, name)) return false;
    node = node[name];
  }
  return true;
}

/**
 * @param {Record<string, any>} data
 * @param {string} key
 * @param {unknown} value
 */
function setLeaf(data, key, value) {
  const names = key.split('.');
  const last = /** @type {string} */ (names.pop());
  let node = data;
  for (const name of names) {
    if (!Object.hasOwn(node, name)) node[name] = {};
    if (!isRecord(node[name])) return;
    node = node[name];
  }
  node[last] = value;
}

/**
 * @param {string} path
 * @returns {Record<string, any> | undefined}
 */
function existingFile(path) {
  return existsSync(path) ? parseTarget(path, readFileSync(path, 'utf8')) : undefined;
}

/**
 * @param {string[]} args
 * @param {string} usage
 * @returns {Values}
 */
function givenValues(args, usage) {
  /** @type {Values} */
  const given = {};
  for (const arg of args) {
    const at = arg.indexOf('=');
    if (at === -1) throw new Error(usage);
    const key = arg.slice(0, at);
    given[key] = parsedValue(key, 'project', arg.slice(at + 1));
  }
  return given;
}

/**
 * @param {Record<string, any>} data
 * @returns {Values}
 */
function fileValues(data) {
  /** @type {Values} */
  const values = {};
  for (const { key } of SCHEMA) {
    if (!hasLeaf(data, key)) continue;
    values[key] = key.split('.').reduce((node, name) => node[name], data);
  }
  return values;
}

/**
 * @param {SchemaEntry} entry
 * @returns {boolean}
 */
function isRequired({ default: value, defaultFrom, optional }) {
  return value === undefined && defaultFrom === undefined && !optional;
}

/**
 * @param {SchemaEntry} entry
 * @param {Values} values
 * @returns {unknown}
 */
function defaultFor(entry, values) {
  if (entry.defaultFrom === undefined) return entry.default;
  return values[entry.defaultFrom] ?? SCHEMA.find(({ key }) => key === entry.defaultFrom)?.default;
}

/**
 * @param {Record<string, any> | undefined} existing
 * @param {string | undefined} schema
 * @param {Values} values
 * @returns {Record<string, any>}
 */
function buildFile(existing, schema, values) {
  const base = existing ?? {};
  /** @type {Record<string, any>} */
  const data = { ...(schema !== undefined && !Object.hasOwn(base, '$schema') && { $schema: schema }), ...structuredClone(base) };
  for (const entry of SCHEMA) {
    const value = values[entry.key];
    if (value === undefined || hasLeaf(base, entry.key)) continue;
    if (isRequired(entry) || value !== defaultFor(entry, values)) setLeaf(data, entry.key, value);
  }
  return data;
}

/**
 * @param {InitOptions} options
 * @returns {string[]}
 */
export function init({ root, read, flowPath, configPath, args, dryRun, usage }) {
  const given = givenValues(args, usage);
  const detected = detectedValues({ root, read, flowPath });
  const path = configPath ?? join(root, 'flow.config.json');
  const existing = existingFile(path);
  const held = Object.keys(given).find((key) => existing !== undefined && hasLeaf(existing, key));
  if (held !== undefined) throw new Error(`${held} is set in ${path}: use flow config set --project`);
  const values = derive({ ...detected, ...given, ...(existing && fileValues(existing)) });
  const schemaFile = insideRoot(root, join(dirname(flowPath), 'config.schema.json'));
  const text = JSON.stringify(buildFile(existing, schemaFile === undefined ? undefined : `./${schemaFile}`, values), null, 2);
  const absent = SCHEMA.filter((entry) => isRequired(entry) && values[entry.key] === undefined);
  const required = new Set(absent.map(({ key }) => `${path}: ${key} is required`));
  const errors = configErrors([{ name: 'project', path, raw: text }]).filter((error) => !required.has(error));
  if (errors.length > 0) throw new Error(errors.join('\n'));
  const missing = absent.map(({ key, description }) => `missing ${key} ${description}`);
  if (dryRun) return [...text.split('\n'), ...missing];
  if (missing.length > 0) throw new Error(missing.join('\n'));
  writeAtomic(path, `${text}\n`);
  return [`flow.config.json written: ${path}`];
}
