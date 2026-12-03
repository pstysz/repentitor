import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { runHeartbeat } from '../.claude/skills/flow/hooks/heartbeat.mjs';
import { runQuestion } from '../.claude/skills/flow/hooks/question.mjs';
import { changeSlot, findSlot, readFlowConfig, stateRoot } from '../.claude/skills/flow/hooks/slot.mjs';
import { DEFAULTS, loadConfig } from './flow/config.mjs';
import { claim, cli, changeSlot as cliChangeSlot, listSlots, slotsDir } from './flow/flow.mjs';

// A git hook sets GIT_DIR, which would point the commands at the real repository.
for (const name of Object.keys(process.env)) if (name.startsWith('GIT_')) delete process.env[name];

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const branch = 'feat/7-pick';
const sessionId = 's1';
const minute = 60 * 1000;
const neutral = {
  labels: { waiting: 'idle', needsOwner: 'owner-wait', priority: 'first' },
  board: { statusField: 'Column', inProgress: 'Doing' },
  baseRef: 'trunk',
  worktreeSetup: 'make setup',
  orderCommand: 'make order',
  milestoneCommand: 'make milestone',
  startCommand: 'make start',
  checkWorkflow: 'Build',
  gateCommand: 'make gate',
};

/**
 * @param {Record<string, unknown>} config
 * @returns {string}
 */
function configDir(config) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'flow-format-')));
  writeFileSync(join(dir, 'flow.config.json'), JSON.stringify(config));
  return dir;
}

/**
 * @param {Record<string, unknown>} [extra]
 */
function freshRepo(extra = { stateDir: 'agreed' }) {
  const repo = configDir({ ...neutral, ...extra });
  const git = (/** @type {string[]} */ ...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', branch);
  git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '--allow-empty', '-q', '-m', 'init');
  const config = loadConfig(join(repo, 'flow.config.json'));
  const commonDir = git('rev-parse', '--path-format=absolute', '--git-common-dir');
  const dir = slotsDir(commonDir, config.stateDir);
  claim(dir, 7, branch, () => false, config.slotCap, true, sessionId);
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

const questionInput = (/** @type {string} */ repo, /** @type {string} */ question) => ({
  session_id: sessionId,
  cwd: repo,
  hook_event_name: 'PreToolUse',
  tool_name: 'AskUserQuestion',
  tool_input: { questions: [{ question, header: 'Pick', options: [{ label: 'A', description: 'a' }], multiSelect: false }] },
});

const beatInput = (/** @type {string} */ repo) => ({ session_id: sessionId, cwd: repo, hook_event_name: 'PostToolUse', tool_name: 'Bash' });

describe('hook and CLI agree on the slot format', () => {
  it('hook and CLI use one slots folder', () => {
    const { repo, config, commonDir, root } = freshRepo();
    expect(join(root, 'slots')).toBe(slotsDir(commonDir, config.stateDir));
    expect(findSlot(root, sessionId, undefined)?.issue).toBe(7);
    expect(listSlots(join(root, 'slots')).map((slot) => slot.issue)).toEqual([7]);
    expect(existsSync(join(repo, '.git', config.stateDir, 'slots', '7.json'))).toBe(true);
  });

  it('hook reads the stateDir, label and maxTurns that loadConfig reads', () => {
    const configs = [repoRoot, configDir(neutral), configDir({ ...neutral, stateDir: 'x', maxTurns: 7 })];
    for (const dir of configs) {
      const loaded = loadConfig(join(dir, 'flow.config.json'));
      expect(readFlowConfig(dir)).toEqual({ stateDir: loaded.stateDir, needsOwner: loaded.labels.needsOwner, maxTurns: loaded.maxTurns });
    }
    expect(readFlowConfig(configs[1] ?? '')).toMatchObject({ stateDir: DEFAULTS.stateDir, maxTurns: DEFAULTS.maxTurns });
    expect(readFlowConfig(configs[2] ?? '')).toMatchObject({ stateDir: 'x', maxTurns: 7 });
  });

  it('CLI next prints the question a hook stored', () => {
    const { repo } = freshRepo();
    const gh = { 'gh pr list --head feat/7-pick --state all --json state --limit 1': '[]' };
    runQuestion(questionInput(repo, 'Which name?'), { CLAUDE_PROJECT_DIR: repo }, { gh: () => '', now: () => new Date() });
    expect(flow(repo, gh)('next', '7').split('\n').at(-1)).toBe('question Which name?');
  });

  it('CLI status prints the heartbeat a hook wrote', () => {
    const { repo } = freshRepo();
    const sessions = JSON.stringify([
      { pid: 11, cwd: repo, sessionId, status: 'busy' },
      { pid: 12, cwd: repo, sessionId: 'own', status: 'busy' },
    ]);
    runHeartbeat(beatInput(repo), { CLAUDE_PROJECT_DIR: repo }, { now: () => new Date(Date.now() - 5 * minute) });
    expect(flow(repo, { 'claude agents --json': sessions })('status').split('\n').at(-1)).toBe(`#7 ${branch} - busy - heartbeat 5m`);
  });

  it('CLI inbox prints the age of a question a hook stored', () => {
    const { repo } = freshRepo();
    const sessions = JSON.stringify([
      { pid: 11, cwd: repo, sessionId, name: '7-pick', status: 'waiting', waitingFor: 'input needed' },
      { pid: 12, cwd: repo, sessionId: 'own', status: 'busy' },
    ]);
    runQuestion(questionInput(repo, 'Which name?'), { CLAUDE_PROJECT_DIR: repo }, { gh: () => '', now: () => new Date(Date.now() - 4 * minute) });
    expect(flow(repo, { 'claude agents --json': sessions })('inbox')).toBe('#7 4m 7-pick Which name?');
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
