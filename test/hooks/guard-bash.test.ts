import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const hook = join(root, '.claude/hooks/guard-bash.mjs');
const flowCli = join(root, 'tools/flow/flow.mjs');

const noVerify = ['--no', 'verify'].join('-');
const noVeri = ['--no', 'veri'].join('-');
const noVerif = ['--no', 'verif'].join('-');
const hooksPath = ['core', 'hooksPath'].join('.');

const denied = [
  `git -c ${hooksPath}=/dev/null commit -m x`,
  `git -c CORE.HOOKSPATH=x commit -m x`,
  `git --config-env=${hooksPath}=H commit -m x`,
  `bash -lc 'git -c ${hooksPath}=x commit -m x'`,
  `GIT_CONFIG_COUNT=1 git commit -m x`,
  `GIT_CONFIG_PARAMETERS="'${hooksPath}=x'" git commit -m x`,
  'export GIT_CONFIG_PARAMETERS',
  'git commit -anm x',
  'git commit -an -m x',
  'git -C /tmp/r commit -an -m x',
  'A=1 git commit -an -m x',
  'cd r && git commit -anm x',
  'git commit --amend -n',
  `git commit ${noVeri} -m x`,
  `git push ${noVerif}`,
  `echo ${noVerify} > .githooks/pre-commit`,
  'git \\\n  commit -an -m x',
  'git -C x \\\n  commit -an -m x',
  `git commit ${['--no', 've"ri"fy'].join('-')}`,
  `git push "${['--no', 'ver'].join('-')}\\\nify"`,
  'find . -name git -exec git commit -an \\;',
  'sudo -u git git commit -n',
  'bash -c "git commit -an -m x"',
  "sh -c 'git commit -an'",
  'echo "$(git commit -an)"',
  'echo `git commit -an`',
  'echo "`git commit -an`"',
  'git commit -m $(cat msg.txt) -n',
  'git commit -m `cat msg.txt` -n',
  'x$(git commit -an)',
  '(cd r && git commit -an)',
  "git commit -m $(printf '%s' ')') -n",
  'echo `echo \\`git commit -n\\``',
  'git commit -m x 2>&1 -n',
  'git commit -m x &>/dev/null -n',
  'git commit -m x 1>&2 -n',
  'git commit -m "$(echo ")")" -n',
  'git commit --message -- -n',
  'git commit --author -- -n -m x',
  'git commit --mess -- -n',
  'git commit -m "add -n flag"',
  'git commit --message "add -n flag"',
  'git commit -m x -- -n',
  'git commit $(echo -n)',
  'git commit "`printf %s -n`"',
  'git commit -m $(echo x -n)',
  'git --attr-source HEAD commit -an -m x',
  'git --config-env x=Y commit -an -m x',
  'git --git-dir .git commit -an -m x',
  'git --work-tree . commit -an -m x',
  'git -C "/a b" commit -an -m x',
];

const asked = [
  'gh api -X DELETE repos/o/r/milestones/3',
  'gh api repos/o/r/milestones/3 -X delete',
  'gh api --method=DELETE repos/o/r/git/refs/heads/x',
  'gh api x -iX DELETE',
  'gh -X DELETE api repos/o/r/milestones/3',
  'gh api -X PATCH repos/o/r -f visibility=public',
  'gh api repos/o/r -f visibility=public',
  'gh api -X PATCH https://api.github.com/repos/o/r -f private=false',
  'gh api -X POST repos/o/r/transfer -f new_owner=x',
  'gh api -X post repos/o/r/transfer -f new_owner=x',
  'gh api --method=post repos/o/r/transfer -f new_owner=x',
  'gh api -X PUT repos/o/r/actions/permissions -F enabled=false',
  'gh api -X PUT repos/o/r/branches/feat/x/protection --input p.json',
  'gh api --method PUT repos/{owner}/{repo}/rulesets/1 --input r.json',
  'gh api -X PATCH repositories/123 -f visibility=public',
  'gh api -X $M repos/o/r/issues',
  'for m in 1 2; do gh api -X DELETE repos/o/r/milestones/$m; done',
  'id=$(gh api -X DELETE repos/o/r/milestones/3)',
];

