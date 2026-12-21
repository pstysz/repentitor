import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inspectConfig, keyDescription, SCHEMA, unknownKeys } from './config.mjs';
import { baseRemote } from './config-command.mjs';
import { readSessions } from './flow.mjs';
import { MANAGERS } from './init.mjs';
import { sessionsKnown } from './resume.mjs';

/** @typedef {Pick<import('./adapters/index.mjs').Tracker, 'repository' | 'labels' | 'createLabel' | 'boardGaps' | 'fixBoard'>} DoctorTracker */
/** @typedef {(write: boolean) => { tracker: DoctorTracker, sessions: import('./adapters/index.mjs').Sessions }} DoctorAdapters */
/** @typedef {{ layers: import('./config.mjs').Layer[], root: string, env: Record<string, string | undefined>, read: (command: string[]) => string, write?: (command: string[]) => string, fix: string | undefined, flowPath: string, usage: string }} DoctorOptions */
/** @typedef {DoctorOptions & { inspection: ReturnType<typeof inspectConfig>, adapters: () => ReturnType<DoctorAdapters> }} DoctorContext */
/** @typedef {{ causes: string[], repair?: () => void }} Outcome */

const COMMAND_KEYS = ['worktreeSetup', 'orderCommand', 'gateCommand', 'installCommand', 'mainCheckCommand'];
const SKILL_KEYS = ['startCommand', 'milestoneCommand', 'questionSkill', 'commitSkill'];
const MANAGER_NAMES = MANAGERS.map(({ name }) => name);
const FIXABLE = ['labels', 'board', 'baseRef'];

/**
 * @param {unknown} error
 * @returns {string}
 */
function firstLine(error) {
  return (error instanceof Error ? error.message : String(error)).split('\n')[0] ?? '';
}

/**
 * @param {DoctorContext} context
 * @param {string} key
 * @returns {unknown}
 */
function configValue({ inspection }, key) {
  /** @type {unknown} */
  let node = inspection.config;
  for (const name of key.split('.')) {
    if (typeof node !== 'object' || node === null || !Object.hasOwn(node, name)) return undefined;
    node = /** @type {Record<string, unknown>} */ (node)[name];
  }
  return node;
}

/**
 * @param {DoctorContext} context
 * @param {string} key
 * @returns {string}
 */
function need(context, key) {
  const value = configValue(context, key);
  if (value === undefined) throw new Error(`${key} has no valid value`);
  return String(value);
}

/**
 * @param {DoctorContext} context
 * @returns {Outcome}
 */
function checkLabels(context) {
  const wanted = SCHEMA.filter(({ key }) => key.startsWith('labels.')).flatMap((entry) => {
    if (entry.optional && configValue(context, entry.key) === undefined) return [];
    return [{ key: entry.key, name: need(context, entry.key) }];
  });
  const { tracker } = context.adapters();
  const existing = new Set(tracker.labels());
  /** @type {Map<string, string>} */
  const missing = new Map();
  for (const { key, name } of wanted) if (!existing.has(name) && !missing.has(name)) missing.set(name, key);
  if (missing.size === 0) return { causes: [] };
  return {
    causes: [`missing ${[...missing.keys()].join(', ')}`],
    repair: () => {
      for (const [name, key] of missing) tracker.createLabel(name, keyDescription(key));
    },
  };
}

/**
 * @param {DoctorContext} context
 * @returns {Outcome}
 */
function checkBoard(context) {
  const statusField = need(context, 'board.statusField');
  const inProgress = need(context, 'board.inProgress');
  const { tracker } = context.adapters();
  const gaps = tracker.boardGaps();
  if (gaps.length === 0) return { causes: [] };
  const causes = gaps.map((gap) => {
    if (gap.singleSelect === false) return `project ${gap.project}: field ${statusField} is not a single select field`;
    if (gap.field === undefined) return `project ${gap.project}: field ${statusField} not found`;
    return `project ${gap.project}: ${statusField} option ${inProgress} not found`;
  });
  const creatable = !inProgress.includes(',');
  const fixable = gaps.every((gap) => gap.singleSelect !== false && (gap.field !== undefined || creatable));
  if (!fixable) return { causes };
  return {
    causes,
    repair: () => {
      for (const gap of gaps) tracker.fixBoard(gap);
    },
  };
}

/**
 * @param {DoctorContext} context
 * @returns {Outcome}
 */
