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
];

const asked = ['echo x > .githooks/pre-commit', "sed -i '' s/a/b/ .gitleaks.toml", 'cat .githooks/pre-commit'];

const allowed = [
  'git commit -m "add -n flag"',
  'git commit -mn',
  'git commit -am x',
  'git log -n 5',
  'npm test -- -n',
  `git commit -m "$(cat <<'EOF'\nfix: x\n\n-n stays text\nEOF\n)"`,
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

describe('guard-bash hook', () => {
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

  it('denies a ctx_batch_execute command with a hooks-path change', async () => {
    const result = await run({
      tool_name: `${ctx}batch_execute`,
      tool_input: {
        commands: [
          { label: 'a', command: 'git status' },
          { label: 'b', command: `git config ${hooksPath} x` },
        ],
      },
    });
    expect(permission(result.stdout)).toBe('deny');
  });

  it('asks for ctx_execute_file on .gitleaks.toml', async () => {
    const result = await run({
      tool_name: `${ctx}execute_file`,
      tool_input: { path: '.gitleaks.toml', code: 'print(1)' },
    });
    expect(permission(result.stdout)).toBe('ask');
  });
});
