import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { appendLog, branchOf, changeSlot, findSlot, gh, readFlowConfig, readInput, stateRoot } from './slot.mjs';

// A git hook sets GIT_DIR, which would point the commands at the real repository.
for (const name of Object.keys(process.env)) if (name.startsWith('GIT_')) delete process.env[name];

const slotUrl = pathToFileURL(fileURLToPath(new URL('./slot.mjs', import.meta.url))).href;

function freshRepo() {
  const repo = mkdtempSync(join(tmpdir(), 'flow-hook-'));
  execFileSync('git', ['init', '-q', '-b', 'trunk'], { cwd: repo });
  return repo;
}

function freshRoot() {
  const root = join(mkdtempSync(join(tmpdir(), 'flow-hook-')), 'state');
  mkdirSync(join(root, 'slots'), { recursive: true });
  return root;
}

/**
 * @param {string} root
 * @param {Record<string, unknown> & { issue: number }} slot
 */
function writeSlot(root, slot) {
  writeFileSync(join(root, 'slots', `${slot.issue}.json`), JSON.stringify(slot));
}

/**
 * @param {string} root
 * @param {number} issue
 */
function readSlot(root, issue) {
  return JSON.parse(readFileSync(join(root, 'slots', `${issue}.json`), 'utf8'));
}

function fakeGh(auth = 'echo "token-of-$4"') {
  const bin = mkdtempSync(join(tmpdir(), 'flow-hook-bin-'));
  const script = join(bin, 'gh');
  writeFileSync(script, `#!/bin/sh\nif [ "$1" = auth ]; then ${auth}; else echo "token=$GH_TOKEN args=$*"; fi\n`);
  chmodSync(script, 0o755);
  return `${bin}:${process.env.PATH}`;
}

describe('readFlowConfig', () => {
  it('reads stateDir and the label from flow.config.json', () => {
    const repo = freshRepo();
    writeFileSync(join(repo, 'flow.config.json'), JSON.stringify({ stateDir: 'state', maxTurns: 50, labels: { needsOwner: 'asks' } }));
    expect(readFlowConfig(repo)).toEqual({ stateDir: 'state', needsOwner: 'asks', maxTurns: 50 });
  });

  it('applies the defaults of stateDir and maxTurns', () => {
    const repo = freshRepo();
    writeFileSync(join(repo, 'flow.config.json'), JSON.stringify({ labels: { needsOwner: 'asks' } }));
    expect(readFlowConfig(repo)).toEqual({ stateDir: 'flow', needsOwner: 'asks', maxTurns: 200 });
  });

  it('returns undefined without flow.config.json', () => {
    expect(readFlowConfig(freshRepo())).toBeUndefined();
  });
});

describe('stateRoot and branchOf', () => {
  it('resolves the state folder in the git common dir and the current branch', () => {
    const repo = freshRepo();
    expect(stateRoot(repo, 'state')).toBe(join(realpathSync(repo), '.git', 'state'));
    expect(branchOf(repo)).toBe('trunk');
  });
});

describe('findSlot', () => {
  it('finds a slot by session id before branch', () => {
    const root = freshRoot();
    writeSlot(root, { issue: 3, branch: 'feat/3-a', sessionId: 'other' });
    writeSlot(root, { issue: 4, branch: 'feat/4-b', sessionId: 'mine' });
    writeFileSync(join(root, 'slots', 'notes.json'), '{');
    expect(findSlot(root, 'mine', 'feat/3-a')?.issue).toBe(4);
    expect(findSlot(root, 'unknown', 'feat/3-a')?.issue).toBe(3);
    expect(findSlot(root, undefined, 'feat/4-b')?.issue).toBe(4);
    expect(findSlot(root, undefined, undefined)).toBeUndefined();
  });

  it('returns undefined without a slots folder', () => {
    expect(findSlot(join(freshRoot(), 'missing'), 'mine', 'feat/4-b')).toBeUndefined();
  });
});

