import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { runHeartbeat } from '../.claude/skills/flow/hooks/heartbeat.mjs';
import { changeSlot, findSlot, readFlowConfig, stateRoot } from '../.claude/skills/flow/hooks/slot.mjs';
import { defaultValues, loadLayers, SCHEMA } from './flow/config.mjs';
import { claim, cli, changeSlot as cliChangeSlot, listSlots, slotsDir, writeTurns } from './flow/flow.mjs';

// A git hook sets GIT_DIR, which would point the commands at the real repository.
for (const name of Object.keys(process.env)) if (name.startsWith('GIT_')) delete process.env[name];

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const branch = 'feat/7-pick';
const sessionId = 's1';
const minute = 60 * 1000;
const neutral = {
  labels: { parked: 'idle', question: 'owner-wait', priority: 'first' },
  board: { statusField: 'Column', inProgress: 'Doing' },
  baseRef: 'trunk',
  worktreeSetup: 'make setup',
  orderCommand: 'make order',
  milestoneCommand: 'make milestone',
  startCommand: 'make start',
  gateCommand: 'make gate',
  installCommand: 'make install',
  mainCheckCommand: 'make check',
  lockfile: 'deps.lock',
  planDir: '.plans',
  questionSkill: 'ask',
  commitSkill: 'commit',
  flowDir: 'lib/flow',
};

/**
 * @param {Record<string, unknown>} config
 * @returns {string}
 */
function configDir(config) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'flow-format-')));
  writeFileSync(join(dir, 'flow.config.json'), JSON.stringify(config));
  execFileSync('git', ['init', '-q', '-b', branch], { cwd: dir });
  return dir;
}

/**
 * @param {Record<string, any>} target
 * @param {string} key
 * @param {unknown} value
 */
function setAt(target, key, value) {
  const names = key.split('.');
  const last = /** @type {string} */ (names.pop());
  let node = target;
  for (const name of names) node = node[name] ??= {};
  node[last] = value;
}

/**
 * @param {string} dir
 * @returns {string}
 */
function mainCheckout(dir) {
  return dirname(execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: dir, encoding: 'utf8' }).trim());
}

/**
 * @param {Record<string, unknown>} [extra]
 * @param {{ key: string, name: string }} [group]
 */
function freshRepo(extra = { stateDir: 'agreed' }, group = undefined) {
  const repo = configDir({ ...neutral, ...extra });
  const git = (/** @type {string[]} */ ...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '--allow-empty', '-q', '-m', 'init');
  const config = loadLayers({ project: join(repo, 'flow.config.json') });
  const commonDir = git('rev-parse', '--path-format=absolute', '--git-common-dir');
  const dir = slotsDir(commonDir, config.stateDir);
  claim(dir, 7, branch, () => false, config.slotCap, true, sessionId, false, group);
  return { repo, config, commonDir, dir, root: stateRoot(repo, config.stateDir) };
}

/**
 * @param {string} repo
 * @param {Record<string, string>} answers
 * @param {Record<string, string>} [env]
 */
function flow(repo, answers, env = { CLAUDE_CODE_SESSION_ID: 'own' }) {
  /** @param {string[]} command */
  const read = (command) => {
    const key = command.join(' ');
    if (key in answers) return /** @type {string} */ (answers[key]);
    if (command[0] === 'git') return execFileSync('git', command.slice(1), { cwd: repo, encoding: 'utf8' }).trim();
    throw new Error(`unexpected read: ${key}`);
  };
  return (/** @type {string[]} */ ...args) => cli([...args, '--root', repo], env, read);
}

const beatInput = (/** @type {string} */ repo) => ({ session_id: sessionId, cwd: repo, hook_event_name: 'PostToolUse', tool_name: 'Bash' });

