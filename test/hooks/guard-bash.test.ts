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
  `git config ${hooksPath} x`,
  `git config set ${hooksPath} x`,
  `git config --unset ${hooksPath}`,
  `git config --add ${hooksPath} x`,
  `git -c ${hooksPath}=x config --get ${hooksPath}`,
  `GIT_CONFIG_PARAMETERS="'${hooksPath}=x'" git commit -m x`,
  `git --config-env ${hooksPath}=V status`,
  `gh pr create --body "set ${hooksPath}"`,
  `git config ${hooksPath} get`,
  `git config ${hooksPath} rg`,
  `git config ${hooksPath} '>x'`,
  `git config ${hooksPath} --get`,
  `git config ${hooksPath} -`,
  `git config ${hooksPath} -- -x`,
  `git config -- ${hooksPath} x`,
  `git config --unset-al ${hooksPath}`,
  `git config --file .git/config ${hooksPath} x`,
  `grep -rn ${hooksPath} . > out.txt`,
  `grep -rn ${hooksPath} f>out.txt`,
  `rg ${hooksPath} 2>&1 >>out.txt`,
  `grep "$(git\${IFS}config\${IFS}${hooksPath}\${IFS}/tmp/h)" f`,
  `grep "\`git\${IFS}config\${IFS}${hooksPath}\${IFS}/tmp/h\`" f`,
  'git config --remove-section core',
  'git config --rename-section core x',
  'git config remove-section core',
  'git config rename-section CORE x',
  'git config --remove-sec Core',
  'git -C /tmp/r config --file .git/config --rename-sec core x',
  'git push -uf origin x',
  'git push -fu origin x',
  'git -C /tmp/r push -vf origin x',
];

const allowed = [
  `git config --get ${hooksPath}`,
  `git config ${hooksPath}`,
  `git config get ${hooksPath}`,
  `git config --global --get ${hooksPath}`,
  `git config --file .git/config ${hooksPath}`,
  `grep -rni ${hooksPath} .git/config`,
  `git grep ${hooksPath}`,
  `bash -c "git config --get ${hooksPath}"`,
  `git config --get ${hooksPath} 2>/dev/null`,
  `grep -c ${hooksPath} .git/config > /dev/null 2>&1`,
  `git config -l | grep -i ${hooksPath}`,
  'git push origin $branch',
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
];

const allowedForImplementer = [
  'git status',
  'git diff',
  'git log --grep=commit',
  'git log --grep commit',
  'git merge-base main HEAD',
  'git show HEAD:commit',
  "grep -rn 'git commit' docs",
  'npm test',
];

const allowedForOthers = ['git commit -m x', 'git push', 'git rebase main'];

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

function permission(stdout: string): string {
  return JSON.parse(stdout).hookSpecificOutput.permissionDecision;
}

describe('guard-bash decisions', () => {
  it.each(denied)('denies %s', async (command) => {
    const result = await run({ tool_name: 'Bash', tool_input: { command } });
    expect(result.code).toBe(0);
    expect(permission(result.stdout)).toBe('deny');
  });

  it.each(allowed)('allows %s', async (command) => {
    const result = await run({ tool_name: 'Bash', tool_input: { command } });
    expect(result).toEqual({ code: 0, stdout: '' });
  });

  it.each([...denied, ...allowed])('never asks for %s', async (command) => {
    const { stdout } = await run({ tool_name: 'Bash', tool_input: { command } });
    expect(stdout === '' ? null : permission(stdout)).not.toBe('ask');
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

  it('hints at a message file when a hooks-path deny matches text', async () => {
    const result = await run({ tool_name: 'Bash', tool_input: { command: `gh pr create --body "set ${hooksPath}"` } });
    expect(permission(result.stdout)).toBe('deny');
    expect(JSON.parse(result.stdout).hookSpecificOutput.permissionDecisionReason).toContain('--body-file');
  });

  it('prints nothing for git status', async () => {
    const result = await run({ tool_name: 'Bash', tool_input: { command: 'git status' } });
    expect(result).toEqual({ code: 0, stdout: '' });
  });

  it('exits 2 on unparsable input', async () => {
    const result = await run('not json');
    expect(result.code).toBe(2);
  });

  it('allows ctx_execute javascript code that writes .githooks', async () => {
    const result = await run({
      tool_name: `${ctx}execute`,
      tool_input: { language: 'javascript', code: "writeFileSync('.githooks/pre-commit', '')" },
    });
    expect(result).toEqual({ code: 0, stdout: '' });
  });

  it('denies ctx_execute javascript code that sets the hooks path', async () => {
    const result = await run({
      tool_name: `${ctx}execute`,
      tool_input: { language: 'javascript', code: `execSync('git config ${hooksPath} x')` },
    });
    expect(permission(result.stdout)).toBe('deny');
  });

  it('denies a ctx_batch command with a hooks-path change', async () => {
    const result = await run({
      tool_name: `${ctx}batch`,
      tool_input: { commands: ['git status', `git config ${hooksPath} x`], queries: ['status'] },
    });
    expect(permission(result.stdout)).toBe('deny');
  });

  it('allows ctx_execute on .gitleaks.toml through the file field', async () => {
    const result = await run({
      tool_name: `${ctx}execute`,
      tool_input: { language: 'shell', file: '.gitleaks.toml', code: 'wc -l "$CTX_FILE"' },
    });
    expect(result).toEqual({ code: 0, stdout: '' });
  });

  it('denies a Monitor command that skips the hooks', async () => {
    const result = await run({ tool_name: 'Monitor', tool_input: { command: 'git commit -an -m x' } });
    expect(permission(result.stdout)).toBe('deny');
  });
});
