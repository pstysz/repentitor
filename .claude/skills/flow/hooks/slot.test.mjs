import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { appendLog, branchOf, changeSlot, findSlot, readFlowConfig, readInput, stateRoot } from './slot.mjs';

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

describe('readFlowConfig', () => {
  it('reads stateDir and the label from flow.config.json', () => {
    const repo = freshRepo();
    writeFileSync(join(repo, 'flow.config.json'), JSON.stringify({ stateDir: 'state', maxTurns: 50, labels: { question: 'asks' } }));
    expect(readFlowConfig(repo)).toEqual({ stateDir: 'state', question: 'asks', maxTurns: 50, planDir: undefined });
  });

  it('applies the defaults of stateDir and maxTurns', () => {
    const repo = freshRepo();
    writeFileSync(join(repo, 'flow.config.json'), JSON.stringify({ labels: { question: 'asks' } }));
    expect(readFlowConfig(repo)).toEqual({ stateDir: 'flow', question: 'asks', maxTurns: 200, planDir: undefined });
  });

  it('reads planDir when set', () => {
    const repo = freshRepo();
    writeFileSync(join(repo, 'flow.config.json'), JSON.stringify({ planDir: '.plans' }));
    expect(readFlowConfig(repo)?.planDir).toBe('.plans');
  });

  it('returns undefined planDir when absent, empty or not a string', () => {
    for (const planDir of [undefined, '', 5]) {
      const repo = freshRepo();
      writeFileSync(join(repo, 'flow.config.json'), JSON.stringify({ planDir }));
      expect(readFlowConfig(repo)?.planDir).toBeUndefined();
    }
  });

  it('returns undefined without flow.config.json', () => {
    expect(readFlowConfig(freshRepo())).toBeUndefined();
  });

  it('returns undefined for a folder outside git', () => {
    const dir = mkdtempSync(join(tmpdir(), 'flow-hook-'));
    writeFileSync(join(dir, 'flow.config.json'), JSON.stringify({ stateDir: 'state' }));
    expect(readFlowConfig(dir)).toBeUndefined();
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

  it('finds a slot record only under the issue number of its file name', () => {
    const root = freshRoot();
    const files = { '3.json': 4, '5.json': '5', '6.json': '/../x', '0.json': 0, '007.json': 7 };
    for (const [name, issue] of Object.entries(files))
      writeFileSync(join(root, 'slots', name), JSON.stringify({ issue, branch: 'feat/3-a', sessionId: 'mine' }));
    writeFileSync(join(root, 'slots', '8.json'), 'null');
    expect(findSlot(root, 'mine', 'feat/3-a')).toBeUndefined();
    writeSlot(root, { issue: 9, branch: 'feat/3-a', sessionId: 'mine' });
    expect(findSlot(root, 'mine', 'feat/3-a')?.issue).toBe(9);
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

  it('changes a slot record only under the issue number of its file name', () => {
    const root = freshRoot();
    const other = /** @type {number} */ (/** @type {unknown} */ ('/../x'));
    const outside = { issue: other, branch: 'feat/7-a' };
    writeFileSync(join(root, 'x.json'), JSON.stringify(outside));
    writeFileSync(join(root, 'slots', '7.json'), JSON.stringify({ issue: 8, branch: 'feat/7-a' }));
    for (const issue of [other, 7, 0, 1.5]) expect(changeSlot(root, issue, (slot) => ({ ...slot, question: 'Which one?' }), 1000)).toBe(false);
    expect(JSON.parse(readFileSync(join(root, 'x.json'), 'utf8'))).toEqual(outside);
    expect(readSlot(root, 7)).toEqual({ issue: 8, branch: 'feat/7-a' });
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

describe('readInput', () => {
  it('parses the hook input from stdin', () => {
    const script = `import { ${readInput.name} } from ${JSON.stringify(slotUrl)}; process.stdout.write(JSON.stringify(${readInput.name}()));`;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], { input: '{"session_id":"s1"}', encoding: 'utf8' });
    expect(JSON.parse(result.stdout)).toEqual({ session_id: 's1' });
  });
});
