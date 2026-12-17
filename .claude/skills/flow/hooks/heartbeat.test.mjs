import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runHeartbeat } from './heartbeat.mjs';

// A git hook sets GIT_DIR, which would point the commands at the real repository.
for (const name of Object.keys(process.env)) if (name.startsWith('GIT_')) delete process.env[name];

const now = () => new Date('2026-12-01T10:00:00.000Z');

function freshRepo() {
  const repo = realpathSync(mkdtempSync(join(tmpdir(), 'flow-heartbeat-')));
  execFileSync('git', ['init', '-q', '-b', 'feat/7-pick'], { cwd: repo });
  writeFileSync(join(repo, 'flow.config.json'), JSON.stringify({ stateDir: 'state', maxTurns: 2 }));
  const root = join(repo, '.git', 'state');
  mkdirSync(join(root, 'slots'), { recursive: true });
  writeFileSync(join(root, 'slots', '7.json'), JSON.stringify({ issue: 7, branch: 'feat/7-pick', sessionId: 's1', phase: 'planned' }));
  return { repo, root };
}

/**
 * @param {string} repo
 * @param {Record<string, string>} [extra]
 */
function input(repo, extra = {}) {
  return { session_id: 's1', cwd: repo, hook_event_name: 'PostToolUse', tool_name: 'Bash', ...extra };
}

/** @param {string} root */
function readSlot(root) {
  return JSON.parse(readFileSync(join(root, 'slots', '7.json'), 'utf8'));
}

/** @param {string} root */
function readSkip(root) {
  return JSON.parse(readFileSync(join(root, 'heartbeat-skips', 's1.json'), 'utf8'));
}

/** @param {string} root */
function readLog(root) {
  return readFileSync(join(root, 'log.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
}

describe('runHeartbeat', () => {
  it('writes the heartbeat time', () => {
    const { repo, root } = freshRepo();
    expect(runHeartbeat(input(repo), { CLAUDE_PROJECT_DIR: repo }, { now })).toBe('');
    expect(readSlot(root)).toMatchObject({ heartbeat: '2026-12-01T10:00:00.000Z', turns: 1 });
  });

  it('skips while the lock is held and leaves a trace', () => {
    const { repo, root } = freshRepo();
    writeFileSync(join(root, 'slots', '.lock'), JSON.stringify({ pid: 1, at: '2026-12-01T09:00:00.000Z' }));
    expect(runHeartbeat(input(repo), { CLAUDE_PROJECT_DIR: repo }, { now })).toBe('');
    expect(readSlot(root)).toEqual({ issue: 7, branch: 'feat/7-pick', sessionId: 's1', phase: 'planned' });
    expect(existsSync(join(root, 'log.jsonl'))).toBe(false);
    expect(readSkip(root)).toEqual({ time: '2026-12-01T10:00:00.000Z', reason: 'slot 7 not written, lock timeout or slot missing' });
  });

  it('leaves no trace after a write', () => {
    const { repo, root } = freshRepo();
    runHeartbeat(input(repo), { CLAUDE_PROJECT_DIR: repo }, { now });
    expect(existsSync(join(root, 'heartbeat-skips'))).toBe(false);
  });

  it('leaves a trace when no flow config exists', () => {
    const { repo } = freshRepo();
    rmSync(join(repo, 'flow.config.json'));
    expect(runHeartbeat(input(repo), { CLAUDE_PROJECT_DIR: repo }, { now })).toBe('');
    expect(JSON.parse(readFileSync(join(repo, '.git', 'flow', 'heartbeat-skips', 's1.json'), 'utf8'))).toEqual({
      time: '2026-12-01T10:00:00.000Z',
      reason: 'no flow config',
    });
  });

  it('leaves a trace on an unreadable slot file', () => {
    const { repo, root } = freshRepo();
    writeFileSync(join(root, 'slots', '7.json'), '{');
    expect(runHeartbeat(input(repo), { CLAUDE_PROJECT_DIR: repo }, { now })).toBe('');
    expect(readSkip(root)).toEqual({ time: '2026-12-01T10:00:00.000Z', reason: expect.stringMatching(/^error /) });
  });

  it('writes the heartbeat for a subagent call', () => {
    const { repo, root } = freshRepo();
    runHeartbeat(input(repo, { agent_id: 'a1' }), { CLAUDE_PROJECT_DIR: repo }, { now });
    expect(readSlot(root).heartbeat).toBe('2026-12-01T10:00:00.000Z');
  });

  it('counts only main session calls', () => {
    const { repo, root } = freshRepo();
    runHeartbeat(input(repo), { CLAUDE_PROJECT_DIR: repo }, { now });
    runHeartbeat(input(repo, { agent_id: 'a1' }), { CLAUDE_PROJECT_DIR: repo }, { now });
    expect(readSlot(root).turns).toBe(1);
  });

  it('counts a failed call', () => {
    const { repo, root } = freshRepo();
    runHeartbeat(input(repo, { hook_event_name: 'PostToolUseFailure' }), { CLAUDE_PROJECT_DIR: repo }, { now });
    expect(readSlot(root).turns).toBe(1);
  });

  it('reminds once past maxTurns and logs it', () => {
    const { repo, root } = freshRepo();
    const env = { CLAUDE_PROJECT_DIR: repo };
    expect(runHeartbeat(input(repo), env, { now })).toBe('');
    expect(runHeartbeat(input(repo), env, { now })).toBe('');
    const third = runHeartbeat(input(repo, { hook_event_name: 'PostToolUseFailure' }), env, { now });
    expect(JSON.parse(third)).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PostToolUseFailure',
        additionalContext: 'Stuck rule: 2 tool calls in this phase. Stop and ask the owner.',
      },
    });
    expect(readLog(root)).toEqual([{ time: expect.any(String), action: 'stuck-reminder', issue: 7, reason: 'maxTurns 2', evidence: 'planned' }]);
    expect(runHeartbeat(input(repo, { agent_id: 'a1' }), env, { now })).toBe('');
    expect(runHeartbeat(input(repo), env, { now })).toBe('');
    expect(readSlot(root).turns).toBe(4);
    expect(readLog(root)).toHaveLength(1);
  });

  it('writes nothing to a slot without a match and leaves a trace', () => {
    const { repo, root } = freshRepo();
    execFileSync('git', ['checkout', '-q', '-b', 'feat/8-other'], { cwd: repo });
    expect(runHeartbeat(input(repo, { session_id: 's2' }), { CLAUDE_PROJECT_DIR: repo }, { now })).toBe('');
    expect(readSlot(root).heartbeat).toBeUndefined();
    expect(JSON.parse(readFileSync(join(root, 'heartbeat-skips', 's2.json'), 'utf8'))).toEqual({
      time: '2026-12-01T10:00:00.000Z',
      reason: 'no slot for branch feat/8-other',
    });
  });
});
