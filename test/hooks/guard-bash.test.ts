import { spawn } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const hook = join(root, '.claude/hooks/guard-bash.mjs');

const noVerify = ['--no', 'verify'].join('-');
const noVeri = ['--no', 'veri'].join('-');
const noVerif = ['--no', 'verif'].join('-');
const hooksPath = ['core', 'hooksPath'].join('.');
const hooksPathUpper = hooksPath.toUpperCase();
const ctx = 'mcp__plugin_context-mode_context-mode__ctx_';

const denied = [
  'git commit -anm x',
  'git commit -an -m x',
  'git -C /tmp/r commit -an -m x',
  'A=1 git commit -an -m x',
  'cd r && git commit -anm x',
  'git commit --amend -n',
  `git commit ${noVeri} -m x`,
  `git push ${noVerif}`,
  `git config ${hooksPath.replace('hooksPath', 'HooksPath')} /dev/null`,
  `git -c ${hooksPathUpper}=x commit -m x`,
  `echo ${noVerify} > .githooks/pre-commit`,
  'git \\\n  commit -an -m x',
  'git -C x \\\n  commit -an -m x',
  `git commit ${['--no', 've"ri"fy'].join('-')}`,
  `git config ${['core', "hooks'P'ath"].join('.')} x`,
  `printf '[core]\\n\\t${hooksPath.split('.')[1]} = x\\n' >> .git/config`,
  `git push "${['--no', 'ver'].join('-')}\\\nify"`,
  'git --attr-source HEAD commit -an -m x',
  'git --config-env x=Y commit -an -m x',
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
  'git commit -m "$(echo "a; b")" -n',
  'git commit -m "$(echo ")")" -n',
  'git commit -m "`echo "a; b"`" -n',
  `git commit -m "$(cat <<'EOF'\nfix: don't crash\nEOF\n)" -n`,
  `git commit -m "$(cat <<'EOF'\nfix: (wip\nEOF\n)" -n`,
  'git commit --message -- -n',
  'git commit --author -- -n -m x',
  'git commit --mess -- -n',
];

const asked = [
  'echo x > .githooks/pre-commit',
  "sed -i '' s/a/b/ .gitleaks.toml",
  'cat .githooks/pre-commit',
  "sed -i '' s/a/b/ .claude/settings.json",
  'cat .claude/hooks/guard-bash.mjs',
  'rm -rf .claude/hooks',
  'mv .claude/marketplace /tmp/x',
  'rm -rf .claude',
  'mv .claude /tmp/x',
  'git rm -r .claude',
  'cd .claude && rm -r hooks',
  'rm -rf ./.claude/',
  'rm -rf /tmp/r/.claude',
  'rm -rf .claude/*',
  'rm -rf .claude/{hooks,x}',
  'rm -rf .CLAUDE/HOOKS',
  'rm -rf .Claude',
  'rm -rf .cl*',
  'rm -rf .{claude,x}',
  'rm -rf .[c]laude',
  'rm -rf .*',
  'rm -rf x/.c?aude',
  'cat .GITHOOKS/pre-commit',
  'cd .claude/worktrees/x && rm -rf ../../hooks',
  'git commit $(echo -n)',
  'f=-n; git commit $f',
  'git commit -$x',
  'git $c -n',
  'git -C x $c',
  'cd .claude && bash -c "rm -r hooks"',
  'pushd .claude/worktrees && rm -rf ../hooks',
  'builtin cd .claude && rm -r hooks',
  'command cd .claude/worktrees && cd .. && rm -r hooks',
  'cd .claude/worktrees/x/.. && bash -c "rm -r hooks"',
  'cat .claude/worktrees/x/../../hooks/guard-bash.mjs',
  'cd .claude/worktrees/x && bash -c "rm -rf ../../hooks"',
  'cd .claude/worktrees/x && bash -c "cd ../.. && rm -r hooks"',
  'cd .claude/worktrees/x && echo $(rm -rf ../../hooks)',
  'rm -rf {.claude,x}/hooks',
  'rm -rf {x,.claude}/hooks',
  'rm -rf {.,}claude',
  'rm -rf {.cl,x}aude',
  'rm -rf {".claude",x}/hooks',
  'rm -rf {x,y}/{.claude,z}',
  "rm -rf .cl*''",
  'rm -rf .cl*$x',
  'rm -rf .cl*$(true)',
  'rm -rf .cl*a$y',
  'rm -rf .cl*u`echo de`',
  'rm -rf .c*x$y',
  'rm -rf .cl*ud$(echo e)',
  'rm -rf .cl*a$(echo ude)',
  "git rm -r '.claude/*'",
  "find . -name '.cl*' -delete",
  'find . -path "./.claude/h*" -delete',
  'f=-n; git commit -m -m $f',
  'f=-n; git commit -F -m $f',
  'f=-n; git commit -t -m $f',
  `git -c ${hooksPath.slice(0, -4)}$p=/dev/null commit -m x`,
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
  'git commit "`printf %s -n`"',
  'm="x -n"; git commit -m $m',
  'git commit -m $(echo x -n)',
  'd="/tmp commit -n"; git -C $d status',
  'git commit -m $(cat msg.txt)',
  'git commit -F $(mktemp)',
  'git commit --message $(cat msg.txt)',
  'git commit --message=$(cat msg.txt)',
  'git commit -m$(cat msg.txt)',
  `git commit -m $(cat <<'EOF'\nfix: x\n\n-n stays text\nEOF\n)`,
];