describe('changeSlot', () => {
  it('keeps a field written by another writer under the lock', () => {
    const root = freshRoot();
    writeSlot(root, { issue: 7, branch: 'feat/7-a', phase: 'started' });
    writeSlot(root, { issue: 7, branch: 'feat/7-a', phase: 'planned' });
    expect(changeSlot(root, 7, (slot) => ({ ...slot, question: 'Which one?' }), 1000)).toBe(true);
    expect(readSlot(root, 7)).toEqual({ issue: 7, branch: 'feat/7-a', phase: 'planned', question: 'Which one?' });
    expect(readdirSync(join(root, 'slots'))).toEqual(['7.json']);
  });

  it('returns false while the lock is held', () => {
    const root = freshRoot();
    writeSlot(root, { issue: 7, branch: 'feat/7-a', phase: 'planned' });
    const lock = join(root, 'slots', '.lock');
    writeFileSync(lock, JSON.stringify({ pid: 1, at: '2026-12-01T10:00:00.000Z' }));
    expect(changeSlot(root, 7, (slot) => ({ ...slot, question: 'Which one?' }), 50)).toBe(false);
    expect(readSlot(root, 7)).toEqual({ issue: 7, branch: 'feat/7-a', phase: 'planned' });
    expect(existsSync(lock)).toBe(true);
  });

  it('returns false without the slot or without a change', () => {
    const root = freshRoot();
    writeSlot(root, { issue: 7, branch: 'feat/7-a' });
    expect(changeSlot(root, 8, (slot) => slot, 1000)).toBe(false);
    expect(changeSlot(root, 7, () => undefined, 1000)).toBe(false);
    expect(changeSlot(join(root, 'missing'), 7, (slot) => slot, 1000)).toBe(false);
    expect(readdirSync(join(root, 'slots'))).toEqual(['7.json']);
  });
});

describe('appendLog', () => {
  it('appends one log line with time first', () => {
    const root = freshRoot();
    appendLog(root, { action: 'question', issue: 7, reason: 'asked', evidence: 'Which one?' });
    appendLog(root, { action: 'answered', issue: 7, reason: 'replied', evidence: 'prompt' });
    const lines = readFileSync(join(root, 'log.jsonl'), 'utf8').split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[2]).toBe('');
    const entry = JSON.parse(String(lines[0]));
    expect(Object.keys(entry)).toEqual(['time', 'action', 'issue', 'reason', 'evidence']);
    expect(new Date(entry.time).toISOString()).toBe(entry.time);
    expect(JSON.parse(String(lines[1])).action).toBe('answered');
  });
});

describe('gh', () => {
  it('uses GH_TOKEN from the env', () => {
    const repo = freshRepo();
    expect(gh(['issue', 'view', '7'], repo, { ...process.env, PATH: fakeGh(), GH_TOKEN: 'dummy' })).toBe('token=dummy args=issue view 7');
  });

  it('looks up the token of the origin owner without GH_TOKEN', () => {
    const repo = freshRepo();
    execFileSync('git', ['remote', 'add', 'origin', 'git@example.com:someone/project.git'], { cwd: repo });
    expect(gh(['issue', 'view', '7'], repo, { ...process.env, PATH: fakeGh(), GH_TOKEN: undefined })).toBe(
      'token=token-of-someone args=issue view 7',
    );
  });

  it('runs without GH_TOKEN when the token lookup fails', () => {
    const repo = freshRepo();
    expect(gh(['issue', 'view', '7'], repo, { ...process.env, PATH: fakeGh(), GH_TOKEN: undefined })).toBe('token= args=issue view 7');
    execFileSync('git', ['remote', 'add', 'origin', 'git@example.com:someone/project.git'], { cwd: repo });
    expect(gh(['issue', 'view', '7'], repo, { ...process.env, PATH: fakeGh('exit 1'), GH_TOKEN: undefined })).toBe('token= args=issue view 7');
  });
});

describe('readInput', () => {
  it('parses the hook input from stdin', () => {
    const script = `import { ${readInput.name} } from ${JSON.stringify(slotUrl)}; process.stdout.write(JSON.stringify(${readInput.name}()));`;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], { input: '{"session_id":"s1"}', encoding: 'utf8' });
    expect(JSON.parse(result.stdout)).toEqual({ session_id: 's1' });
  });
});
