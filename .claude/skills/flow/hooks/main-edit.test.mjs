import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { runMainEdit } from './main-edit.mjs';

// A git hook sets GIT_DIR, which would point the commands at the real repository.
for (const name of Object.keys(process.env)) if (name.startsWith('GIT_')) delete process.env[name];

const denied = {
  hookSpecificOutput: {
    hookEventName: 'PreToolUse',
    permissionDecision: 'deny',
    permissionDecisionReason: "A flow worker's main session edits no code. Dispatch an implementer agent with the change.",
  },
};

function freshRepo() {
  const repo = realpathSync(mkdtempSync(join(tmpdir(), 'flow-main-edit-')));
  execFileSync('git', ['init', '-q', '-b', 'feat/7-pick'], { cwd: repo });
  writeFileSync(join(repo, 'flow.config.json'), JSON.stringify({ stateDir: 'state', planDir: '.plans' }));
  const root = join(repo, '.git', 'state');
  mkdirSync(join(root, 'slots'), { recursive: true });
  writeFileSync(join(root, 'slots', '7.json'), JSON.stringify({ issue: 7, branch: 'feat/7-pick', sessionId: 's1', phase: 'planned' }));
  return repo;
}

/**
 * @param {string} repo
 * @param {string} toolName
 * @param {Record<string, string>} toolInput
 * @param {Record<string, string>} [extra]
 */
function input(repo, toolName, toolInput, extra = {}) {
  return { session_id: 's1', cwd: repo, hook_event_name: 'PreToolUse', tool_name: toolName, tool_input: toolInput, ...extra };
}

/** @param {string} output */
function parse(output) {
  return output === '' ? '' : JSON.parse(output);
}

describe('runMainEdit', () => {
  it('denies a slot session an Edit of code', () => {
    const repo = freshRepo();
    const output = runMainEdit(input(repo, 'Edit', { file_path: join(repo, 'app/src/x.ts') }), { CLAUDE_PROJECT_DIR: repo });
    expect(parse(output)).toEqual(denied);
  });

  it('denies a relative path outside the plan folder', () => {
    const repo = freshRepo();
    const output = runMainEdit(input(repo, 'Edit', { file_path: '.plans/../app/src/x.ts' }), { CLAUDE_PROJECT_DIR: repo });
    expect(parse(output)).toEqual(denied);
  });

  it('allows a slot session an Edit in the plan folder', () => {
    const repo = freshRepo();
    const output = runMainEdit(input(repo, 'Edit', { file_path: join(repo, '.plans/12-plan.md') }), { CLAUDE_PROJECT_DIR: repo });
    expect(output).toBe('');
  });

  it('allows a relative path in the plan folder', () => {
    const repo = freshRepo();
    const output = runMainEdit(input(repo, 'Write', { file_path: '.plans/12-plan.md' }), { CLAUDE_PROJECT_DIR: repo });
    expect(output).toBe('');
  });

  it('denies a Write of code', () => {
    const repo = freshRepo();
    const output = runMainEdit(input(repo, 'Write', { file_path: join(repo, 'app/src/x.ts') }), { CLAUDE_PROJECT_DIR: repo });
    expect(parse(output)).toEqual(denied);
  });

  it('denies a NotebookEdit outside the plan folder', () => {
    const repo = freshRepo();
    const output = runMainEdit(input(repo, 'NotebookEdit', { notebook_path: join(repo, 'notes/x.ipynb') }), { CLAUDE_PROJECT_DIR: repo });
    expect(parse(output)).toEqual(denied);
  });

  it('allows a NotebookEdit in the plan folder', () => {
    const repo = freshRepo();
    const output = runMainEdit(input(repo, 'NotebookEdit', { notebook_path: join(repo, '.plans/x.ipynb') }), { CLAUDE_PROJECT_DIR: repo });
    expect(output).toBe('');
  });

  it('denies an edit in the plan folder when the config sets no planDir', () => {
    const repo = freshRepo();
    writeFileSync(join(repo, 'flow.config.json'), JSON.stringify({ stateDir: 'state' }));
    const output = runMainEdit(input(repo, 'Edit', { file_path: join(repo, '.plans/12-plan.md') }), { CLAUDE_PROJECT_DIR: repo });
    expect(parse(output)).toEqual(denied);
  });

  it('allows a subagent call', () => {
    const repo = freshRepo();
    const call = input(repo, 'Edit', { file_path: join(repo, 'app/src/x.ts') }, { agent_id: 'a1', agent_type: 'implementer' });
    expect(runMainEdit(call, { CLAUDE_PROJECT_DIR: repo })).toBe('');
  });

  it('allows a session without a slot', () => {
    const repo = freshRepo();
    execFileSync('git', ['checkout', '-q', '-b', 'feat/8-other'], { cwd: repo });
    const call = input(repo, 'Edit', { file_path: join(repo, 'app/src/x.ts') }, { session_id: 's2' });
    expect(runMainEdit(call, { CLAUDE_PROJECT_DIR: repo })).toBe('');
  });

  it('allows a call without a flow config', () => {
    const repo = realpathSync(mkdtempSync(join(tmpdir(), 'flow-main-edit-')));
    execFileSync('git', ['init', '-q', '-b', 'feat/7-pick'], { cwd: repo });
    expect(runMainEdit(input(repo, 'Edit', { file_path: join(repo, 'app/src/x.ts') }), { CLAUDE_PROJECT_DIR: repo })).toBe('');
  });

  it('prints the deny as a script and exits 0', () => {
    const repo = freshRepo();
    const script = fileURLToPath(new URL('main-edit.mjs', import.meta.url));
    const call = JSON.stringify(input(repo, 'Edit', { file_path: join(repo, 'app/src/x.ts') }));
    const output = execFileSync('node', [script], { input: call, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: repo } });
    expect(parse(output)).toEqual(denied);
  });

  it('prints nothing as a script on bad input', () => {
    const script = fileURLToPath(new URL('main-edit.mjs', import.meta.url));
    expect(execFileSync('node', [script], { input: 'not json', encoding: 'utf8' })).toBe('');
  });

  it('checks the plan folder through a symlinked cwd', () => {
    const repo = freshRepo();
    const link = join(mkdtempSync(join(tmpdir(), 'flow-main-edit-link-')), 'repo');
    symlinkSync(repo, link);
    expect(runMainEdit(input(link, 'Write', { file_path: join(link, '.plans/p.md') }), { CLAUDE_PROJECT_DIR: link })).toBe('');
    expect(parse(runMainEdit(input(link, 'Edit', { file_path: join(link, 'app/x.ts') }), { CLAUDE_PROJECT_DIR: link }))).toEqual(denied);
  });

  it('allows a call without a path', () => {
    const repo = freshRepo();
    expect(runMainEdit(input(repo, 'Edit', {}), { CLAUDE_PROJECT_DIR: repo })).toBe('');
  });
});
