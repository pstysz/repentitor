import { readFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { parseArgs } from 'node:util';

/** @typedef {{ slotCap: number, activeGroups: number, stateDir: string, adapters: { tracker: string, runner: string, sessions: string }, agents: { implementer: string, reviewer: string, planJudge: string }, stallMinutes: number, idleWakeMinutes: number, orchestratorWindow: number, maxTurns: number, cost: { runLimit: number, dayLimit: number, timeZone: string, ledgers: string }, labels: { waiting: string, needsOwner: string, priority: string, ready?: string }, board: { statusField: string, inProgress: string }, baseRef: string, worktreeSetup: string, orderCommand: string, milestoneCommand: string, startCommand: string, gateCommand: string, installCommand: string, mainCheckCommand: string, lockfile: string, planDir: string, questionSkill: string, commitSkill: string, flowDir: string, loginWarnHours: number, herdr?: { spaceLabel: string } }} FlowConfig */

export const DEFAULTS = {
  slotCap: 5,
  stateDir: 'flow',
  adapters: { tracker: 'github', runner: 'print', sessions: 'claude-agents' },
  agents: { implementer: 'implementer', reviewer: 'reviewer', planJudge: 'judge' },
  stallMinutes: 30,
  idleWakeMinutes: 8,
  orchestratorWindow: 150000,
  maxTurns: 200,
  loginWarnHours: 24,
  startCommand: '/flow:start-issue',
  cost: { runLimit: 1, dayLimit: 10, timeZone: 'UTC', ledgers: 'ledgers' },
};

const PROJECT = {
  labels: { waiting: '', needsOwner: '', priority: '' },
  board: { statusField: '', inProgress: '' },
  baseRef: '',
  worktreeSetup: '',
  orderCommand: '',
  milestoneCommand: '',
  gateCommand: '',
  installCommand: '',
  mainCheckCommand: '',
  lockfile: '',
  planDir: '',
  questionSkill: '',
  commitSkill: '',
  flowDir: '',
};

const HERDR = { spaceLabel: '' };

/**
 * @param {unknown} value
 * @returns {value is Record<string, any>}
 */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * @param {unknown} value
 * @param {unknown} shape
 * @param {string} key
 * @param {string} path
 */
function validate(value, shape, key, path) {
  if (isRecord(shape)) {
    for (const [name, child] of Object.entries(shape)) {
      validate(isRecord(value) ? value[name] : undefined, child, key === '' ? name : `${key}.${name}`, path);
    }
  } else if (typeof shape === 'number') {
    if (!Number.isInteger(value) || /** @type {number} */ (value) <= 0) throw new Error(`${path}: ${key} must be a positive integer`);
  } else if (typeof value !== 'string' || value === '') {
    throw new Error(`${path}: ${key} must be a non-empty string`);
  }
}

/**
 * @param {string} text
 * @param {string} path
 * @returns {FlowConfig}
 */
export function parseConfig(text, path) {
  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
  const raw = isRecord(parsed) ? parsed : {};
  const merged = Object.fromEntries(
    Object.entries(DEFAULTS).map(([key, fallback]) => {
      if (!Object.hasOwn(raw, key)) return [key, fallback];
      if (isRecord(fallback) && !isRecord(raw[key])) throw new Error(`${path}: ${key} must be an object`);
      return [key, isRecord(fallback) ? { ...fallback, ...raw[key] } : raw[key]];
    }),
  );
  validate(merged, DEFAULTS, '', path);
  if (typeof merged.stateDir === 'string' && isAbsolute(merged.stateDir)) throw new Error(`${path}: stateDir must be a relative path`);
  if (isAbsolute(merged.cost.ledgers)) throw new Error(`${path}: cost.ledgers must be a relative path`);
  if (merged.idleWakeMinutes >= 10) throw new Error(`${path}: idleWakeMinutes must be below 10, the Bash timeout of the orchestrator watch`);
  merged.activeGroups = Object.hasOwn(raw, 'activeGroups') ? raw.activeGroups : merged.slotCap;
  validate(merged.activeGroups, 0, 'activeGroups', path);
  if (merged.activeGroups > merged.slotCap) throw new Error(`${path}: activeGroups must not exceed slotCap`);
  const project = Object.fromEntries(Object.keys(PROJECT).map((key) => [key, raw[key]]));
  validate(project, PROJECT, '', path);
  if (isAbsolute(project.planDir)) throw new Error(`${path}: planDir must be a relative path`);
  if (merged.adapters.runner === 'herdr') validate(raw.herdr, HERDR, 'herdr', path);
  return /** @type {FlowConfig} */ ({ ...merged, ...project, ...(merged.adapters.runner === 'herdr' && { herdr: raw.herdr }) });
}

/**
 * @param {string} path
 * @returns {FlowConfig}
 */
export function loadConfig(path) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') throw new Error(`${path}: not found`);
    throw error;
  }
  return parseConfig(text, path);
}

/**
 * @param {string | undefined} configPath
 * @param {string} commonDir
 * @returns {string}
 */
export function resolveConfigPath(configPath, commonDir) {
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
  return Object.entries(config)
    .filter(([key]) => !(key in DEFAULTS))
    .flatMap(([, value]) => stringLeaves(value));
}

/**
 * @param {string[]} argv
 * @returns {{ root: string, configPath: string | undefined, dryRun: boolean, wait: boolean, first: boolean, json: boolean, ledgers: string[], positionals: string[] }}
 */
export function cliOptions(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      root: { type: 'string' },
      config: { type: 'string' },
      'dry-run': { type: 'boolean' },
      wait: { type: 'boolean' },
      first: { type: 'boolean' },
      json: { type: 'boolean' },
      ledger: { type: 'string', multiple: true },
    },
  });
  const root = values.root ?? process.cwd();
  return {
    root,
    configPath: values.config,
    dryRun: values['dry-run'] ?? false,
    wait: values.wait ?? false,
    first: values.first ?? false,
    json: values.json ?? false,
    ledgers: values.ledger ?? [],
    positionals,
  };
}