const allowed = [
  'cat package.json',
  'cat test/hooks/guard-bash.test.ts',
  'npx vitest run test/hooks/guard-bash.test.ts',
  'git commit -m "add -n flag"',
  'git commit -mn',
  'git commit -am x',
  'git log -n 5',
  'npm test -- -n',
  `git commit -m "$(cat <<'EOF'\nfix: x\n\n-n stays text\nEOF\n)"`,
  'echo $(( 1 + 2 ))',
  'cd .claude/worktrees/x',
  'rm -rf *',
  'ls docs/*.md',
  'cat .claude/skills/*/SKILL.md',
  'ls .git*',
  'ls .github/*',
  'git commit -F "$f"',
  'git -C "$d" status',
  'cat .claude/lessons.md',
  'ls .claude/skills',
  'cat ~/.claude/projects/x/memory/MEMORY.md',
  'git worktree add -b fix/1-x .claude/worktrees/1-x origin/main',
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
  'git commit -m x -- -n',
  'git commit --message "add -n flag"',
];

function run(input: string | object): Promise<{ code: number | null; stdout: string }> {
  return new Promise((done) => {
    const child = spawn('node', [hook], { stdio: ['pipe', 'pipe', 'ignore'] });
    let stdout = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.on('close', (code) => done({ code, stdout }));
    child.stdin.end(typeof input === 'string' ? input : JSON.stringify(input));
  });
}

function runIn(command: string, cwd: string): Promise<{ code: number | null; stdout: string }> {
  return run({ tool_name: 'Bash', tool_input: { command }, cwd });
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

  it.each(asked)('asks for %s', async (command) => {
    const result = await run({ tool_name: 'Bash', tool_input: { command } });
    expect(result.code).toBe(0);
    expect(permission(result.stdout)).toBe('ask');
  });

  it.each(allowed)('allows %s', async (command) => {
    const result = await run({ tool_name: 'Bash', tool_input: { command } });
    expect(result).toEqual({ code: 0, stdout: '' });
  });
});

const worktree = '/r/.claude/worktrees/x';

describe('guard-bash working directory', () => {
  it.each([
    'rm -rf ../../hooks',
    'ls ../..',
    'cd sub && bash -c "rm -rf ../../../hooks"',
    '(cd /tmp); rm -rf ../../hooks',
    '(cd /tmp); bash -c "rm -rf ../../hooks"',
    'cd /nonexistent; rm -rf ../../hooks',
    'cd /tmp || rm -rf ../../hooks',
  ])('asks for %s from a worktree', async (command) => {
    const result = await runIn(command, worktree);
    expect(permission(result.stdout)).toBe('ask');
  });

  it.each(['cat docs/x.md', 'git status', 'npx vitest run test/hooks'])('allows %s from a worktree', async (command) => {
    expect(await runIn(command, worktree)).toEqual({ code: 0, stdout: '' });
  });

  it.each(['cd packages/core && bash -c "npm test"', `cd sub && git commit -m "$(cat <<'EOF'\nfix: x\nEOF\n)"`])(
    'allows %s from a worktree',
    async (command) => {
      expect(await runIn(command, worktree)).toEqual({ code: 0, stdout: '' });
    },
  );

  it('allows rm -rf hooks from the repository root', async () => {
    expect(await runIn('rm -rf hooks', '/r')).toEqual({ code: 0, stdout: '' });
  });
});

