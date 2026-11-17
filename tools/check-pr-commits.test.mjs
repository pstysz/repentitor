import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { checkCommits } from './check-pr-commits.mjs';

const NOREPLY = 'u@users.noreply.github.com';
const PERSONAL = 'someone@example.com';

/** @type {string} */
let root;

/**
 * @param {string[]} args
 * @param {Record<string, string>} [env]
 * @returns {string}
 */
function git(args, env = {}) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', env: { ...process.env, ...env } }).trim();
}

/**
 * @param {Record<string, string>} files
 * @param {{ parents?: string[], author?: string, committer?: string }} [options]
 * @returns {string}
 */
function commit(files, { parents = [], author = NOREPLY, committer = NOREPLY } = {}) {
  git(['read-tree', '--empty']);
  for (const [path, content] of Object.entries(files)) {
    const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: root, input: content, encoding: 'utf8' }).trim();
    git(['update-index', '--add', '--cacheinfo', `100644,${blob},${path}`]);
  }
  const tree = git(['write-tree']);
  return git(['commit-tree', tree, ...parents.flatMap((parent) => ['-p', parent]), '-m', 'test'], {
    GIT_AUTHOR_NAME: 'a',
    GIT_AUTHOR_EMAIL: author,
    GIT_COMMITTER_NAME: 'c',
    GIT_COMMITTER_EMAIL: committer,
  });
}

/**
 * @param {Record<string, string>} files
 * @param {{ author?: string, committer?: string }} [options]
 * @returns {string[]}
 */
function checkOne(files, options) {
  const base = commit({ 'README.md': 'x\n' });
  const head = commit({ 'README.md': 'x\n', ...files }, { parents: [base], ...options });
  return checkCommits(`${base}..${head}`, root);
}

beforeAll(() => {
  for (const key of Object.keys(process.env)) {
    if (key.startsWith('GIT_')) delete process.env[key];
  }
  process.env.GIT_CONFIG_GLOBAL = '/dev/null';
  process.env.GIT_CONFIG_NOSYSTEM = '1';
});

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'pr-commits-'));
  git(['init', '-q']);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('checkCommits', () => {
  it('passes a clean range', () => {
    expect(checkOne({ 'src/a.ts': 'a\n' })).toEqual([]);
  });

  it('reports a personal author email with the short SHA', () => {
    const messages = checkOne({ 'a.ts': 'a\n' }, { author: PERSONAL });
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain(PERSONAL);
    expect(messages[0]).toMatch(/^[0-9a-f]{7,}/);
  });

  it('reports a personal committer email', () => {
    const messages = checkOne({ 'a.ts': 'a\n' }, { committer: PERSONAL });
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain(PERSONAL);
  });

  it('reports an empty author email and still checks the committer', () => {
    const messages = checkOne({ 'a.ts': 'a\n' }, { author: '', committer: PERSONAL });
    expect(messages).toHaveLength(2);
    expect(messages[1]).toContain(PERSONAL);
  });

  it('accepts the GitHub committer noreply@github.com', () => {
    expect(checkOne({ 'a.ts': 'a\n' }, { committer: 'noreply@github.com' })).toEqual([]);
  });

  it('reports noreply@github.com as author', () => {
    const messages = checkOne({ 'a.ts': 'a\n' }, { author: 'noreply@github.com' });
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('noreply@github.com');
  });

  it('reports an added private path', () => {
    const messages = checkOne({ 'private/x': 'x\n' });
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('private/x');
  });

  it('reports a nested private path', () => {
    const messages = checkOne({ 'a/private/x': 'x\n' });
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('a/private/x');
  });

  it('accepts a path that only starts with private', () => {
    expect(checkOne({ 'privatex/y': 'y\n' })).toEqual([]);
  });

  it('reports a private path added and deleted later in the range', () => {
    const base = commit({ 'README.md': 'x\n' });
    const added = commit({ 'README.md': 'x\n', 'private/x': 'x\n' }, { parents: [base] });
    const head = commit({ 'README.md': 'x\n' }, { parents: [added] });
    const messages = checkCommits(`${base}..${head}`, root);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('private/x');
    expect(messages[0]).toContain(added.slice(0, 7));
  });

  it('accepts the deletion of a private path', () => {
    const base = commit({ 'README.md': 'x\n', 'private/x': 'x\n' });
    const head = commit({ 'README.md': 'x\n' }, { parents: [base] });
    expect(checkCommits(`${base}..${head}`, root)).toEqual([]);
  });

  it('reports a rename into private', () => {
    const content = 'a long enough line for rename detection\n'.repeat(5);
    const base = commit({ 'docs/notes.md': content });
    const head = commit({ 'private/notes.md': content }, { parents: [base] });
    const messages = checkCommits(`${base}..${head}`, root);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('private/notes.md');
  });

  it('reports a private path that only a merge commit adds', () => {
    const base = commit({ 'README.md': 'x\n' });
    const main = commit({ 'README.md': 'x\n', 'main.ts': 'm\n' }, { parents: [base] });
    const branch = commit({ 'README.md': 'x\n', 'a.ts': 'a\n' }, { parents: [base] });
    const merge = commit({ 'README.md': 'x\n', 'main.ts': 'm\n', 'a.ts': 'a\n', 'private/x': 'x\n' }, { parents: [branch, main] });
    const messages = checkCommits(`${main}..${merge}`, root);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('private/x');
    expect(messages[0]).toContain(merge.slice(0, 7));
  });

  it('passes a clean merge of the base into the branch', () => {
    const base = commit({ 'README.md': 'x\n' });
    const main = commit({ 'README.md': 'x\n', 'main.ts': 'm\n' }, { parents: [base] });
    const branch = commit({ 'README.md': 'x\n', 'a.ts': 'a\n' }, { parents: [base] });
    const merge = commit({ 'README.md': 'x\n', 'main.ts': 'm\n', 'a.ts': 'a\n' }, { parents: [branch, main] });
    expect(checkCommits(`${main}..${merge}`, root)).toEqual([]);
  });

  it('ignores commits outside the range', () => {
    const outside = commit({ 'private/x': 'x\n' }, { author: PERSONAL, committer: PERSONAL });
    const head = commit({ 'README.md': 'x\n' }, { parents: [outside] });
    expect(checkCommits(`${outside}..${head}`, root)).toEqual([]);
  });
});

describe('command line', () => {
  const script = resolve(dirname(fileURLToPath(import.meta.url)), 'check-pr-commits.mjs');

  it('prints the checked commit count and exits 0 on a clean range', () => {
    const base = commit({ 'README.md': 'x\n' });
    const head = commit({ 'a.ts': 'a\n' }, { parents: [base] });
    const result = spawnSync(process.execPath, [script, `${base}..${head}`], { cwd: root, encoding: 'utf8' });
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe('checked 1 commits');
  });

  it('prints each problem and exits 1', () => {
    const base = commit({ 'README.md': 'x\n' });
    const head = commit({ 'private/x': 'x\n' }, { parents: [base], author: PERSONAL });
    const result = spawnSync(process.execPath, [script, `${base}..${head}`], { cwd: root, encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(PERSONAL);
    expect(result.stderr).toContain('private/x');
  });

  it('exits 2 without a range', () => {
    expect(spawnSync(process.execPath, [script], { cwd: root, encoding: 'utf8' }).status).toBe(2);
  });

  it('exits 2 on an unknown range', () => {
    expect(spawnSync(process.execPath, [script, 'nope..nada'], { cwd: root, encoding: 'utf8' }).status).toBe(2);
  });
});