const allowed = [
  `git config --get ${hooksPath}`,
  'git -c core.quotePath=false status',
  'GIT_CONFIG_GLOBAL=/dev/null git init /tmp/x',
  'git -c user.name=t -c user.email=t@x commit -m x',
  'git -C repo log | sort | uniq -c',
  'gh api repos/o/r',
  'gh api -X GET repos/o/r --jq .visibility',
  'gh api -X POST repos/o/r/issues -f title=x',
  'gh api -X PATCH repos/o/r/issues/comments/1 -f body=x',
  'gh api -X POST repos/o/r/issues/54/sub_issues -F sub_issue_id=1',
  'gh api -X PATCH repos/o/r/milestones/1 -f state=closed',
  "gh api graphql -f query='mutation { addComment(input:{}) { clientMutationId } }'",
  'gh api markdown -F text=@- -f mode=gfm',
  'git push origin $branch',
  'cat package.json',
  'cat test/hooks/guard-bash.test.ts',
  'npx vitest run test/hooks/guard-bash.test.ts',
  'git commit -m x; git log -n 1',
  'git commit -m x | tail -n 5',
  'git commit -uno -m x',
  'git commit -Sn -m x',
  'git commit -m "$(echo "a; b")" -n',
  'git commit -m "`echo "a; b"`" -n',
  `git commit -m "$(cat <<'EOF'\nfix: don't crash\nEOF\n)" -n`,
  `git commit -m "$(cat <<'EOF'\nfix: (wip\nEOF\n)" -n`,
  'git commit -mn',
  'git commit -am x',
  'git log -n 5',
  'npm test -- -n',
  `git commit -m "$(cat <<'EOF'\nfix: x\n\n-n stays text\nEOF\n)"`,
  'echo $(( 1 + 2 ))',
  'rm -rf *',
  'ls docs/*.md',
  'git commit -F "$f"',
  'git -C "$d" status',
  "sed 's/.*//' f",
  "sed -n 's/.*: //p' f",
  'grep -n ".*foo" f',
  'find . -name ".*"',
  "grep -rnE '^\\s*\\.c' f",
  "awk -F. '{print $1}' f",
  'find . -name x -exec rm {} \\;',
  'git show HEAD@{1}',
  "git grep -n 'TODO$'",
  "git log --grep='^fix$'",
  "git log --format='%h $x'",
  'git commit -m x & echo -n',
  'git commit -m x && echo -n',
  `git commit -m "$(cat <<'EOF'\nfix: don't crash\nEOF\n)"`,
  'git log --grep=\\$x',
  'git commit --author="A \\$B" -m x',
  'f=-n; git commit $f',
  'git commit -$x',
  'git $c -n',
  'git -C x $c',
  'f=-n; git commit -m -m $f',
  'f=-n; git commit -F -m $f',
  'f=-n; git commit -t -m $f',
  'git -c $k commit -m x',
  'git --config-env=$k commit -m x',
  'f=-n; git commit "$f"',
  "git commit $'-n'",
  "git -c alias.ci='commit -n' ci -m x",
  'git -c Alias.x=y status',
  'git --config-env alias.ci=V ci -m x',
  'git --config-env=ALIAS.ci=V ci -m x',
  'echo -n | xargs git commit -m x',
  'xargs -I{} git commit {}',
  'sudo -u git xargs git commit -m x',
  'f=-n; git commit -m x 2>&1 $f',
  'f=-n; git commit "\\\\$f"',
  'm="x -n"; git commit -m $m',
  'd="/tmp commit -n"; git -C $d status',
  'git commit -m $(cat msg.txt)',
  'git commit -F $(mktemp)',
  'git commit --message $(cat msg.txt)',
  'git commit --message=$(cat msg.txt)',
  'git commit -m$(cat msg.txt)',
  `git commit -m $(cat <<'EOF'\nfix: x\n\n-n stays text\nEOF\n)`,
  'git config --remove-section alias',
  'grep "$(echo x)" f',
  'grep "$(pwd)" f',
  'git push -u origin fix/56-x',
  'git push -o ci.skip origin x',
  'git push -ofoo origin x',
  'git push origin x -- -f',
];

const deniedForImplementer = [
  'git commit -m x',
  'git -C /p commit -m x',
  'cd a && git commit -m x',
  'git push',
  'git push -u origin b',
  'git rebase main',
  'git merge main',
  'git cherry-pick abc',
  'git revert HEAD',
  'git am p.patch',
  'git -c user.name=x commit -m x',
  '/usr/bin/git commit -m x',
  'bash -c "git commit -m x"',
  'echo "$(git push)"',
  'grep "$(git push)" f',
  'git pull --rebase origin main',
  'git reset --soft HEAD~1',
  "grep -rn 'git commit' docs",
  'git --git-dir .git commit -m x',
  'git --namespace x push',
];