describe('hook and CLI agree on the slot format', () => {
  it('hook and CLI use one slots folder', () => {
    const { repo, config, commonDir, root } = freshRepo();
    expect(join(root, 'slots')).toBe(slotsDir(commonDir, config.stateDir));
    expect(findSlot(root, sessionId, undefined)?.issue).toBe(7);
    expect(listSlots(join(root, 'slots')).map((slot) => slot.issue)).toEqual([7]);
    expect(existsSync(join(repo, '.git', config.stateDir, 'slots', '7.json'))).toBe(true);
  });

  it('hook reads the stateDir, label, maxTurns and planDir that the loader reads', () => {
    const configs = [
      configDir(JSON.parse(readFileSync(join(repoRoot, 'flow.config.json'), 'utf8'))),
      configDir(neutral),
      configDir({ ...neutral, stateDir: 'x', maxTurns: 7 }),
    ];
    for (const dir of configs) {
      const loaded = loadLayers({ project: join(mainCheckout(dir), 'flow.config.json') });
      expect(readFlowConfig(dir)).toEqual({
        stateDir: loaded.stateDir,
        question: loaded.labels.question,
        maxTurns: loaded.maxTurns,
        planDir: loaded.planDir,
      });
    }
    expect(readFlowConfig(configs[1] ?? '')).toMatchObject({ stateDir: defaultValues().stateDir, maxTurns: defaultValues().maxTurns });
    expect(readFlowConfig(configs[2] ?? '')).toMatchObject({ stateDir: 'x', maxTurns: 7 });
  });

  it('hook reads only project-scope keys', () => {
    /** @type {Record<string, any>} */
    const file = {};
    for (const { key } of SCHEMA) setAt(file, key, `sentinel:${key}`);
    const read = readFlowConfig(configDir(file));
    const keys = Object.values(read ?? {}).map((value) => String(value).replace('sentinel:', ''));
    expect(keys.sort()).toEqual(['labels.question', 'maxTurns', 'planDir', 'stateDir']);
    for (const key of keys) expect(SCHEMA.find((entry) => entry.key === key)?.scope).toBe('project');
  });

  it('hook falls back to the schema default of each key it reads', () => {
    const read = readFlowConfig(configDir({}));
    const keys = { stateDir: 'stateDir', question: 'labels.question', maxTurns: 'maxTurns', planDir: 'planDir' };
    const defaults = defaultValues();
    for (const [field, key] of Object.entries(keys)) {
      expect(/** @type {Record<string, unknown>} */ (read)[field]).toEqual(key.split('.').reduce((node, name) => node?.[name], defaults));
    }
  });

  it('hook reads the flow.config.json of the main checkout from a linked worktree', () => {
    const main = configDir({ stateDir: 'main-state' });
    const linked = join(realpathSync(mkdtempSync(join(tmpdir(), 'flow-format-'))), 'linked');
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '--allow-empty', '-q', '-m', 'init'], { cwd: main });
    execFileSync('git', ['worktree', 'add', '-q', '-b', 'linked', linked], { cwd: main });
    writeFileSync(join(linked, 'flow.config.json'), JSON.stringify({ stateDir: 'linked-state' }));
    expect(readFlowConfig(linked)?.stateDir).toBe('main-state');
  });

  it('every hook reads the config through readFlowConfig', () => {
    const hooks = fileURLToPath(new URL('../.claude/skills/flow/hooks/', import.meta.url));
    const readers = readdirSync(hooks).filter(
      (name) => !name.endsWith('.test.mjs') && readFileSync(join(hooks, name), 'utf8').includes('flow.config.json'),
    );
    expect(readers).toEqual(['slot.mjs']);
  });

  it('CLI status prints the heartbeat a hook wrote', () => {
    const { repo } = freshRepo();
    const sessions = JSON.stringify([
      { pid: 11, cwd: repo, sessionId, status: 'busy' },
      { pid: 12, cwd: repo, sessionId: 'own', status: 'busy' },
    ]);
    runHeartbeat(beatInput(repo), { CLAUDE_PROJECT_DIR: repo }, { now: () => new Date(Date.now() - 5 * minute) });
    expect(flow(repo, { 'claude agents --json': sessions })('status').split('\n').at(-1)).toBe(`#7 slot 1 - ${branch} - busy - heartbeat 5m`);
  });

  it('the group survives the hook heartbeats and the CLI phase', () => {
    const { repo, dir } = freshRepo(undefined, { key: 'parent:5', name: 'Feature' });
    const env = { CLAUDE_PROJECT_DIR: repo };
    runHeartbeat(beatInput(repo), env, { now: () => new Date() });
    runHeartbeat(beatInput(repo), env, { now: () => new Date() });
    flow(repo, {})('phase', '7', 'planned');
    expect(listSlots(dir)[0]).toMatchObject({ group: 'parent:5', number: 1 });
    const sessions = JSON.stringify([
      { pid: 11, cwd: repo, sessionId, status: 'busy' },
      { pid: 12, cwd: repo, sessionId: 'own', status: 'busy' },
    ]);
    writeTurns(dir, {}, { 'parent:5': { turnAt: '2026-12-02T12:00:00+01:00' } });
    const lines = flow(repo, { 'claude agents --json': sessions })('status').split('\n');
    expect(lines[1]).toBe('group #5 Feature slots 1');
    expect(lines[2]).toMatch(/^#7 slot 1 parent:5 /);
  });

  it('CLI phase resets the turns a hook counted', () => {
    const { repo, dir } = freshRepo();
    const env = { CLAUDE_PROJECT_DIR: repo };
    runHeartbeat(beatInput(repo), env, { now: () => new Date() });
    runHeartbeat(beatInput(repo), env, { now: () => new Date() });
    expect(listSlots(dir)[0]?.turns).toBe(2);
    flow(repo, {})('phase', '7', 'planned');
    expect(listSlots(dir)[0]).toMatchObject({ phase: 'planned', turns: 0 });
  });

  it('hook waits for a lock the CLI holds', () => {
    const { dir, root } = freshRepo();
    /** @type {boolean | undefined} */
    let hookChanged;
    cliChangeSlot(dir, 7, (slot) => {
      hookChanged = changeSlot(root, 7, (current) => ({ ...current, question: 'x' }), 50);
      return slot;
    });
    expect(hookChanged).toBe(false);
    expect(listSlots(dir)[0]).not.toHaveProperty('question');
  });
});
