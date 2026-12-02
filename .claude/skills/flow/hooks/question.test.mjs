import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { runQuestion } from './question.mjs';

// A git hook sets GIT_DIR, which would point the commands at the real repository.
for (const name of Object.keys(process.env)) if (name.startsWith('GIT_')) delete process.env[name];

const hooksDir = fileURLToPath(new URL('.', import.meta.url));
const now = () => new Date('2026-12-01T10:00:00.000Z');

function freshRepo() {
  const repo = realpathSync(mkdtempSync(join(tmpdir(), 'flow-question-')));
  execFileSync('git', ['init', '-q', '-b', 'feat/7-pick'], { cwd: repo });
  writeFileSync(join(repo, 'flow.config.json'), JSON.stringify({ stateDir: 'state', labels: { needsOwner: 'owner-wait' } }));
  const root = join(repo, '.git', 'state');
  mkdirSync(join(root, 'slots'), { recursive: true });
  writeFileSync(join(root, 'slots', '7.json'), JSON.stringify({ issue: 7, branch: 'feat/7-pick', sessionId: 's1', phase: 'planned' }));
  return { repo, root };
}

/**
 * @param {string} repo
 * @param {string[]} questions
 */
function input(repo, questions) {
  return {
    session_id: 's1',
    cwd: repo,
    hook_event_name: 'PreToolUse',
    tool_name: 'AskUserQuestion',
    tool_input: {
      questions: questions.map((question) => ({ question, header: 'Pick', options: [{ label: 'A', description: 'a' }], multiSelect: false })),
    },
  };
}

function recorder() {
  /** @type {{ args: string[], cwd: string }[]} */
  const calls = [];
  return {
    calls,
    gh: (/** @type {string[]} */ args, /** @type {string} */ cwd) => {
      calls.push({ args, cwd });
      return '';
    },
  };
}

/** @param {string} root */
function readLog(root) {
  return readFileSync(join(root, 'log.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
}

/** @param {string} root */
function readSlot(root) {
  return JSON.parse(readFileSync(join(root, 'slots', '7.json'), 'utf8'));
}

describe('hooks.json', () => {
  it('every hook command runs a script of this folder through CLAUDE_PLUGIN_ROOT', () => {
    const json = JSON.parse(readFileSync(join(hooksDir, 'hooks.json'), 'utf8'));
    const commands = Object.values(json.hooks).flatMap((/** @type {any[]} */ groups) =>
      groups.flatMap((group) => group.hooks.map((/** @type {{ command: string }} */ hook) => hook.command)),
    );
    expect(commands.length).toBeGreaterThan(0);
    for (const command of commands) {
      const file = /^node "\$\{CLAUDE_PLUGIN_ROOT\}\/hooks\/([\w.-]+\.mjs)"; exit 0$/.exec(command)?.[1];
      expect(file, command).toBeDefined();
      expect(existsSync(join(hooksDir, String(file))), command).toBe(true);
    }
  });
});

describe('runQuestion', () => {
  it('stores the question texts and adds the label', () => {
    const { repo, root } = freshRepo();
    const { calls, gh } = recorder();
    runQuestion(input(repo, ['Which one?', 'And when?']), { CLAUDE_PROJECT_DIR: repo }, { gh, now });
    expect(readSlot(root)).toEqual({
      issue: 7,
      branch: 'feat/7-pick',
      sessionId: 's1',
      phase: 'planned',
      question: 'Which one?\n\nAnd when?',
      questionAt: '2026-12-01T10:00:00.000Z',
    });
    expect(calls).toEqual([{ args: ['issue', 'edit', '7', '--add-label', 'owner-wait'], cwd: repo }]);
    const log = readLog(root);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ action: 'question', issue: 7 });
  });

  it('stores a multi-line question with quotes', () => {
    const { repo, root } = freshRepo();
    const question = 'Pick "A" or \'B\'?\nLine two `code`.';
    runQuestion(input(repo, [question]), { CLAUDE_PROJECT_DIR: repo }, { gh: recorder().gh, now });
    expect(readSlot(root).question).toBe(question);
  });

  it('adds the label when the slot lock stays held', { timeout: 10000 }, () => {
    const { repo, root } = freshRepo();
    writeFileSync(join(root, 'slots', '.lock'), JSON.stringify({ pid: 1, at: '2026-12-01T09:00:00.000Z' }));
    const { calls, gh } = recorder();
    runQuestion(input(repo, ['Which one?']), { CLAUDE_PROJECT_DIR: repo }, { gh, now });
    expect(readSlot(root).question).toBeUndefined();
    expect(calls).toHaveLength(1);
    expect(readLog(root)[0]).toMatchObject({ action: 'question', issue: 7, evidence: 'slot locked' });
  });

  it('logs a failed label call', () => {
    const { repo, root } = freshRepo();
    const gh = () => {
      throw new Error('no network');
    };
    runQuestion(input(repo, ['Which one?']), { CLAUDE_PROJECT_DIR: repo }, { gh, now });
    expect(readSlot(root).question).toBe('Which one?');
    expect(readLog(root)[0]).toMatchObject({ action: 'question', issue: 7, evidence: 'label failed: no network' });
  });

  it('does nothing without a matching slot', () => {
    const { repo, root } = freshRepo();
    const { calls, gh } = recorder();
    const other = { ...input(repo, ['Which one?']), session_id: 's2' };
    execFileSync('git', ['checkout', '-q', '-b', 'feat/8-other'], { cwd: repo });
    runQuestion(other, { CLAUDE_PROJECT_DIR: repo }, { gh, now });
    expect(calls).toEqual([]);
    expect(existsSync(join(root, 'log.jsonl'))).toBe(false);
    expect(readSlot(root).question).toBeUndefined();
  });
});
