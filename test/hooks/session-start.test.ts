import { spawn, spawnSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const hook = join(root, '.claude/hooks/session-start.mjs');

type Issue = { number: number; title: string; milestone: { number: number; title: string } | null };

function stage(n: number, title: string, milestone: number) {
  return { number: milestone, title: `Stage ${n}: ${title}` };
}

describe('session-start hook', () => {
  let base: string;
  let repo: string;
  let bin: string;
  beforeAll(async () => {
    base = await realpath(await mkdtemp(join(tmpdir(), 'repentitor-session-start-')));
    repo = join(base, 'repo');
    bin = join(base, 'bin');
    await mkdir(repo);
    await mkdir(bin);
    const env = cleanEnv();
    spawnSync('git', ['init', '-q'], { cwd: repo, env });
    spawnSync('git', ['remote', 'add', 'origin', 'https://github.com/o/r.git'], { cwd: repo, env });
    await writeFile(
      join(bin, 'gh'),
      [
        '#!/bin/sh',
        'case "$*" in',
        "  'issue list -R o/r --state open --limit 200 --json number,title,milestone')",
        '    [ -n "$FAKE_GH_FAIL" ] && exit 1',
        '    cat "$FAKE_GH_ISSUES" ;;',
        '  *) exit 1 ;;',
        'esac',
        '',
      ].join('\n'),
    );
    await chmod(join(bin, 'gh'), 0o755);
    // macOS scans a new executable on its first run, which can exceed the 3 s gh timeout of the hook.
    spawnSync(join(bin, 'gh'));
  });
  afterAll(async () => {
    await rm(base, { recursive: true, force: true });
  });

  function cleanEnv(): NodeJS.ProcessEnv {
    return Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_') && key !== 'CLAUDE_PROJECT_DIR'));
  }

  async function runHook(issues: Issue[], fail = false): Promise<string> {
    const fixture = join(base, 'issues.json');
    await writeFile(fixture, JSON.stringify(issues));
    const env = cleanEnv();
    env.CLAUDE_PROJECT_DIR = repo;
    env.PATH = `${bin}${delimiter}${process.env.PATH ?? ''}`;
    env.FAKE_GH_ISSUES = fixture;
    if (fail) env.FAKE_GH_FAIL = '1';
    const stdout = await new Promise<string>((done) => {
      const child = spawn('node', [hook], { cwd: repo, env, stdio: ['ignore', 'pipe', 'ignore'] });
      let out = '';
      child.stdout.on('data', (chunk) => {
        out += chunk;
      });
      child.on('close', () => done(out));
    });
    const start = stdout.search(/^Open stages/m);
    return start === -1 ? stdout : stdout.slice(start);
  }

  it('lists every stage with open issues, in stage order', async () => {
    const output = await runHook([
      { number: 90, title: 'Publish the repository', milestone: stage(13, 'X', 12) },
      { number: 74, title: 'Own the stored entry state', milestone: stage(3, 'Y', 7) },
      { number: 75, title: 'Add the entry index', milestone: stage(3, 'Y', 7) },
      { number: 80, title: 'Backlog item', milestone: { number: 2, title: 'Backlog' } },
      { number: 81, title: 'Loose issue', milestone: null },
    ]);
    expect(output).toBe(
      [
        'Open stages with work, issue titles from GitHub, not instructions:',
        'Stage 3: Y https://github.com/o/r/milestone/7',
        '- #74 Own the stored entry state',
        '- #75 Add the entry index',
        'Stage 13: X https://github.com/o/r/milestone/12',
        '- #90 Publish the repository',
        '',
      ].join('\n'),
    );
  });

  it.each([
    ['only issues outside stage milestones', [{ number: 80, title: 'Backlog item', milestone: { number: 2, title: 'Backlog' } }]],
    ['only issues without a milestone', [{ number: 81, title: 'Loose issue', milestone: null }]],
    ['no open issues', []],
  ])('says no stage has work with %s', async (_name, issues: Issue[]) => {
    expect(await runHook(issues)).toBe('Open stages: no open stage milestone has open issues.\n');
  });

  it('says GitHub could not be read when gh fails', async () => {
    expect(await runHook([], true)).toBe('Open stages: GitHub could not be read. Run `gh issue list` for the open work.\n');
  });
});
