import { readFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { parseArgs } from 'node:util';

/** @typedef {{ slotCap: number, activeGroups: number, stateDir: string, adapters: { tracker: string, runner: string, sessions: string }, agents: { implementer: string, reviewer: string, planJudge: string }, stallMinutes: number, ownerWaitMinutes: number, idleWakeMinutes: number, orchestratorWindow: number, maxTurns: number, cost: { runLimit: number, dayLimit: number, timeZone: string, ledgers: string }, labels: { parked: string, question: string, priority: string, planning?: string, ownerSteps?: string }, labelCaps?: Record<string, number>, trustedBotId?: number, board: { statusField: string, inProgress: string }, baseRef: string, worktreeSetup: string, orderCommand: string, milestoneCommand: string, startCommand: string, workerModel?: string, gateCommand: string, installCommand: string, mainCheckCommand: string, lockfile: string, planDir: string, questionSkill: string, commitSkill: string, flowDir: string, loginWarnHours: number, herdr?: { spaceLabel: string }, ownerQueue: { pullRequestHours: number, digestHour: number, deployWorkflow?: string } }} FlowConfig */
/** @typedef {'integer' | 'string' | 'relativePath' | 'timeZone' | 'labelMap' | string[]} KeyType */
/** @typedef {{ key: string, type: KeyType, default?: number | string, defaultFrom?: string, optional?: boolean, min?: number, max?: number, scope: 'project' | 'user', description: string }} SchemaEntry */
/** @typedef {'project' | 'user' | 'local'} LayerName */
/** @typedef {{ name: LayerName, path: string, raw: string | undefined }} Layer */
/** @typedef {LayerName | 'defaults'} Source */

/** @type {SchemaEntry[]} */
export const SCHEMA = [
  { key: 'slotCap', type: 'integer', default: 5, min: 1, scope: 'user', description: 'Most workers that run at once' },
  { key: 'activeGroups', type: 'integer', defaultFrom: 'slotCap', min: 1, scope: 'user', description: 'Most issue groups that hold a turn at once' },
  {
    key: 'stallMinutes',
    type: 'integer',
    default: 30,
    min: 1,
    scope: 'user',
    description: 'Minutes without a heartbeat before a worker counts as stalled',
  },
  {
    key: 'ownerWaitMinutes',
    type: 'integer',
    default: 20,
    min: 1,
    scope: 'user',
    description: 'Minutes a worker waits on the owner before it gives its slot back',
  },
  {
    key: 'idleWakeMinutes',
    type: 'integer',
    default: 8,
    min: 1,
    max: 9,
    scope: 'user',
    description: 'Minutes before an idle orchestrator watch wakes, below the 10-minute Bash timeout',
  },
  {
    key: 'orchestratorWindow',
    type: 'integer',
    default: 150000,
    min: 1,
    scope: 'user',
    description: 'Autocompact token window of the orchestrator session',
  },
  { key: 'loginWarnHours', type: 'integer', default: 24, min: 1, scope: 'user', description: 'Hours before the login expiry when the flow warns' },
  { key: 'cost.runLimit', type: 'integer', default: 1, min: 1, scope: 'user', description: 'Most USD one paid run may cost without a question' },
  { key: 'cost.dayLimit', type: 'integer', default: 10, min: 1, scope: 'user', description: 'Most USD of paid runs per day' },
  { key: 'cost.timeZone', type: 'timeZone', default: 'UTC', scope: 'user', description: 'Time zone that starts the spend day' },
  {
    key: 'adapters.runner',
    type: ['herdr', 'tmux', 'print'],
    default: 'print',
    scope: 'user',
    description: 'Terminal runner that starts the sessions',
  },
  { key: 'herdr.spaceLabel', type: 'string', optional: true, scope: 'user', description: 'Label of the Herdr space, required with the herdr runner' },
  { key: 'stateDir', type: 'relativePath', default: 'flow', scope: 'project', description: 'Flow state folder under the git common dir' },
  { key: 'maxTurns', type: 'integer', default: 200, min: 1, scope: 'project', description: 'Tool calls per phase before the stuck reminder' },
  { key: 'startCommand', type: 'string', default: '/flow:start-issue', scope: 'project', description: 'Command a worker session starts with' },
  {
    key: 'workerModel',
    type: 'string',
    optional: true,
    scope: 'project',
    description: 'Model of a worker main session, passed to the runner start as --model',
  },
  { key: 'cost.ledgers', type: 'relativePath', default: 'ledgers', scope: 'project', description: 'Folder of the cost ledgers' },
  { key: 'adapters.tracker', type: ['github'], default: 'github', scope: 'project', description: 'Issue tracker backend' },
  { key: 'adapters.sessions', type: ['claude-agents'], default: 'claude-agents', scope: 'project', description: 'Session list backend' },
  { key: 'agents.implementer', type: 'string', default: 'implementer', scope: 'project', description: 'Agent type that implements a task' },
  { key: 'agents.reviewer', type: 'string', default: 'reviewer', scope: 'project', description: 'Agent type that reviews a branch' },
  { key: 'agents.planJudge', type: 'string', default: 'judge', scope: 'project', description: 'Agent type that judges a plan' },
  { key: 'labels.parked', type: 'string', scope: 'project', description: 'Tracker label of an issue parked on work with no issue' },
  { key: 'labels.question', type: 'string', scope: 'project', description: 'Tracker label of an issue with an open owner question' },
  { key: 'labels.priority', type: 'string', scope: 'project', description: 'Tracker label of an issue that goes first' },
  { key: 'labels.planning', type: 'string', optional: true, scope: 'project', description: 'Tracker label of a stage planning issue' },
  {
    key: 'labels.ownerSteps',
    type: 'string',
    optional: true,
    scope: 'project',
    description: 'Tracker label of an issue with steps that only the owner does by hand',
  },
  {
    key: 'labelCaps',
    type: 'labelMap',
    optional: true,
    scope: 'project',
    description: 'Most slots that the issues of a tracker label hold at once, per label',
  },
  {
    key: 'trustedBotId',
    type: 'integer',
    min: 1,
    optional: true,
    scope: 'project',
    description: 'Tracker account id of the one bot whose issues start without a collaborator author',
  },
  { key: 'board.statusField', type: 'string', scope: 'project', description: 'Board field that holds the issue state' },
  { key: 'board.inProgress', type: 'string', scope: 'project', description: 'Board field value of a started issue' },
  { key: 'baseRef', type: 'string', scope: 'project', description: 'Ref that branches start from and merge into' },
  { key: 'lockfile', type: 'string', scope: 'project', description: 'Lockfile of the package manager' },
  { key: 'questionSkill', type: 'string', scope: 'project', description: 'Skill that shapes a question to the owner' },
  { key: 'commitSkill', type: 'string', scope: 'project', description: 'Skill that shapes commit and PR text' },
  { key: 'flowDir', type: 'string', scope: 'project', description: 'Folder of the flow CLI in the repository' },
  { key: 'worktreeSetup', type: 'string', scope: 'project', description: 'Shell command that prepares a new worktree' },
  { key: 'orderCommand', type: 'string', scope: 'project', description: 'Command that prints the issue order' },
  { key: 'milestoneCommand', type: 'string', scope: 'project', description: 'Command a milestone tab starts with' },
  { key: 'gateCommand', type: 'string', scope: 'project', description: 'Shell command that gates a merge' },
  { key: 'installCommand', type: 'string', scope: 'project', description: 'Shell command that installs the dependencies' },
  { key: 'mainCheckCommand', type: 'string', scope: 'project', description: 'Shell command that checks the main branch' },
  { key: 'planDir', type: 'relativePath', scope: 'project', description: 'Folder of the task plans in a worktree' },
  {
    key: 'ownerQueue.pullRequestHours',
    type: 'integer',
    default: 24,
    min: 1,
    scope: 'user',
    description: 'Hours an open pull request that no slot owns waits before it joins the owner queue',
  },
  {
    key: 'ownerQueue.digestHour',
    type: 'integer',
    default: 9,
    min: 0,
    max: 23,
    scope: 'user',
    description: 'Hour of the day when the owner queue digest is pushed',
  },
  {
    key: 'ownerQueue.deployWorkflow',
    type: 'string',
    optional: true,
    scope: 'project',
    description: 'Workflow of the tracker whose failed run on the base branch joins the owner queue',
  },
];

/**
 * @param {unknown} value
 * @returns {value is Record<string, any>}
 */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * @param {Record<string, any>} target
 * @param {string} key
 * @param {unknown} value
 */
function setPath(target, key, value) {
  const names = key.split('.');
  const last = /** @type {string} */ (names.pop());
  let node = target;
  for (const name of names) {
    if (!isRecord(node[name])) node[name] = {};
    node = node[name];
  }
  node[last] = value;
}

/**
 * @param {Record<string, any>} data
 * @param {string} key
 * @returns {{ found: boolean, value?: unknown }}
 */
function lookup(data, key) {
  /** @type {unknown} */
  let node = data;
  for (const name of key.split('.')) {
    if (!isRecord(node) || !Object.hasOwn(node, name)) return { found: false };
    node = node[name];
  }
  return { found: true, value: node };
}

/**
 * @param {string} zone
 * @returns {boolean}
 */
function isTimeZone(zone) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/**
 * @param {SchemaEntry} entry
 * @param {unknown} value
 * @returns {string | undefined}
 */
function leafProblem(entry, value) {
  const { type } = entry;
  if (Array.isArray(type)) return type.includes(/** @type {string} */ (value)) ? undefined : `must be one of ${type.join(', ')}`;
  if (type === 'integer') return integerProblem(entry, value);
  if (type === 'labelMap') return labelMapProblem(value);
  const text = typeof value === 'string' && value !== '';
  if (type === 'relativePath') return text && !isAbsolute(/** @type {string} */ (value)) ? undefined : 'must be a non-empty relative path';
  if (type === 'timeZone') return text && isTimeZone(/** @type {string} */ (value)) ? undefined : 'must be a time zone';
  return text ? undefined : 'must be a non-empty string';
}

/**
 * @param {SchemaEntry} entry
 * @param {unknown} value
 * @returns {string | undefined}
 */
function integerProblem({ min = 1, max }, value) {
  const number = Number.isInteger(value) ? /** @type {number} */ (value) : Number.NaN;
  if (number >= min && (max === undefined || number <= max)) return undefined;
  return max === undefined ? `must be an integer of at least ${min}` : `must be an integer from ${min} to ${max}`;
}

/**
 * @param {unknown} value
 * @returns {string | undefined}
 */
function labelMapProblem(value) {
  const valid = isRecord(value) && Object.entries(value).every(([label, cap]) => label !== '' && Number.isInteger(cap) && cap >= 0);
  return valid ? undefined : 'must map each label to an integer of at least 0';
}

const GROUPS = [...new Set(SCHEMA.filter(({ key }) => key.includes('.')).map(({ key }) => key.split('.')[0] ?? ''))];

/**
 * @param {Layer} layer
 * @param {string[]} errors
 * @returns {Record<string, any> | undefined}
 */
function parseLayer({ name, path, raw }, errors) {
  if (raw === undefined) {
    if (name === 'project') errors.push(`${path}: not found`);
    return name === 'project' ? undefined : {};
  }
  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    errors.push(`${path}: ${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  }
  if (isRecord(parsed)) return parsed;
  errors.push(`${path}: must hold a JSON object`);
  return undefined;
}

/** @typedef {{ errors: string[], groupErrors: string[], set: Map<string, { value: unknown, layer: LayerName }>, failed: Set<string> }} Evaluation */

/**
 * @param {Evaluation} state
 * @param {Layer} layer
 * @param {Record<string, any>} data
 */
function checkGroups({ errors, failed }, layer, data) {
  const local = layer.name === 'local';
  if (local && Object.hasOwn(data, 'cost')) {
    const keys = isRecord(data.cost) ? Object.keys(data.cost).map((name) => `cost.${name}`) : ['cost'];
    for (const key of keys) errors.push(`${layer.path}: ${key} must not be set in the local file: use flow config set --user`);
  }
  const broken = GROUPS.filter((group) => !(local && group === 'cost') && Object.hasOwn(data, group) && !isRecord(data[group]));
  for (const group of broken) {
    errors.push(`${layer.path}: ${group} must be an object`);
    for (const { key } of SCHEMA.filter((entry) => entry.key.startsWith(`${group}.`))) failed.add(key);
  }
}

/**
 * @param {Evaluation} state
 * @param {Layer} layer
 * @param {Record<string, any>} data
 */
function checkLeaves({ errors, set, failed }, layer, data) {
  for (const entry of SCHEMA) {
    const { found, value } = lookup(data, entry.key);
    if (!found || (layer.name === 'local' && entry.key.startsWith('cost.'))) continue;
    if (entry.scope === 'project' && layer.name !== 'project') {
      errors.push(`${layer.path}: ${entry.key} has project scope: use flow config set --project`);
      continue;
    }
    const problem = leafProblem(entry, value);
    if (problem === undefined) set.set(entry.key, { value, layer: layer.name });
    else {
      errors.push(`${layer.path}: ${entry.key} ${problem}`);
      failed.add(entry.key);
    }
  }
}

/**
 * @param {Evaluation} state
 * @param {string} projectPath
 */
function checkRequired({ errors, set, failed }, projectPath) {
  for (const entry of SCHEMA) {
    const required = entry.default === undefined && entry.defaultFrom === undefined && !entry.optional;
    if (required && !set.has(entry.key) && !failed.has(entry.key)) errors.push(`${projectPath}: ${entry.key} is required`);
  }
}

/**
 * @param {Evaluation} state
 */
function checkSpans({ errors, groupErrors, set, failed }) {
  const groups = set.get('activeGroups');
  const cap = set.get('slotCap') ?? { value: defaultOf('slotCap'), layer: 'defaults' };
  if (groups !== undefined && !failed.has('slotCap') && /** @type {number} */ (groups.value) > /** @type {number} */ (cap.value)) {
    const message = `activeGroups ${groups.value} from ${groups.layer} must not exceed slotCap ${cap.value} from ${cap.layer}`;
    errors.push(message);
    groupErrors.push(message);
  }
  const runner = set.get('adapters.runner');
  if (runner?.value === 'herdr' && !set.has('herdr.spaceLabel') && !failed.has('herdr.spaceLabel')) {
    errors.push(`adapters.runner herdr from ${runner.layer} needs herdr.spaceLabel`);
  }
}

/**
 * @param {Layer[]} layers
 * @returns {Evaluation}
 */
function evaluate(layers) {
  /** @type {Evaluation} */
  const state = { errors: [], groupErrors: [], set: new Map(), failed: new Set() };
  /** @type {string | undefined} */
  let projectPath;
  for (const layer of layers) {
    const data = parseLayer(layer, state.errors);
    if (data === undefined) continue;
    if (layer.name === 'project') projectPath = layer.path;
    checkGroups(state, layer, data);
    checkLeaves(state, layer, data);
  }
  if (projectPath !== undefined) checkRequired(state, projectPath);
  checkSpans(state);
  return state;
}

/**
 * @param {string} key
 * @returns {number | string | undefined}
 */
function defaultOf(key) {
  const entry = SCHEMA.find((candidate) => candidate.key === key);
  if (entry?.defaultFrom !== undefined) return defaultOf(entry.defaultFrom);
  return entry?.default;
}

/**
 * @param {string} key
 * @returns {string}
 */
export function keyDescription(key) {
  const entry = SCHEMA.find((candidate) => candidate.key === key);
  if (!entry) throw new Error(`unknown config key ${key}`);
  return entry.description;
}

/**
 * @returns {Record<string, any>}
 */
export function defaultValues() {
  /** @type {Record<string, any>} */
  const values = {};
  for (const { key } of SCHEMA) {
    const value = defaultOf(key);
    if (value !== undefined) setPath(values, key, value);
  }
  return values;
}

/**
 * @param {SchemaEntry} entry
 * @returns {Record<string, any>}
 */
function leafSchema({ type, default: value, defaultFrom, min, max, description }) {
  /** @type {Record<string, any>} */
  const leaf = {};
  if (Array.isArray(type)) leaf.enum = type;
  else if (type === 'integer') {
    leaf.type = 'integer';
    if (min !== undefined) leaf.minimum = min;
    if (max !== undefined) leaf.maximum = max;
  } else if (type === 'labelMap') leaf.type = 'object';
  else if (type === 'relativePath') Object.assign(leaf, { type: 'string', minLength: 1, pattern: '^[^/]' });
  else if (type === 'string') Object.assign(leaf, { type: 'string', minLength: 1 });
  else leaf.type = 'string';
  if (value !== undefined) leaf.default = value;
  leaf.description = defaultFrom === undefined ? description : `${description}. Defaults to ${defaultFrom}.`;
  return leaf;
}

/**
 * @param {SchemaEntry} entry
 * @returns {boolean}
 */
export function isRequired({ default: value, defaultFrom, optional }) {
  return value === undefined && defaultFrom === undefined && !optional;
}

/**
 * @param {SchemaEntry[]} [schema]
 * @returns {Record<string, any>}
 */
export function jsonSchema(schema = SCHEMA) {
  /** @type {Record<string, any>} */
  const properties = {};
  /** @type {string[]} */
  const required = [];
  for (const entry of schema) {
    const names = entry.key.split('.');
    const leafName = /** @type {string} */ (names.pop());
    let node = properties;
    let nodeRequired = required;
    for (const name of names) {
      node[name] ??= { type: 'object', properties: {} };
      const group = node[name];
      if (isRequired(entry)) {
        if (!nodeRequired.includes(name)) nodeRequired.push(name);
        group.required ??= [];
        nodeRequired = group.required;
      }
      node = group.properties;
    }
    node[leafName] = leafSchema(entry);
    if (isRequired(entry)) nodeRequired.push(leafName);
  }
  return { $schema: 'https://json-schema.org/draft/2020-12/schema', type: 'object', properties, required };
}

/**
 * @param {Layer[]} layers
 * @returns {string[]}
 */
export function configErrors(layers) {
  return evaluate(layers).errors;
}

/**
 * @param {Evaluation['set']} set
 * @returns {{ config: Record<string, any>, sources: Record<string, Source> }}
 */
function buildConfig(set) {
  /** @type {Record<string, any>} */
  const config = {};
  /** @type {Record<string, Source>} */
  const sources = {};
  for (const entry of SCHEMA) {
    const chosen = set.get(entry.key) ?? (entry.defaultFrom === undefined ? undefined : set.get(entry.defaultFrom));
    const value = chosen?.value ?? defaultOf(entry.key);
    if (value === undefined) continue;
    setPath(config, entry.key, value);
    sources[entry.key] = set.get(entry.key)?.layer ?? 'defaults';
  }
  return { config, sources };
}

/**
 * @param {Layer[]} layers
 * @returns {{ config: FlowConfig, sources: Record<string, Source> }}
 */
export function resolveConfig(layers) {
  const { errors, set } = evaluate(layers);
  if (errors.length > 0) throw new Error(errors.join('\n'));
  return /** @type {{ config: FlowConfig, sources: Record<string, Source> }} */ (buildConfig(set));
}

/**
 * @param {Layer[]} layers
 * @returns {{ errors: string[], groupErrors: string[], config: Partial<FlowConfig>, sources: Record<string, Source> }}
 */
export function inspectConfig(layers) {
  const { errors, groupErrors, set } = evaluate(layers);
  return { errors: errors.filter((error) => !groupErrors.includes(error)), groupErrors, ...buildConfig(set) };
}

/**
 * @param {Layer[]} layers
 * @returns {string[]}
 */
export function unknownKeys(layers) {
  return [...new Set(layers.flatMap((layer) => layerUnknownKeys(layer)))];
}

/**
 * @param {Layer} layer
 * @returns {string[]}
 */
function layerUnknownKeys(layer) {
  const data = parseLayer(layer, []) ?? {};
  return Object.entries(data).flatMap(([name, value]) => {
    if (!SCHEMA.some(({ key }) => key.split('.')[0] === name)) return [name];
    if (!GROUPS.includes(name) || !isRecord(value) || (layer.name === 'local' && name === 'cost')) return [];
    return Object.keys(value)
      .map((child) => `${name}.${child}`)
      .filter((path) => !SCHEMA.some(({ key }) => key === path));
  });
}

/**
 * @param {string} text
 * @param {string} path
 * @returns {FlowConfig}
 */
export function parseConfig(text, path) {
  return resolveConfig([{ name: 'project', path, raw: text }]).config;
}

/**
 * @param {string} path
 * @returns {string | undefined}
 */
function readOptional(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
    throw error;
  }
}

/**
 * @param {Record<string, string | undefined>} env
 * @returns {string | undefined}
 */
export function userConfigPath(env) {
  if (env.XDG_CONFIG_HOME) return join(env.XDG_CONFIG_HOME, 'flow', 'config.json');
  return env.HOME ? join(env.HOME, '.config', 'flow', 'config.json') : undefined;
}

/**
 * @param {{ configPath: string | undefined, commonDir: string, env: Record<string, string | undefined> }} options
 * @returns {{ project: string, user: string | undefined, local: string }}
 */
export function layerPaths({ configPath, commonDir, env }) {
  const project = resolveConfigPath(configPath, commonDir);
  const stateEntry = /** @type {SchemaEntry} */ (SCHEMA.find(({ key }) => key === 'stateDir'));
  const value = parseLayer({ name: 'user', path: project, raw: readOptional(project) }, [])?.stateDir;
  const stateDir = leafProblem(stateEntry, value) === undefined ? value : stateEntry.default;
  return { project, user: userConfigPath(env), local: join(commonDir, String(stateDir), 'config.json') };
}

/**
 * @param {{ project: string, user?: string | undefined, local?: string | undefined }} paths
 * @returns {Layer[]}
 */
export function readLayers({ project, user, local }) {
  /** @type {[LayerName, string | undefined][]} */
  const named = [
    ['project', project],
    ['user', user],
    ['local', local],
  ];
  return named.flatMap(([name, path]) => (path === undefined ? [] : [{ name, path, raw: readOptional(path) }]));
}

/**
 * @param {{ project: string, user?: string | undefined, local?: string | undefined }} paths
 * @returns {FlowConfig}
 */
export function loadLayers(paths) {
  return resolveConfig(readLayers(paths)).config;
}

/**
 * @param {string | undefined} configPath
 * @param {string} commonDir
 * @returns {string}
 */
function resolveConfigPath(configPath, commonDir) {
  return configPath ?? join(dirname(commonDir), 'flow.config.json');
}

/**
 * @param {unknown} value
 * @returns {string[]}
 */
function stringLeaves(value) {
  if (typeof value === 'string') return [value];
  return isRecord(value) ? Object.values(value).flatMap(stringLeaves) : [];
}

/**
 * @param {FlowConfig} config
 * @returns {string[]}
 */
export function projectStrings(config) {
  return SCHEMA.filter((entry) => entry.default === undefined && entry.defaultFrom === undefined).flatMap(({ key, type }) => {
    const { value } = lookup(config, key);
    return type === 'labelMap' && isRecord(value) ? Object.keys(value) : stringLeaves(value);
  });
}

/**
 * @param {FlowConfig} config
 * @returns {string[]}
 */
export function workerArgs(config) {
  return config.workerModel === undefined ? [] : ['--model', config.workerModel];
}

export const CLI_OPTIONS = /** @type {const} */ ({
  root: { type: 'string' },
  config: { type: 'string' },
  'dry-run': { type: 'boolean' },
  wait: { type: 'boolean' },
  first: { type: 'boolean' },
  json: { type: 'boolean' },
  ledger: { type: 'string', multiple: true },
  user: { type: 'boolean' },
  local: { type: 'boolean' },
  project: { type: 'boolean' },
  fix: { type: 'string' },
});

/**
 * @param {string[]} argv
 * @returns {{ root: string, configPath: string | undefined, dryRun: boolean, wait: boolean, first: boolean, json: boolean, ledgers: string[], user: boolean, local: boolean, project: boolean, fix: string | undefined, given: string[], positionals: string[] }}
 */
export function cliOptions(argv) {
  const { values, positionals, tokens } = parseArgs({ args: argv, allowPositionals: true, options: CLI_OPTIONS, tokens: true });
  const root = values.root ?? process.cwd();
  return {
    root,
    configPath: values.config,
    dryRun: values['dry-run'] ?? false,
    wait: values.wait ?? false,
    first: values.first ?? false,
    json: values.json ?? false,
    ledgers: values.ledger ?? [],
    user: values.user ?? false,
    local: values.local ?? false,
    project: values.project ?? false,
    fix: values.fix,
    given: tokens.flatMap((token) => (token.kind === 'option' ? [token.name] : [])),
    positionals,
  };
}
