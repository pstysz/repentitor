import { randomBytes } from 'node:crypto';
import { mkdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { configErrors, defaultValues, layerPaths, readLayers, resolveConfig, SCHEMA } from './config.mjs';

/** @typedef {import('./config.mjs').LayerName} LayerName */
/** @typedef {import('./config.mjs').SchemaEntry} SchemaEntry */
/** @typedef {{ configPath: string | undefined, commonDir: string, env: Record<string, string | undefined>, read: (command: string[]) => string, json: boolean, user: boolean, local: boolean, project: boolean, usage: string }} ConfigContext */

/** @type {LayerName[]} */
const LAYER_NAMES = ['project', 'user', 'local'];

/**
 * @param {unknown} value
 * @returns {value is Record<string, any>}
 */
export function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * @param {Record<string, any>} data
 * @param {string} key
 * @returns {unknown}
 */
export function valueAt(data, key) {
  /** @type {unknown} */
  let node = data;
  for (const name of key.split('.')) {
    if (!isRecord(node) || !Object.hasOwn(node, name)) return undefined;
    node = node[name];
  }
  return node;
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
    if (!isRecord(node[name])) node[name] = {};
    node = node[name];
  }
  node[last] = value;
}

/**
 * @param {unknown} node
 * @param {string[]} names
 * @returns {boolean}
 */
function removeLeaf(node, [name = '', ...rest]) {
  if (!isRecord(node) || !Object.hasOwn(node, name)) return false;
  if (rest.length > 0) {
    if (!removeLeaf(node[name], rest)) return false;
    if (Object.keys(node[name]).length > 0) return true;
  }
  delete node[name];
  return true;
}

/**
 * @param {SchemaEntry} entry
 * @returns {string}
 */
function typeText({ type }) {
  return Array.isArray(type) ? type.join('|') : type;
}

/**
 * @param {SchemaEntry} entry
 * @returns {string}
 */
function defaultText(entry) {
  if (entry.defaultFrom !== undefined) return entry.defaultFrom;
  if (entry.default !== undefined) return JSON.stringify(entry.default);
  return entry.optional ? '-' : 'required';
}

/**
 * @param {SchemaEntry} entry
 * @returns {string}
 */
function rangeText({ type, min = 1, max }) {
  if (type === 'labelMap') return '>=0';
  if (type !== 'integer') return '-';
  return max === undefined ? `>=${min}` : `${min}..${max}`;
}

/**
 * @param {string} usage
 * @returns {string}
 */
function listing(usage) {
  const rows = SCHEMA.map((entry) => [entry.key, typeText(entry), defaultText(entry), rangeText(entry), entry.scope, entry.description].join(' '));
  return [usage.split('\n')[0], ...rows].join('\n');
}

/**
 * @param {ConfigContext} context
 * @returns {string}
 */
function show(context) {
  const paths = layerPaths(context);
  const layers = readLayers(paths);
  const { config, sources } = resolveConfig(layers);
  const defaults = defaultValues();
  const keys = SCHEMA.map(({ key, scope, description }) => ({
    key,
    value: valueAt(config, key) ?? null,
    layer: sources[key] ?? null,
    scope,
    default: valueAt(defaults, key) ?? null,
    description,
  }));
  if (!context.json) {
    return keys
      .map(({ key, value, layer, scope, description }) => `${key} ${JSON.stringify(value)} ${layer ?? '-'} ${scope} ${description}`)
      .join('\n');
  }
  const exists = (/** @type {LayerName} */ name) => layers.some((layer) => layer.name === name && layer.raw !== undefined);
  const files = {
    project: { path: paths.project, exists: exists('project') },
    user: { path: paths.user ?? null, exists: exists('user') },
    local: { path: paths.local, exists: exists('local') },
  };
  return JSON.stringify({ files, keys, values: config }, null, 2);
}

/**
 * @param {string} path
 * @param {string | undefined} raw
 * @returns {Record<string, any>}
 */