function checkBaseRef(context) {
  const baseRef = need(context, 'baseRef');
  try {
    context.read(['git', 'rev-parse', '--verify', '--quiet', baseRef]);
    return { causes: [] };
  } catch {}
  const remote = baseRemote(context.read, baseRef);
  const { write } = context;
  const cause = `${baseRef} is not a known ref`;
  if (remote === undefined) return { causes: [cause] };
  return {
    causes: [cause],
    repair: () => {
      if (write === undefined) throw new Error('the baseRef fix needs a write runner');
      write(['git', 'fetch', remote]);
    },
  };
}

/**
 * @param {DoctorContext} context
 * @returns {Outcome}
 */
function checkLockfile(context) {
  const lockfile = need(context, 'lockfile');
  return { causes: existsSync(join(context.root, lockfile)) ? [] : [`${lockfile} not found in ${context.root}`] };
}

/**
 * @param {string[]} words
 * @returns {{ script: string | undefined, dir: string | undefined }}
 */
function runTarget(words) {
  /** @type {string | undefined} */
  let script;
  /** @type {string | undefined} */
  let dir;
  for (let index = 0; index < words.length; index += 1) {
    const word = /** @type {string} */ (words[index]);
    if (word === '--') break;
    if (word === '-w' || word === '--workspace') {
      dir = words[index + 1];
      index += 1;
    } else if (word.startsWith('--workspace=')) dir = word.slice('--workspace='.length);
    else if (!word.startsWith('-') && script === undefined) script = word;
  }
  return { script, dir };
}

/**
 * @param {string} file
 * @param {string} script
 * @returns {string | undefined}
 */
function scriptCause(file, script) {
  if (!existsSync(file)) return `${file} not found`;
  /** @type {unknown} */
  let scripts;
  try {
    scripts = JSON.parse(readFileSync(file, 'utf8')).scripts;
  } catch (error) {
    return `${file}: ${firstLine(error)}`;
  }
  const found = typeof scripts === 'object' && scripts !== null && Object.hasOwn(scripts, script);
  return found ? undefined : `script ${script} missing from ${file}`;
}

/**
 * @param {string} root
 * @param {string} key
 * @param {string} command
 * @returns {string[]}
 */
function scriptProblems(root, key, command) {
  return command.split(/&&|\|\||(?<![<>])&(?!>)|[;|()\n]/).flatMap((segment) => {
    const words = segment.trim().split(/\s+/);
    const start = words.findIndex((word, index) => MANAGER_NAMES.includes(word) && words[index + 1] === 'run');
    if (start === -1) return [];
    const { script, dir } = runTarget(words.slice(start + 2));
    if (script === undefined) return [];
    const cause = scriptCause(join(root, dir ?? '', 'package.json'), script);
    return cause === undefined ? [] : [`${key} ${cause}`];
  });
}

/**
 * @param {DoctorContext} context
 * @returns {Outcome}
 */
function checkCommands(context) {
  const causes = COMMAND_KEYS.flatMap((key) => {
    const value = configValue(context, key);
    if (value === undefined) return [`${key} has no valid value`];
    try {
      context.read(['sh', '-n', '-c', String(value)]);
    } catch {
      return [`${key} fails sh -n`];
    }
    return scriptProblems(context.root, key, String(value));
  });
  return { causes };
}

/**
 * @param {string} skillsDir
 * @returns {Map<string, string>}
 */
function plugins(skillsDir) {
  /** @type {Map<string, string>} */
  const found = new Map();
  if (!existsSync(skillsDir)) return found;
  for (const entry of readdirSync(skillsDir, { withFileTypes: true })) {
    const manifest = join(skillsDir, entry.name, '.claude-plugin', 'plugin.json');
    if (!entry.isDirectory() || !existsSync(manifest)) continue;
    try {
      const { name } = JSON.parse(readFileSync(manifest, 'utf8'));
      if (typeof name === 'string') found.set(name, join(skillsDir, entry.name));
    } catch {}
  }
  return found;
}

/**
 * @param {string} skillsDir
 * @param {Map<string, string>} pluginDirs
 * @param {string} name
 * @param {string | undefined} home
 * @returns {boolean}
 */
function hasSkill(skillsDir, pluginDirs, name, home) {
  const inPlugin = (/** @type {string} */ dir, /** @type {string} */ skill) => existsSync(join(dir, 'skills', skill, 'SKILL.md'));
  const colon = name.indexOf(':');
  if (colon !== -1) {
    const dir = pluginDirs.get(name.slice(0, colon));
    return dir !== undefined && inPlugin(dir, name.slice(colon + 1));
  }
  return (
    existsSync(join(skillsDir, name, 'SKILL.md')) ||
    (home !== undefined && home !== '' && existsSync(join(home, '.claude', 'skills', name, 'SKILL.md'))) ||
    [...pluginDirs.values()].some((dir) => inPlugin(dir, name))
  );
}

