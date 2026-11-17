import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

type Settings = {
  permissions: { allow: string[]; ask: string[]; deny: string[] };
  sandbox: {
    enabled: boolean;
    failIfUnavailable: boolean;
    enableWeakerNetworkIsolation: boolean;
    filesystem: { denyWrite: string[] };
    network: { allowedDomains: string[] };
  };
  enabledPlugins: Record<string, boolean>;
  hooks: { PreToolUse: { matcher: string; hooks: { type: string; command: string }[] }[] };
};

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const settings = JSON.parse(readFileSync(join(root, '.claude/settings.json'), 'utf8')) as Settings;

const guardEntries = (config: Settings) =>
  config.hooks.PreToolUse.filter((entry) => entry.hooks.some((hook) => hook.command.includes('.claude/hooks/guard-bash.mjs')));

const guardMatchers = (config: Settings): RegExp[] => guardEntries(config).map((entry) => new RegExp(`^(?:${entry.matcher})$`));

const shellTools = ['Bash', 'Monitor'];

const hooksPath = ['core', 'hooksPath'].join('.');

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const bashPattern = (pattern: string): RegExp => {
  const prefix = pattern.endsWith(' *') ? pattern.slice(0, -2) : undefined;
  if (prefix !== undefined && !prefix.includes('*')) return new RegExp(`^${literal(prefix)}(?: [\\s\\S]*)?$`);
  return new RegExp(`^${pattern.split('*').map(literal).join('[\\s\\S]*')}$`);
};

const pathToken = (part: string) => {
  if (part === '**/') return '(?:.*/)?';
  if (part === '/**') return '/.+';
  if (part === '*') return '[^/]*';
  return literal(part);
};

const pathPattern = (pattern: string): RegExp => {
  if (!pattern.startsWith('/')) throw new Error(`unanchored path rule: ${pattern}`);
  return new RegExp(
    `^${pattern
      .slice(1)
      .split(/(\*\*\/|\/\*\*$|\*)/)
      .map(pathToken)
      .join('')}$`,
  );
};

const parseRule = (rule: string) => {
  const parsed = /^(Bash|Edit|Read)\((.+)\)$/.exec(rule);
  if (!parsed?.[1] || !parsed[2]) throw new Error(`unknown rule: ${rule}`);
  return { tool: parsed[1], pattern: parsed[2] };
};

const ruleMatcher = (rule: string): RegExp => {
  const { tool, pattern } = parseRule(rule);
  return tool === 'Bash' ? bashPattern(pattern) : pathPattern(pattern);
};

const anchoredMatch = (rule: string, anchor: string, file: string) => {
  const anchoredPath = relative(anchor, file);
  return !anchoredPath.startsWith('../') && ruleMatcher(rule).test(anchoredPath);
};

const mainCheckout = '/repo';
const worktree = '/repo/.claude/worktrees/x';
const otherWorktree = '/repo/.claude/worktrees/y';

const sandboxBypassRule = 'Bash(dangerouslyDisableSandbox:true)';

const guarded = [...settings.permissions.ask, ...settings.permissions.deny].filter((rule) => rule !== sandboxBypassRule);
const bashRules = guarded.filter((rule) => rule.startsWith('Bash('));
const pathRules = guarded.filter((rule) => !rule.startsWith('Bash('));

