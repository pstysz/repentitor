import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runAnswered } from './answered.mjs';

// A git hook sets GIT_DIR, which would point the commands at the real repository.
for (const name of Object.keys(process.env)) if (name.startsWith('GIT_')) delete process.env[name];

const now = () => new Date('2026-12-01T10:05:00.000Z');
const record =
  'Owner answered the question of issue #7. Post a short record of the question and the answer on the issue with gh issue comment. The owner writes no comment.';

/** @param {Record<string, unknown>} extra */
function freshRepo(extra) {
  const repo = realpathSync(mkdtempSync(join(tmpdir(), 'flow-answered-')));
  execFileSync('git', ['init', '-q', '-b', 'feat/7-pick'], { cwd: repo });
  writeFileSync(join(repo, 'flow.config.json'), JSON.stringify({ stateDir: 'state', labels: { needsOwner: 'owner-wait' } }));
  const root = join(repo, '.git', 'state');
  mkdirSync(join(root, 'slots'), { recursive: true });
  writeFileSync(join(root, 'slots', '7.json'), JSON.stringify({ issue: 7, branch: 'feat/7-pick', sessionId: 's1', ...extra }));
  return { repo, root };
}

const asked = { question: 'Which one?', questionAt: '2026-12-01T10:00:00.000Z' };

/** @param {string} repo */
function input(repo) {
  const questions = [{ question: 'Which one?', header: 'Pick', options: [{ label: 'A', description: 'a' }], multiSelect: false }];
  return {
    session_id: 's1',
    cwd: repo,
    hook_event_name: 'PostToolUse',
    tool_name: 'AskUserQuestion',
    tool_input: { questions },
    tool_response: { questions, answers: { 'Which one?': 'A' }, annotations: {} },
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

/** @param {string} output */
function context(output) {
  const parsed = JSON.parse(output);
  expect(parsed.hookSpecificOutput.hookEventName).toBe('PostToolUse');
  return parsed.hookSpecificOutput.additionalContext;
}

describe('runAnswered', () => {
  it('clears the question and removes the label after an answer', () => {
    const { repo, root } = freshRepo(asked);
    const { calls, gh } = recorder();
    const output = runAnswered(input(repo), { CLAUDE_PROJECT_DIR: repo }, { gh, now });
    expect(readSlot(root)).toEqual({ issue: 7, branch: 'feat/7-pick', sessionId: 's1' });
    expect(calls).toEqual([{ args: ['issue', 'edit', '7', '--remove-label', 'owner-wait'], cwd: repo }]);
    expect(readLog(root)[0]).toMatchObject({ action: 'answer', issue: 7 });
    const text = context(output);
    expect(text).toContain(record);
    expect(text).toContain('#7');
    expect(text).toContain('The owner writes no comment.');
  });

  it('answers in full when no question was stored', () => {
    const { repo, root } = freshRepo({});
    const { calls, gh } = recorder();
    const output = runAnswered(input(repo), { CLAUDE_PROJECT_DIR: repo }, { gh, now });
    expect(calls).toHaveLength(1);
    expect(readLog(root)[0]).toMatchObject({ action: 'answer', issue: 7 });
    const text = context(output);
    expect(text).toContain(record);
    expect(text).toContain('Which one?');
    expect(text).toContain('A');
  });

  it('removes the label while the slot lock stays held', { timeout: 10000 }, () => {
    const { repo, root } = freshRepo(asked);
    writeFileSync(join(root, 'slots', '.lock'), JSON.stringify({ pid: 1, at: '2026-12-01T09:00:00.000Z' }));
    const { calls, gh } = recorder();
    const started = Date.now();
    const output = runAnswered(input(repo), { CLAUDE_PROJECT_DIR: repo }, { gh, now });
    expect(Date.now() - started).toBeGreaterThanOrEqual(1900);
    expect(calls).toHaveLength(1);
    expect(readSlot(root).question).toBe('Which one?');
    expect(readLog(root)[0]).toMatchObject({ action: 'answer', issue: 7, evidence: 'slot locked' });
    expect(context(output)).toContain(record);
  });

  it('does nothing without a matching slot', () => {
    const { repo, root } = freshRepo(asked);
    const { calls, gh } = recorder();
    execFileSync('git', ['checkout', '-q', '-b', 'feat/8-other'], { cwd: repo });
    const output = runAnswered({ ...input(repo), session_id: 's2' }, { CLAUDE_PROJECT_DIR: repo }, { gh, now });
    expect(output).toBe('');
    expect(calls).toEqual([]);
    expect(existsSync(join(root, 'log.jsonl'))).toBe(false);
    expect(readSlot(root).question).toBe('Which one?');
  });
});