/**
 * @param {DoctorContext} context
 * @returns {Outcome}
 */
function checkSkills(context) {
  const skillsDir = join(context.root, '.claude', 'skills');
  const pluginDirs = plugins(skillsDir);
  const causes = SKILL_KEYS.flatMap((key) => {
    const value = configValue(context, key);
    if (value === undefined) return [`${key} has no valid value`];
    const name = String(value).replace(/^\//, '').split(/\s+/)[0] ?? '';
    return name !== '' && hasSkill(skillsDir, pluginDirs, name, context.env.HOME) ? [] : [`${key} ${value} names no skill`];
  });
  return { causes };
}

/**
 * @param {DoctorContext} context
 * @returns {Outcome}
 */
function checkRunner(context) {
  const runner = need(context, 'adapters.runner');
  const commands =
    runner === 'herdr'
      ? [
          ['hc', '--version'],
          ['herdr-app', '--version'],
        ]
      : runner === 'tmux'
        ? [['tmux', '-V']]
        : [];
  const causes = commands.flatMap((command) => {
    try {
      context.read(command);
      return [];
    } catch (error) {
      return [`${command.join(' ')} failed: ${firstLine(error)}`];
    }
  });
  return { causes };
}

/**
 * @param {DoctorContext} context
 * @returns {Outcome}
 */
function checkTracker(context) {
  context.adapters().tracker.repository();
  return { causes: [] };
}

/**
 * @param {DoctorContext} context
 * @returns {Outcome}
 */
function checkSessions(context) {
  const list = readSessions(context.adapters().sessions);
  return { causes: sessionsKnown(list, context.env.CLAUDE_CODE_SESSION_ID) ? [] : ['session state unknown: run outside the sandbox'] };
}

/** @type {[string, (context: DoctorContext) => Outcome][]} */
const CHECKS = [
  ['config', ({ inspection }) => ({ causes: inspection.errors })],
  ['groups', ({ inspection }) => ({ causes: inspection.groupErrors })],
  ['labels', checkLabels],
  ['board', checkBoard],
  ['baseRef', checkBaseRef],
  ['lockfile', checkLockfile],
  ['commands', checkCommands],
  ['skills', checkSkills],
  ['runner', checkRunner],
  ['tracker', checkTracker],
  ['sessions', checkSessions],
];

/**
 * @param {(context: DoctorContext) => Outcome} check
 * @param {DoctorContext} context
 * @returns {Outcome}
 */
function outcome(check, context) {
  try {
    return check(context);
  } catch (error) {
    return { causes: [firstLine(error)] };
  }
}

/**
 * @param {string} name
 * @param {Outcome} result
 * @param {string} flowPath
 * @returns {string[]}
 */
function report(name, { causes, repair }, flowPath) {
  if (causes.length === 0) return [`ok ${name}`];
  const fixLine = repair === undefined ? [] : [`fix node ${flowPath} doctor --fix ${name}`];
  return [...causes.map((cause) => `fail ${name} ${firstLine(cause)}`), ...fixLine];
}

/**
 * @param {DoctorOptions} options
 * @param {DoctorAdapters} adapters
 * @returns {{ lines: string[], failed: boolean }}
 */
export function doctor(options, adapters) {
  const { layers, fix, flowPath, usage } = options;
  const chosen = fix === undefined ? undefined : CHECKS.find(([name]) => name === fix);
  if (fix !== undefined && chosen === undefined) throw new Error(usage);
  if (fix !== undefined && !FIXABLE.includes(fix)) throw new Error(`${fix} has no fix`);
  /** @type {ReturnType<DoctorAdapters> | undefined} */
  let built;
  /** @type {DoctorContext} */
  const context = { ...options, inspection: inspectConfig(layers), adapters: () => (built ??= adapters(fix === 'labels' || fix === 'board')) };
  if (chosen !== undefined) {
    const [name, check] = chosen;
    const first = outcome(check, context);
    if (first.causes.length === 0 || first.repair === undefined) return { lines: report(name, first, flowPath), failed: first.causes.length > 0 };
    const { repair } = first;
    const fixed = outcome(() => {
      repair();
      return { causes: [] };
    }, context);
    const second = fixed.causes.length > 0 ? fixed : outcome(check, context);
    return { lines: report(name, second, flowPath), failed: second.causes.length > 0 };
  }
  const lines = CHECKS.flatMap(([name, check]) => report(name, outcome(check, context), flowPath));
  const notes = unknownKeys(layers).map((key) => `note unknown key ${key}`);
  return { lines: [...lines, ...notes], failed: lines.some((line) => line.startsWith('fail ')) };
}