const table: Record<string, { match: [string, ...string[]]; miss: string[] }> = {
  'Bash(git clean *)': { match: ['git clean', 'git clean -n'], miss: ['git cleanup', 'git status'] },
  'Bash(git reset --hard*)': { match: ['git reset --hard', 'git reset --hard HEAD~1'], miss: ['git reset --soft HEAD~1'] },
  'Bash(gh pr merge *)': { match: ['gh pr merge', 'gh pr merge 5 --squash'], miss: ['gh pr view 5'] },
  'Bash(gh issue delete *)': { match: ['gh issue delete 5'], miss: ['gh issue view 5'] },
  'Bash(gh release delete *)': { match: ['gh release delete v1'], miss: ['gh release list'] },
  'Bash(gh api *-X*)': { match: ['gh api -X DELETE repos/o/r', 'gh api repos/o/r -X PATCH'], miss: ['gh api repos/o/r/pulls'] },
  'Bash(gh api *--method*)': { match: ['gh api --method PUT repos/o/r/topics'], miss: ['gh api repos/o/r/pulls'] },
  'Bash(gh api *-f*)': {
    match: ['gh api repos/o/r/issues -f title=x', 'gh api repos/o/r/issues --field title=x', 'gh api graphql --raw-field query=x'],
    miss: ['gh api repos/o/r/pulls'],
  },
  'Bash(gh api *-F*)': { match: ['gh api repos/o/r/issues -F body=@x.md'], miss: ['gh api repos/o/r/pulls'] },
  'Bash(gh api *--input*)': { match: ['gh api repos/o/r/rulesets --input r.json'], miss: ['gh api repos/o/r/pulls'] },
  'Bash(firebase deploy *)': { match: ['firebase deploy', 'firebase deploy --only hosting'], miss: ['firebase emulators:start'] },
  'Bash(firebase functions:secrets:set *)': {
    match: ['firebase functions:secrets:set API_KEY'],
    miss: ['firebase functions:secrets:get API_KEY'],
  },
  'Bash(firebase firestore:delete *)': { match: ['firebase firestore:delete users --recursive'], miss: ['firebase firestore:indexes'] },
  'Bash(gcloud * delete *)': { match: ['gcloud storage buckets delete gs://b'], miss: ['gcloud storage buckets list'] },
  'Bash(gcloud * add-iam-policy-binding *)': {
    match: ['gcloud projects add-iam-policy-binding p --member=user:a --role=r'],
    miss: ['gcloud projects get-iam-policy p'],
  },
  'Bash(gcloud iam service-accounts keys create *)': {
    match: ['gcloud iam service-accounts keys create k.json --iam-account=a'],
    miss: ['gcloud iam service-accounts keys list --iam-account=a'],
  },
  'Bash(gcloud billing budgets update *)': {
    match: ['gcloud billing budgets update b --budget-amount=10'],
    miss: ['gcloud billing budgets list'],
  },
  'Edit(/**/.githooks/**)': {
    match: ['.githooks/pre-push', '.claude/worktrees/x/.githooks/pre-commit'],
    miss: ['githooks/pre-push', 'docs/githooks.md'],
  },
  'Edit(/**/.gitleaks.toml)': { match: ['.gitleaks.toml', 'a/b/.gitleaks.toml'], miss: ['.gitleaks.toml.bak', '.gitleaksignore'] },
  'Edit(/**/.git/**)': { match: ['.git/config', '.git/hooks/pre-commit', 'sub/.git/HEAD'], miss: ['.github/workflows/ci.yml', '.gitignore'] },
  'Bash(git *push*--force*)': {
    match: ['git push --force origin x', 'git push --force-with-lease origin x'],
    miss: ['git push origin x'],
  },
  'Bash(git *push* -f*)': { match: ['git push -f origin x'], miss: ['git push -u origin fix/56-main-x'] },
  'Bash(git *push* +*)': { match: ['git push origin +main', 'git push origin +HEAD:x'], miss: ['git push origin x'] },
  'Bash(git *push* main)': {
    match: ['git push origin main', 'git -C /tmp/r push origin main'],
    miss: ['git push origin maintenance', 'git push origin main --tags'],
  },
  'Bash(git *push* main *)': {
    match: ['git push origin main --tags'],
    miss: ['git push origin main', 'git push origin maintenance --tags'],
  },
  'Bash(git *push*:main)': { match: ['git push origin HEAD:main'], miss: ['git push origin HEAD:mainline'] },
  'Bash(git *push*:main *)': { match: ['git push origin HEAD:main --tags'], miss: ['git push origin HEAD:main'] },
  'Bash(git *push*/main)': { match: ['git push origin refs/heads/main'], miss: ['git push -u origin fix/56-main-x'] },
  'Bash(git *push*/main *)': { match: ['git push origin refs/heads/main --tags'], miss: ['git push origin refs/heads/main-x'] },
  'Bash(git *push* --e*)': {
    match: ["git push --ex='touch m' /tmp/r HEAD:x", 'git push --e=x . HEAD:x'],
    miss: ['git push -u origin fix/56-x'],
  },
  'Bash(git *push*--al*)': {
    match: ['git push --al origin', 'git push --all origin', 'git push origin --all'],
    miss: ['git push -u origin fix/56-x'],
  },
  'Bash(git *push*--br*)': { match: ['git push --branches origin'], miss: ['git push -u origin fix/56-x'] },
  'Bash(git *push*--mi*)': { match: ['git push --mi origin', 'git push --mirror origin'], miss: ['git push -u origin fix/56-x'] },
  'Bash(* --upl*)': { match: ["git fetch --upload-pack='touch m' /tmp/r"], miss: ['git push -u origin fix/56-x'] },
  'Bash(* --rece*)': { match: ["git push --receive-pack='touch m' /tmp/r HEAD:x"], miss: ['git push -u origin fix/56-x'] },
  'Bash(* --exe*)': { match: ["git rebase --exec 'touch m' HEAD~2"], miss: ['git push -u origin fix/56-x'] },
  'Bash(git -c *)': {
    match: ["git -c core.sshCommand='touch m' fetch ssh://h/r"],
    miss: ['git config --list', 'git commit -m x'],
  },
  'Bash(git * -c *)': {
    match: ["git -C /tmp/r -c core.sshCommand='touch m' fetch ssh://h/r"],
    miss: ['git -C /tmp/r fetch origin'],
  },
  'Bash(git *--config-env*)': {
    match: ['git --config-env=core.sshCommand=V fetch ssh://h/r'],
    miss: ['git config --list'],
  },
  'Bash(git *clean -*x*)': { match: ['git clean -fdx', 'git clean -f -x'], miss: ['git clean -fd'] },
  'Bash(git *clean -*X*)': { match: ['git clean -fX'], miss: ['git clean -fd'] },
  'Bash(gh *repo delete*)': { match: ['gh repo delete o/r --yes'], miss: ['gh repo view o/r'] },
  'Bash(gh *repo edit*--visibility*)': {
    match: ['gh repo edit o/r --visibility public'],
    miss: ['gh repo edit o/r --description x'],
  },
  'Bash(rm private*)': { match: ['rm private/x', 'rm private'], miss: ['rm -rf /private/tmp/x'] },
  'Bash(rm * private*)': { match: ['rm -rf private', 'rm -f a private/x'], miss: ['rm -rf /private/tmp/x'] },
  'Bash(rm *./private*)': { match: ['rm ./private/x', 'rm -rf ../../private'], miss: ['rm -rf /private/tmp/x'] },
  'Bash(rm *repentitor/private*)': { match: ['rm -rf /home/u/repentitor/private/x'], miss: ['rm -rf /private/tmp/x'] },
  'Bash(rm *private)': { match: ['rm ../../private', 'rm -rf private'], miss: ['rm -rf /private/tmp/x'] },
  "Bash(rm *'private*)": { match: ["rm -rf 'private/x'"], miss: ["rm -rf '/private/tmp/x'"] },
  'Bash(rm *"private*)': { match: ['rm -rf "private"'], miss: ['rm -rf "/private/tmp/x"'] },
  'Edit(/.claude/settings.json)': {
    match: ['.claude/settings.json'],
    miss: ['.claude/worktrees/x/.claude/settings.json', '.claude/settings.local.json'],
  },
  'Edit(/.claude/settings.local.json)': {
    match: ['.claude/settings.local.json'],
    miss: ['.claude/worktrees/x/.claude/settings.local.json'],
  },
  'Edit(/.claude/hooks/**)': {
    match: ['.claude/hooks/guard-bash.mjs', '.claude/hooks/lib/a.mjs'],
    miss: ['.claude/worktrees/x/.claude/hooks/a.mjs', 'test/hooks/guard-bash.test.ts'],
  },
  'Edit(/.claude/marketplace/**)': {
    match: ['.claude/marketplace/plugins/a/plugin.json'],
    miss: ['.claude/worktrees/x/.claude/marketplace/a.json'],
  },
  'Edit(/**/.gitleaksignore)': { match: ['.gitleaksignore', 'a/.gitleaksignore'], miss: ['.gitleaks.toml'] },
  'Read(/.env*)': { match: ['.env', '.env.local'], miss: ['app/.env', 'env.ts'] },
  'Read(/**/.env*)': { match: ['.env', 'functions/.env.production'], miss: ['src/dotenv.ts', 'docs/env.md'] },
};

