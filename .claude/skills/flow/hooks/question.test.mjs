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

function freshRepo() {
  const repo = realpathSync(mkdtempSync(join(tmpdir(), 'flow-question-')));
  execFileSync('git', ['init', '-q', '-b', 'feat/7-pick'], { cwd: repo });
  writeFileSync(join(repo, 'flow.config.json'), JSON.stringify({ stateDir: 'state', labels: { needsOwner: 'owner-wait' } }));
  const root = join(repo, '.git', 'state');
  mkdirSync(join(root, 'slots'), { recursive: true });
  writeFileSync(join(root, 'slots', '7.json'), JSON.stringify({ issue: 7, branch: 'feat/7-pick', sessionId: 's1', phase: 'planned' }));
  return { repo, root };
}

/** @param {string} repo */
function input(repo) {
  return {
    session_id: 's1',
    cwd: repo,
    hook_event_name: 'PreToolUse',
    tool_name: 'AskUserQuestion',
    tool_input: { questions: [{ question: 'Which one?', header: 'Pick', options: [{ label: 'A', description: 'a' }], multiSelect: false }] },
  };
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
  it('denies the question of a session that holds a slot and points it to flow ask', () => {
    const { repo, root } = freshRepo();
    expect(JSON.parse(runQuestion(input(repo), { CLAUDE_PROJECT_DIR: repo }))).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: 'A flow worker asks the owner through `flow ask <N> <file>`, then ends its turn.',
      },
    });
    expect(JSON.parse(readFileSync(join(root, 'slots', '7.json'), 'utf8'))).not.toHaveProperty('question');
    expect(existsSync(join(root, 'log.jsonl'))).toBe(false);
  });

  it('does nothing in a session without a slot', () => {
    const { repo } = freshRepo();
    execFileSync('git', ['checkout', '-q', '-b', 'feat/8-other'], { cwd: repo });
    expect(runQuestion({ ...input(repo), session_id: 's2' }, { CLAUDE_PROJECT_DIR: repo })).toBe('');
  });

  it('does nothing without a flow config', () => {
    const repo = realpathSync(mkdtempSync(join(tmpdir(), 'flow-question-')));
    expect(runQuestion(input(repo), { CLAUDE_PROJECT_DIR: repo })).toBe('');
  });
});