const allowedForImplementer = [
  'git status',
  'git diff',
  'git log --grep=commit',
  'git log --grep commit',
  'git merge-base main HEAD',
  'git show HEAD:commit',
  'npm test',
];

const allowedForOthers = ['git commit -m x', 'git push', 'git rebase main'];

function cleanEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
  return { ...env, ...extra };
}

function run(input: string | object, extra: Record<string, string> = {}): Promise<{ code: number | null; stdout: string }> {
  return new Promise((done) => {
    const child = spawn('node', [hook], { stdio: ['pipe', 'pipe', 'ignore'], env: cleanEnv(extra) });
    let stdout = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.on('close', (code) => done({ code, stdout }));
    child.stdin.end(typeof input === 'string' ? input : JSON.stringify(input));
  });
}

function permission(stdout: string): string {
  return JSON.parse(stdout).hookSpecificOutput.permissionDecision;
}

describe('guard-bash decisions', () => {
  it.each(denied)('denies %s', async (command) => {
    const result = await run({ tool_name: 'Bash', tool_input: { command } });
    expect(result.code).toBe(0);
    expect(permission(result.stdout)).toBe('deny');
  });

  it.each(asked)('asks on %s', async (command) => {
    const result = await run({ tool_name: 'Bash', tool_input: { command } });
    expect(result.code).toBe(0);
    expect(permission(result.stdout)).toBe('ask');
  });

  it.each(allowed)('allows %s', async (command) => {
    const result = await run({ tool_name: 'Bash', tool_input: { command } });
    expect(result).toEqual({ code: 0, stdout: '' });
  });
});

describe('guard-bash implementer decisions', () => {
  it.each(deniedForImplementer)('denies %s for the implementer', async (command) => {
    const result = await run({ tool_name: 'Bash', agent_type: 'implementer', tool_input: { command } });
    expect(result.code).toBe(0);
    expect(permission(result.stdout)).toBe('deny');
  });

  it.each(allowedForImplementer)('allows %s for the implementer', async (command) => {
    const result = await run({ tool_name: 'Bash', agent_type: 'implementer', tool_input: { command } });
    expect(result).toEqual({ code: 0, stdout: '' });
  });

  it.each(allowedForOthers)('allows %s for the main session', async (command) => {
    const result = await run({ tool_name: 'Bash', tool_input: { command } });
    expect(result).toEqual({ code: 0, stdout: '' });
  });

  it.each(allowedForOthers)('allows %s for another agent', async (command) => {
    const result = await run({ tool_name: 'Bash', agent_type: 'Explore', tool_input: { command } });
    expect(result).toEqual({ code: 0, stdout: '' });
  });

  it.each(allowedForOthers)('denies %s for the reviewer', async (command) => {
    const result = await run({ tool_name: 'Bash', agent_type: 'reviewer', tool_input: { command } });
    expect(permission(result.stdout)).toBe('deny');
  });

  it('names the subcommand in the implementer deny reason', async () => {
    const result = await run({ tool_name: 'Bash', agent_type: 'implementer', tool_input: { command: 'git push' } });
    expect(JSON.parse(result.stdout).hookSpecificOutput.permissionDecisionReason).toBe(
      'git push is blocked for the implementer agent. The main session commits.',
    );
  });
});