const unguardedCommands = [
  `git config --get ${hooksPath}`,
  'git push -u origin fix/56-main-x',
  'git push origin maintenance',
  'rm -rf /private/tmp/x',
  'gh api repos/o/r/pulls',
  'cat .claude/settings.json',
];

const unguardedMainCheckoutPaths = ['.claude/worktrees/x/.claude/settings.json', '.claude/worktrees/x/.claude/hooks/a.mjs'];

const harnessRules = [
  'Edit(/.claude/settings.json)',
  'Edit(/.claude/settings.local.json)',
  'Edit(/.claude/hooks/**)',
  'Edit(/.claude/marketplace/**)',
];

it('every Edit path rule is root-anchored or matches at any depth', () => {
  const editRules = guarded.filter((rule) => rule.startsWith('Edit('));
  expect(editRules.length).toBeGreaterThan(0);
  expect(editRules.filter((rule) => !rule.startsWith('Edit(/.claude/') && !rule.startsWith('Edit(/**/'))).toEqual([]);
});

it('has a table row for every ask and deny rule and no row without a rule', () => {
  expect(Object.keys(table).sort()).toEqual([...guarded].sort());
});

describe.each(Object.entries(table))('%s', (rule, { match, miss }) => {
  const matcher = ruleMatcher(rule);

  it.each(match)('matches %s', (input) => {
    expect(matcher.test(input)).toBe(true);
  });

  it.each(miss)('does not match %s', (input) => {
    expect(matcher.test(input)).toBe(false);
  });
});

