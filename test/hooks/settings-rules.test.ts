import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

type Settings = {
  permissions: { ask: string[]; deny: string[] };
  hooks: { PreToolUse: { matcher: string; hooks: { type: string; command: string }[] }[] };
};

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const settings = JSON.parse(readFileSync(join(root, '.claude/settings.json'), 'utf8')) as Settings;

const guardEntries = (config: Settings) =>
  config.hooks.PreToolUse.filter((entry) => entry.hooks.some((hook) => hook.command.includes('.claude/hooks/guard-bash.mjs')));

const guardMatchers = (config: Settings): RegExp[] => guardEntries(config).map((entry) => new RegExp(`^(?:${entry.matcher})$`));

const ctx = 'mcp__plugin_context-mode_context-mode__ctx_';
const shellTools = ['Bash', 'Monitor', `${ctx}execute`, `${ctx}execute_file`, `${ctx}batch_execute`, `${ctx}batch`];

it('every Edit path rule matches at any depth', () => {
  const editRules = [...settings.permissions.ask, ...settings.permissions.deny].filter((rule) => rule.startsWith('Edit('));
  expect(editRules.length).toBeGreaterThan(0);
  expect(editRules.filter((rule) => !rule.startsWith('Edit(/**/'))).toEqual([]);
});

it('runs the guard on every shell tool', () => {
  const matchers = guardMatchers(settings);
  expect(matchers.length).toBeGreaterThan(0);
  for (const tool of shellTools) {
    expect(
      matchers.some((matcher) => matcher.test(tool)),
      tool,
    ).toBe(true);
  }
});

it('misses a shell tool when the matcher has a typo', () => {
  const typo: Settings = structuredClone(settings);
  for (const entry of guardEntries(typo)) entry.matcher = 'Bsh|Monitor';
  expect(guardMatchers(typo).some((matcher) => matcher.test('Bash'))).toBe(false);
});

it('runs the settings command of the guard', () => {
  const command = guardEntries(settings)[0]?.hooks.find((hook) => hook.command.includes('.claude/hooks/guard-bash.mjs'))?.command;
  expect(command).toBeDefined();
  const result = spawnSync('sh', ['-c', command as string], {
    input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git commit -an -m x' } }),
    env: { ...process.env, CLAUDE_PROJECT_DIR: root },
    encoding: 'utf8',
  });
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout).hookSpecificOutput.permissionDecision).toBe('deny');
});

it('leaves git commit -n to the guard', () => {
  expect(settings.permissions.deny.filter((rule) => rule.includes('commit'))).toEqual([]);
});