describe('guard-bash hook', () => {
  it('hints at a message file when a deny matches text', async () => {
    const result = await run({ tool_name: 'Bash', tool_input: { command: `gh pr create --body "drop ${noVerify}"` } });
    expect(permission(result.stdout)).toBe('deny');
    expect(JSON.parse(result.stdout).hookSpecificOutput.permissionDecisionReason).toContain('--body-file');
  });

  it('hints at a message file when a commit -n deny matches text', async () => {
    const result = await run({ tool_name: 'Bash', tool_input: { command: 'gh pr create --title x --body "the guard blocks git commit -an"' } });
    expect(permission(result.stdout)).toBe('deny');
    expect(JSON.parse(result.stdout).hookSpecificOutput.permissionDecisionReason).toContain('--body-file');
  });

  it('names the secret scan in the hook-skip deny reason', async () => {
    const result = await run({ tool_name: 'Bash', tool_input: { command: `git -c ${hooksPath}=x commit -m x` } });
    expect(JSON.parse(result.stdout).hookSpecificOutput.permissionDecisionReason).toContain('secret scan');
  });

  it('names the gh api call in the ask reason', async () => {
    const result = await run({ tool_name: 'Bash', tool_input: { command: 'gh api -X DELETE repos/o/r/milestones/3' } });
    expect(JSON.parse(result.stdout).hookSpecificOutput.permissionDecisionReason).toContain('gh api');
  });

  it('asks on a Monitor command', async () => {
    const result = await run({ tool_name: 'Monitor', tool_input: { command: 'gh api -X DELETE repos/o/r/milestones/3' } });
    expect(permission(result.stdout)).toBe('ask');
  });

  it('prints nothing for git status', async () => {
    const result = await run({ tool_name: 'Bash', tool_input: { command: 'git status' } });
    expect(result).toEqual({ code: 0, stdout: '' });
  });

  it('exits 2 on unparsable input', async () => {
    const result = await run('not json');
    expect(result.code).toBe(2);
  });

  it('denies a Monitor command that skips the hooks', async () => {
    const result = await run({ tool_name: 'Monitor', tool_input: { command: 'git commit -an -m x' } });
    expect(permission(result.stdout)).toBe('deny');
  });
});

describe('guard-bash stopped flow', () => {
  const matched = ['node x/start-issue.mjs feat/1-x', 'gh pr create --title x', 'gh pr merge 5 --squash', 'herdr-app do tab.new --name x'];
  const unmatched = ['git status', 'npx vitest run x/start-issue.test.mjs'];
  const config = JSON.parse(readFileSync(join(root, 'flow.config.json'), 'utf8'));

  function repo(overrides: Record<string, unknown> | null): string {
    const dir = mkdtempSync(join(tmpdir(), 'guard-stop-'));
    execFileSync('git', ['init', '--quiet', dir], { env: cleanEnv() });
    if (overrides) {
      const { stateDir: _stateDir, ...rest } = config;
      writeFileSync(join(dir, 'flow.config.json'), JSON.stringify({ ...rest, ...overrides }));
    }
    return dir;
  }

  function stop(dir: string): void {
    execFileSync('node', [flowCli, 'stop', '--root', dir], { env: cleanEnv() });
  }

  function guard(command: string, dir: string) {
    return run({ tool_name: 'Bash', tool_input: { command } }, { CLAUDE_PROJECT_DIR: dir });
  }

  describe.each([
    ['a state dir', { stateDir: 'flow-x' }],
    ['the default state dir', {}],
  ])('with %s', (_name, overrides) => {
    it.each(matched)('denies %s after stop', async (command) => {
      const dir = repo(overrides);
      stop(dir);
      const result = await guard(command, dir);
      expect(result.code).toBe(0);
      expect(permission(result.stdout)).toBe('deny');
    });

    it.each(matched)('prints nothing for %s without STOP', async (command) => {
      expect(await guard(command, repo(overrides))).toEqual({ code: 0, stdout: '' });
    });

    it.each(unmatched)('prints nothing for %s after stop', async (command) => {
      const dir = repo(overrides);
      stop(dir);
      expect(await guard(command, dir)).toEqual({ code: 0, stdout: '' });
    });

    it('names the way out in the deny reason', async () => {
      const dir = repo(overrides);
      stop(dir);
      const reason = JSON.parse((await guard(matched[0] as string, dir)).stdout).hookSpecificOutput.permissionDecisionReason;
      expect(reason).toContain('npm run --silent flow -- phase');
      expect(reason).toContain('Commit');
      expect(reason).toContain('end your turn');
      expect(reason).toContain('The flow is stopped since 20');
      expect(reason).toContain('`flow orchestrate`');
    });
  });

  it('prints nothing for a matched command in a repo without a config', async () => {
    const dir = repo(null);
    mkdirSync(join(dir, '.git', 'flow'));
    writeFileSync(join(dir, '.git', 'flow', 'STOP'), JSON.stringify({ at: '2026-12-01T10:00:00.000Z' }));
    expect(await guard('gh pr create --title x', dir)).toEqual({ code: 0, stdout: '' });
  });

  it('exits 2 for a matched command outside any git repo', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'guard-stop-'));
    writeFileSync(join(dir, 'flow.config.json'), JSON.stringify(config));
    expect((await guard('gh pr create --title x', dir)).code).toBe(2);
  });
});