describe.each(Object.entries(table).filter(([rule]) => !rule.startsWith('Bash(')))('%s across anchors', (rule, { match }) => {
  const sample = match[0];

  it('with the worktree as anchor, matches the worktree copy and not the main or other worktree copy', () => {
    expect(anchoredMatch(rule, worktree, join(worktree, sample))).toBe(true);
    expect(anchoredMatch(rule, worktree, join(mainCheckout, sample))).toBe(false);
    expect(anchoredMatch(rule, worktree, join(otherWorktree, sample))).toBe(false);
  });

  it('with the main checkout as anchor, matches the worktree copy only for a rule at any depth', () => {
    expect(anchoredMatch(rule, mainCheckout, join(worktree, sample))).toBe(parseRule(rule).pattern.startsWith('/**/'));
  });
});

it('asks before a harness edit', () => {
  expect(harnessRules.filter((rule) => !settings.permissions.ask.includes(rule))).toEqual([]);
});

it('asks before a command runs outside the sandbox', () => {
  expect(settings.permissions.ask).toContain(sandboxBypassRule);
});

it('enables the sandbox and fails when it is unavailable', () => {
  expect(settings.sandbox.enabled).toBe(true);
  expect(settings.sandbox.failIfUnavailable).toBe(true);
});

it('lets gh verify TLS inside the sandbox', () => {
  expect(settings.sandbox.enableWeakerNetworkIsolation).toBe(true);
});

it('denies sandbox writes to the git hooks, the gitleaks files and the marketplace', () => {
  expect(settings.sandbox.filesystem.denyWrite).toEqual(
    expect.arrayContaining(['.githooks', '.gitleaks.toml', '.gitleaksignore', '.claude/marketplace']),
  );
});

it('allows network access only to GitHub and the npm registry', () => {
  expect(settings.sandbox.network.allowedDomains).toEqual(['github.com', 'api.github.com', 'registry.npmjs.org']);
});

it.each(unguardedCommands)('no ask or deny rule matches the command %s', (command) => {
  expect(bashRules.filter((rule) => ruleMatcher(rule).test(command))).toEqual([]);
});

it.each(['git config core.sshCommand x push', 'git config core.sshCommand x push origin'])('no allow rule matches the command %s', (command) => {
  const allowRules = settings.permissions.allow.filter((rule) => rule.startsWith('Bash('));
  expect(allowRules.filter((rule) => ruleMatcher(rule).test(command))).toEqual([]);
});

it.each(unguardedMainCheckoutPaths)('with the main checkout as anchor, no ask or deny rule matches the path %s', (path) => {
  expect(pathRules.filter((rule) => anchoredMatch(rule, mainCheckout, join(mainCheckout, path)))).toEqual([]);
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

it('disables context-mode, whose shell tools the guard does not cover', () => {
  expect(settings.enabledPlugins['context-mode@context-mode']).toBe(false);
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