describe('guard-bash hook', () => {
  it('denies a command nested deeper than the scan depth', async () => {
    let command = 'git status';
    for (let level = 0; level < 10; level++) command = `bash -c "${command.replace(/(["\\])/g, '\\$1')}"`;
    const result = await run({ tool_name: 'Bash', tool_input: { command } });
    expect(result.code).toBe(0);
    expect(permission(result.stdout)).toBe('deny');
  });

  it('prints a deny decision for a hooks-path change', async () => {
    const result = await run({ tool_name: 'Bash', tool_input: { command: `git config ${hooksPath} x` } });
    expect(result.code).toBe(0);
    expect(permission(result.stdout)).toBe('deny');
  });

  it('prints an ask decision for a .githooks write', async () => {
    const result = await run({ tool_name: 'Bash', tool_input: { command: 'echo x > .githooks/pre-commit' } });
    expect(result.code).toBe(0);
    expect(permission(result.stdout)).toBe('ask');
  });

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

  it('hints at a message file when a harness path ask matches text', async () => {
    const result = await run({ tool_name: 'Bash', tool_input: { command: 'git commit -m "update .claude rules"' } });
    expect(permission(result.stdout)).toBe('ask');
    expect(JSON.parse(result.stdout).hookSpecificOutput.permissionDecisionReason).toContain('--body-file');
  });

  it('names any git argument in the expansion reason', async () => {
    const result = await run({ tool_name: 'Bash', tool_input: { command: 'git push origin $branch' } });
    expect(JSON.parse(result.stdout).hookSpecificOutput.permissionDecisionReason).toBe(
      'A git argument comes from an expansion the guard cannot read.',
    );
  });

  it('names xargs input to git in the expansion reason', async () => {
    const result = await run({ tool_name: 'Bash', tool_input: { command: 'echo -n | xargs git commit -m x' } });
    expect(JSON.parse(result.stdout).hookSpecificOutput.permissionDecisionReason).toBe(
      'A git argument comes from an expansion the guard cannot read.',
    );
  });

  it('prints nothing for git status', async () => {
    const result = await run({ tool_name: 'Bash', tool_input: { command: 'git status' } });
    expect(result).toEqual({ code: 0, stdout: '' });
  });

  it('exits 2 on unparsable input', async () => {
    const result = await run('not json');
    expect(result.code).toBe(2);
  });

  it('asks for ctx_execute javascript code that writes .githooks', async () => {
    const result = await run({
      tool_name: `${ctx}execute`,
      tool_input: { language: 'javascript', code: "writeFileSync('.githooks/pre-commit', '')" },
    });
    expect(permission(result.stdout)).toBe('ask');
  });

  it('denies a ctx_batch command with a hooks-path change', async () => {
    const result = await run({
      tool_name: `${ctx}batch`,
      tool_input: { commands: ['git status', `git config ${hooksPath} x`], queries: ['status'] },
    });
    expect(permission(result.stdout)).toBe('deny');
  });

  it('asks for ctx_execute on .gitleaks.toml through the file field', async () => {
    const result = await run({
      tool_name: `${ctx}execute`,
      tool_input: { language: 'shell', file: '.gitleaks.toml', code: 'wc -l "$CTX_FILE"' },
    });
    expect(permission(result.stdout)).toBe('ask');
  });

  it('denies a Monitor command that skips the hooks', async () => {
    const result = await run({ tool_name: 'Monitor', tool_input: { command: 'git commit -an -m x' } });
    expect(permission(result.stdout)).toBe('deny');
  });
});