export function parseTarget(path, raw) {
  if (raw === undefined) return {};
  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(`${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!isRecord(parsed)) throw new Error(`${path}: must hold a JSON object`);
  return parsed;
}

/**
 * @param {(command: string[]) => string} read
 * @param {string} baseRef
 * @returns {string | undefined}
 */
export function baseRemote(read, baseRef) {
  return read(['git', 'remote'])
    .split('\n')
    .find((name) => name !== '' && baseRef.startsWith(`${name}/`));
}

/**
 * @param {(command: string[]) => string} read
 * @param {unknown} baseRef
 */
function refuseBaseBranch(read, baseRef) {
  if (typeof baseRef !== 'string') return;
  const remote = baseRemote(read, baseRef);
  const branch = remote === undefined ? baseRef : baseRef.slice(remote.length + 1);
  if (read(['git', 'branch', '--show-current']) === branch) {
    throw new Error(`--project refused on ${branch}, the branch of baseRef ${baseRef}: change flow.config.json on another branch`);
  }
}

/**
 * @param {string} path
 * @param {string} text
 */
export function writeAtomic(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = join(dirname(path), `.${basename(path)}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`);
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}

/**
 * @param {ConfigContext} context
 * @returns {LayerName}
 */
function chosenLayer(context) {
  const flags = LAYER_NAMES.filter((name) => context[name]);
  if (flags.length !== 1) throw new Error(context.usage);
  return /** @type {LayerName} */ (flags[0]);
}

/**
 * @param {string} key
 * @param {string} text
 * @returns {Record<string, number>}
 */
function labelMapValue(key, text) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${key} must be a JSON object`);
  }
}

/**
 * @param {string} key
 * @param {LayerName} layer
 * @param {string | undefined} text
 * @returns {number | string | Record<string, number> | undefined}
 */
export function parsedValue(key, layer, text) {
  if (text === undefined) return undefined;
  const entry = SCHEMA.find((candidate) => candidate.key === key);
  if (entry === undefined) throw new Error(`unknown key ${key}`);
  if (layer !== 'project' && entry.scope === 'project') throw new Error(`${key} has project scope: use flow config set --project`);
  if (entry.type === 'labelMap') return labelMapValue(key, text);
  return entry.type === 'integer' && /^-?\d+$/.test(text) ? Number(text) : text;
}

/**
 * @param {ConfigContext} context
 * @param {LayerName} layer
 * @returns {{ project: string, user: string | undefined, local: string }}
 */
function changePaths(context, layer) {
  const paths = layerPaths(context);
  if (layer === 'project') paths.project = join(context.read(['git', 'rev-parse', '--show-toplevel']), 'flow.config.json');
  return paths;
}

/**
 * @param {ConfigContext} context
 * @param {string} key
 * @param {string | undefined} text
 * @returns {string}
 */
function change(context, key, text) {
  const layer = chosenLayer(context);
  const value = parsedValue(key, layer, text);
  const paths = changePaths(context, layer);
  const target = paths[layer];
  if (target === undefined) throw new Error('no user config path: set XDG_CONFIG_HOME or HOME');
  const before = readLayers(paths);
  const data = parseTarget(target, before.find(({ name }) => name === layer)?.raw);
  if (layer === 'project') refuseBaseBranch(context.read, data.baseRef);
  if (value === undefined) {
    if (!removeLeaf(data, key.split('.'))) return `${key} is not set in ${target}`;
  } else setLeaf(data, key, value);
  const empty = layer !== 'project' && Object.keys(data).length === 0;
  const raw = empty ? undefined : `${JSON.stringify(data, null, 2)}\n`;
  const known = new Set(configErrors(before));
  const own = `${target}: ${key} `;
  const added = configErrors(before.map((item) => (item.name === layer ? { ...item, raw } : item))).filter(
    (error) => !known.has(error) || (value !== undefined && error.startsWith(own)),
  );
  if (added.length > 0) throw new Error(added.join('\n'));
  if (raw === undefined) unlinkSync(target);
  else writeAtomic(target, raw);
  if (layer === 'project') return 'flow.config.json changed: the change needs a PR';
  return value === undefined ? `${key} removed from ${target}` : `${key} set to ${JSON.stringify(value)} in ${target}`;
}

/**
 * @param {string[]} args
 * @param {ConfigContext} context
 * @returns {string}
 */
export function configCommand([subcommand, key, value, ...rest], context) {
  if (subcommand === undefined) return listing(context.usage);
  if (subcommand === 'show' && key === undefined) return show(context);
  if (subcommand === 'set' && key !== undefined && value !== undefined && rest.length === 0) return change(context, key, value);
  if (subcommand === 'unset' && key !== undefined && value === undefined) return change(context, key, undefined);
  throw new Error(context.usage);
}
