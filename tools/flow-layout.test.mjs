import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { collaboratorRoles } from './flow/adapters/github.mjs';
import { COMMANDS, GLOBAL_FLAGS, TICK_WORDS } from './flow/commands.mjs';
import { loadLayers, projectStrings } from './flow/config.mjs';
import { MANAGERS } from './flow/init.mjs';
import { UPKEEP_PREFIX } from './flow/upkeep.mjs';

/** @typedef {{ path: string, text: string }} SourceFile */

/**
 * @param {string[]} strings
 * @returns {string[]}
 */
function scannedStrings(strings) {
  const exempt = [...MANAGERS.flatMap(({ lockfile, install }) => [lockfile, install]), ...COMMANDS.map(({ command }) => command), ...TICK_WORDS];
  return strings.filter((value) => !exempt.includes(value));
}

/**
 * @param {SourceFile[]} files
 * @param {string[]} strings
 * @param {string} packageName
 * @returns {string[]}
 */
function constantFindings(files, strings, packageName) {
  const name = packageName.toLowerCase();
  return files
    .filter(({ path }) => path.startsWith('tools/flow/') || path.startsWith('.claude/skills/flow/'))
    .flatMap(({ path, text }) => {
      const literalText = text.replaceAll("status === 'waiting'", '').replaceAll("status: 'waiting'", '');
      const found = strings
        .filter((value) => {
          const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          if (value.startsWith('/')) return new RegExp(`(?<![./\\w-])${escaped}`).test(text);
          return /[ /.-]/.test(value)
            ? new RegExp(`${escaped}(?!\\w)`).test(text)
            : [`'${value}'`, `"${value}"`, `\`${value}\``].some((literal) => literalText.includes(literal));
        })
        .map((value) => `${path}: project value ${value}`);
      if (text.includes('tools/')) found.push(`${path}: tools path`);
      if (text.toLowerCase().includes(name)) found.push(`${path}: package name`);
      if (!path.endsWith('.test.mjs') && /#\d+/.test(text)) found.push(`${path}: issue number`);
      return found;
    });
}

/**
 * @param {SourceFile[]} files
 * @returns {string[]}
 */
function hookFindings(files) {
  return files
    .filter(({ path }) => /^\.claude\/(hooks|skills\/flow)\/.*\.(mjs|js|cjs|ts|sh)$/.test(path))
    .flatMap(({ path, text }) =>
      text
        .split('\n')
        .filter((line) => line.includes('tools/'))
        .map((line) => `${path}: ${line.trim()}`),
    );
}

/**
 * @param {unknown} json
 * @returns {string[]}
 */
function hookCommandFindings(json) {
  if (Array.isArray(json)) return json.flatMap(hookCommandFindings);
  if (typeof json !== 'object' || json === null) return [];
  return Object.entries(json).flatMap(([key, value]) =>
    key === 'command' && typeof value === 'string' ? (value.includes('tools/') ? [value] : []) : hookCommandFindings(value),
  );
}

const root = fileURLToPath(new URL('..', import.meta.url));
const strings = [
  'herdr.space',
  'parked',
  'question',
  'priority',
  'planning',
  'owner-steps',
  'Status',
  'In Progress',
  'origin/main',
  '([ node_modules/.package-lock.json -nt package-lock.json ] || npm ci) && if [ -f tools/worktree-ports.mjs ]; then node tools/worktree-ports.mjs setup; fi',
  'node tools/next-issues.mjs --first-label harness',
  '/close-stage',
  'npm run check && npm run test:emulator && VITE_EMULATORS=1 npm run build -w app',
  'npm ci',
  'npm run check',
  'package-lock.json',
  '.superpowers',
  'ask-owner',
  'commit-changes',
  'tools/flow',
  'deploy.yml',
  'harness',
  'sonnet',
];

/**
 * @param {string} path
 * @param {string} text
 * @returns {SourceFile[]}
 */
function one(path, text) {
  return [{ path, text }];
}

describe('constantFindings', () => {
  const find = (/** @type {string} */ path, /** @type {string} */ text) => constantFindings(one(path, text), strings, 'repentitor');

  it('flags a one-word project value written as a quoted literal', () => {
    expect(find('tools/flow/a.mjs', "const x = 'priority';")).toHaveLength(1);
    expect(find('tools/flow/a.mjs', 'const x = "priority";')).toHaveLength(1);
    expect(find('tools/flow/a.mjs', 'const x = `priority`;')).toHaveLength(1);
  });

  it('accepts the session status waiting in a comparison and in a fixture', () => {
    const waiting = (/** @type {string} */ path, /** @type {string} */ text) => constantFindings(one(path, text), ['waiting'], 'repentitor');
    expect(waiting('tools/flow/a.mjs', "return session.status === 'waiting';")).toEqual([]);
    expect(waiting('tools/flow/a.test.mjs', "const s = { pid: 1, status: 'waiting' };")).toEqual([]);
  });

  it('flags a bare parked literal', () => {
    expect(find('tools/flow/a.mjs', "const x = 'parked';")).toHaveLength(1);
  });

  it('flags a hyphenated project value anywhere', () => {
    expect(find('tools/flow/a.mjs', "const x = 'origin/main';")).toHaveLength(1);
  });

  it('flags a slash command value only when it starts a word', () => {
    const slash = (/** @type {string} */ text) =>
      constantFindings(one('tools/flow/a.mjs', text), ['/begin'], 'repentitor').filter((finding) => finding.includes('project value'));
    expect(slash("run '/begin 1'")).toHaveLength(1);
    expect(slash("import './begin.mjs';")).toEqual([]);
    expect(slash('tools/flow/begin.mjs')).toEqual([]);
  });

  it('flags a dotted project value only when no word character follows it', () => {
    expect(find('tools/flow/a.mjs', "const x = 'herdr.space';")).toHaveLength(1);
    expect(find('tools/flow/a.mjs', 'herdr.space')).toHaveLength(1);
    expect(find('tools/flow/a.mjs', "const key = 'herdr.spaceLabel';")).toEqual([]);
  });

  it('flags a project value with a space anywhere', () => {
    expect(find('tools/flow/a.mjs', 'already In Progress on board')).toHaveLength(1);
  });

  it('flags a tools path in a skill', () => {
    expect(find('.claude/skills/flow/a.md', 'node tools/x.mjs')).toHaveLength(1);
  });

  it('flags an issue number outside a test file', () => {
    expect(find('tools/flow/a.mjs', 'see #373')).toHaveLength(1);
  });

  it('flags the package name in any letter case in a test file', () => {
    expect(find('tools/flow/a.test.mjs', 'Repentitor')).toHaveLength(1);
  });

  it('accepts an issue number in a test file', () => {
    expect(find('tools/flow/a.test.mjs', 'prints #7')).toEqual([]);
  });

  it('accepts an unquoted one-word value', () => {
    expect(find('tools/flow/a.mjs', 'const waitingFor = waiting + 1;')).toEqual([]);
  });

  it('matches a one-word value by case', () => {
    expect(find('tools/flow/a.mjs', "const x = 'status';")).toEqual([]);
  });

  it('ignores a file outside both folders', () => {
    expect(find('tools/other.mjs', "'priority' tools/ #7 Repentitor")).toEqual([]);
  });

  it('does not scan a value that equals a CLI command or a tick line word and still scans parked', () => {
    expect(scannedStrings(['question', 'close-tab', 'parked'])).toEqual(['parked']);
  });

  it('accepts a package manager lockfile only when the managers table exempts it', () => {
    const file = one('tools/flow/a.mjs', "const lockfile = 'package-lock.json';");
    expect(constantFindings(file, scannedStrings(strings), 'repentitor')).toEqual([]);
    expect(constantFindings(file, strings, 'repentitor')).toEqual(['tools/flow/a.mjs: project value package-lock.json']);
  });
});

describe('hookFindings', () => {
  const find = (/** @type {string} */ text) => hookFindings(one('.claude/hooks/a.mjs', text));

  it('flags an import from tools', () => {
    expect(find("import { x } from '../../tools/flow/flow.mjs';")).toHaveLength(1);
  });

  it('flags a wrapped import from tools', () => {
    expect(find("import {\n  x,\n  y,\n} from '../../tools/flow/flow.mjs';")).toHaveLength(1);
  });

  it('flags a spawn with a tools path', () => {
    expect(find("execFileSync('node', ['tools/flow/flow.mjs']);")).toHaveLength(1);
  });

  it('accepts a line without a tools path', () => {
    expect(find("import { x } from './x.mjs';")).toEqual([]);
  });

  it('flags a wrapped spawn with a tools path', () => {
    expect(find("execFileSync(\n  'node',\n  ['tools/flow/flow.mjs'],\n)")).toHaveLength(1);
  });

  it('flags a shell hook that sources a tools script', () => {
    expect(hookFindings(one('.claude/hooks/a.sh', '. "$CLAUDE_PROJECT_DIR/tools/lib.sh"'))).toHaveLength(1);
  });

  it('flags a hook of the plugin folder', () => {
    expect(hookFindings(one('.claude/skills/flow/hooks/a.sh', 'node tools/a.mjs'))).toHaveLength(1);
  });

  it('ignores a file of another kind or folder', () => {
    expect(hookFindings(one('.claude/hooks/a.md', 'node tools/a.mjs'))).toEqual([]);
    expect(hookFindings(one('tools/a.mjs', "import 'tools/a.mjs'"))).toEqual([]);
  });
});

describe('hookCommandFindings', () => {
  it('flags a hook command that holds a tools path', () => {
    const json = { hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'node "$CLAUDE_PROJECT_DIR/tools/a.mjs"' }] }] } };
    expect(hookCommandFindings(json)).toHaveLength(1);
  });

  it('accepts a hook command without a tools path', () => {
    const json = { hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'node "$CLAUDE_PROJECT_DIR/.claude/hooks/a.mjs"' }] }] } };
    expect(hookCommandFindings(json)).toEqual([]);
  });

  it('ignores a tools path outside a command', () => {
    expect(hookCommandFindings({ permissions: { allow: ['Bash(node tools/a.mjs)'] } })).toEqual([]);
  });
});

describe('tracked files', () => {
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
    .split('\0')
    .filter((path) => path !== '' && existsSync(join(root, path)));
  /** @type {(prefixes: string[]) => SourceFile[]} */
  const read = (prefixes) =>
    tracked
      .filter((path) => prefixes.some((prefix) => path.startsWith(prefix)))
      .map((path) => ({ path, text: readFileSync(join(root, path), 'utf8') }));
  const config = loadLayers({ project: join(root, 'flow.config.json') });
  const packageName = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).name;

  it('holds the twenty-three project values of the repository config', () => {
    expect(projectStrings(config).sort()).toEqual([...strings].sort());
  });

  it('keeps project values out of both flow folders', () => {
    const files = read(['tools/flow/', '.claude/skills/flow/']);
    expect(files.map((file) => file.path)).toContain('tools/flow/flow.mjs');
    const handWritten = files.filter((file) => file.path !== 'tools/flow/config.schema.json');
    expect(constantFindings(handWritten, scannedStrings(projectStrings(config)), packageName)).toEqual([]);
  });

  it('keeps hooks from reaching into tools', () => {
    expect(hookFindings(read(['.claude/hooks/', '.claude/skills/flow/']))).toEqual([]);
  });

  it('keeps hook commands from holding a tools path', () => {
    const paths = ['.claude/settings.json', '.claude/skills/flow/hooks/hooks.json'];
    const files = read(paths).filter((file) => paths.includes(file.path));
    expect(files.map((file) => file.path)).toContain('.claude/settings.json');
    expect(files.map((file) => hookCommandFindings(JSON.parse(file.text)))).toEqual(files.map(() => []));
  });
});

describe('Issue read', () => {
  it('lists the collaborator roles of the code in its jq filter', () => {
    const text = readFileSync(join(root, '.claude/skills/flow/skills/start-issue/SKILL.md'), 'utf8');
    const issueRead = text.split('\n## ').find((part) => part.startsWith('Issue read'));
    const list = issueRead?.match(/IN\(([^)]*)\)/)?.[1] ?? '';
    const roles = [...list.matchAll(/"([A-Z_]+)"/g)].map((match) => match[1]);
    expect(roles).toEqual(collaboratorRoles);
  });
});

/**
 * @param {string} text
 * @param {string} heading
 * @returns {string}
 */
function section(text, heading) {
  const start = text.indexOf(`\n${heading}\n`);
  if (start === -1) return '';
  const rest = text.slice(start + heading.length + 2);
  const end = rest.search(/^## /m);
  return end === -1 ? rest : rest.slice(0, end);
}

const COMMAND_SPAN = /\\?`((?:flow |npm run --silent flow -- |npm run flow -- )[^`\n]+?|[^`\n\\]*flow\.mjs [^`\n]+?)\\?`/g;

/**
 * @param {string} span
 * @returns {string}
 */
function argumentsOf(span) {
  const mjs = span.indexOf('flow.mjs ');
  if (mjs !== -1) return span.slice(mjs + 'flow.mjs '.length);
  return span.replace(/^(?:flow |npm run --silent flow -- |npm run flow -- )/, '');
}

/**
 * @param {string} span
 * @returns {string[]}
 */
function spanProblems(span) {
  const words = argumentsOf(span).match(/"[^"]*"|\S+/g) ?? [];
  const [command = '', second] = words;
  if (command.startsWith('<')) return [];
  const forms = COMMANDS.filter((form) => form.command === command);
  if (forms.length === 0) return [`${span}: ${command} is no command`];
  const subs = forms.flatMap((form) => (form.sub === undefined ? [] : [form.sub]));
  const namesSub = second !== undefined && !/^(<|"|--)/.test(second);
  if (namesSub && subs.length > 0 && !subs.includes(second)) return [`${span}: ${second} is no form of ${command}`];
  if (second !== undefined && !namesSub && !forms.some((form) => form.sub === undefined)) return [`${span}: ${command} needs a subcommand`];
  const flags = new Set([...GLOBAL_FLAGS, ...forms.flatMap((form) => form.flags)]);
  return words
    .filter((word) => word.startsWith('--'))
    .flatMap((word) => word.split('|'))
    .filter((part) => !flags.has(part.replace(/^--/, '').replace(/=.*/, '')))
    .map((part) => `${span}: ${part} is no flag of ${command}`);
}

/**
 * @param {string} text
 * @returns {string[]}
 */
function spansOf(text) {
  return [...text.matchAll(COMMAND_SPAN)].map((match) => match[1] ?? '');
}

/**
 * @param {string} dir
 * @returns {string[]}
 */
function filesUnder(dir) {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    return entry.isDirectory() ? filesUnder(path) : [path];
  });
}

describe('flow skill requests', () => {
  const skillPath = join(root, '.claude/skills/flow/skills/flow/SKILL.md');
  const requests = section(existsSync(skillPath) ? readFileSync(skillPath, 'utf8') : '', '## Requests');
  const commands = requests
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .flatMap((line) => [...line.matchAll(/`(flow [^`]+)`/g)].map((match) => match[1] ?? ''));

  it('reads the commands of the Requests table', () => {
    expect(commands).toContain('flow stop --wait');
    expect(commands).toContain('flow queue add <N> --first');
    expect(commands).toContain('flow hold rm <N>...');
    expect(commands).toContain('flow config show');
    expect(commands).toContain('flow config set <key> <value> --user');
  });

  it('reads questionSkill through flow config show --json', () => {
    const text = existsSync(skillPath) ? readFileSync(skillPath, 'utf8') : '';
    expect(text).toContain('`questionSkill` from the `values` of `flow config show --json`');
  });
});

describe('flow commands in skills and hooks', () => {
  const files = [
    ...filesUnder('.claude/skills').filter((path) => path.endsWith('/SKILL.md')),
    ...['.claude/hooks', '.claude/skills/flow/hooks'].flatMap((dir) =>
      filesUnder(dir).filter((path) => path.endsWith('.mjs') && !path.endsWith('.test.mjs')),
    ),
  ];
  const spans = files.flatMap((path) => spansOf(readFileSync(join(root, path), 'utf8')).map((span) => ({ path, span })));

  it('reads the spans of every skill and the hook texts', () => {
    const found = spans.map(({ span }) => span);
    for (const span of [
      'flow next <N>',
      'flow orchestrate',
      'flow gate',
      'flow config unset <key> --user|--local|--project',
      'node tools/flow/flow.mjs config show --json',
    ]) {
      expect(found).toContain(span);
    }
    expect(files).toContain('.claude/hooks/guard-bash.mjs');
    expect(files).toContain('.claude/skills/flow/hooks/question.mjs');
  });

  it('runs only commands, forms and flags that the command table names', () => {
    expect(spans.flatMap(({ path, span }) => spanProblems(span).map((problem) => `${path}: ${problem}`))).toEqual([]);
  });

  it('fails a removed command, a removed form and a flag of another form', () => {
    for (const span of ['flow resume', 'flow queue list', 'flow pause --dry-run']) expect(spanProblems(span)).toHaveLength(1);
  });

  it('passes a prefix, a literal argument, a joined flag and a quoted flag', () => {
    for (const span of ['flow phase <N> planned', 'flow hold', 'flow config set slotCap 4 --user', 'flow locked main <issue> "git pull --ff-only"']) {
      expect(spanProblems(span)).toEqual([]);
    }
  });
});

describe('tick line words', () => {
  it('equal the first words of the Line column of the Lines table of flow-orchestrate', () => {
    const text = readFileSync(join(root, '.claude/skills/flow/skills/flow-orchestrate/SKILL.md'), 'utf8');
    const words = section(text, '## Lines')
      .split('\n')
      .filter((line) => line.startsWith('| `'))
      .flatMap((line) => [...(/^\| (.*?) \| /.exec(line)?.[1] ?? '').matchAll(/`([^`]+)`/g)].map((match) => (match[1] ?? '').split(' ')[0]));
    expect([...new Set(words)].sort()).toEqual([...TICK_WORDS].sort());
  });
});

describe('flow skill config reads', () => {
  /** @param {string} name */
  const skill = (name) => readFileSync(join(root, `.claude/skills/flow/skills/${name}/SKILL.md`), 'utf8');

  it.each(['start-issue', 'land-branch', 'flow-orchestrate'])('%s reads other values through flow config show --json', (name) => {
    expect(skill(name)).toContain('Every other value of the config is the effective value in the `values` of `flow config show --json`');
  });

  it('config leaves the baseRef branch check of a project key to the CLI', () => {
    expect(skill('config')).toContain(
      'When the `flow.config.json` of the worktree sets `baseRef`, the CLI refuses it on the branch of that `baseRef`.',
    );
  });
});

describe('owner steps issue', () => {
  it.each(['start-issue', 'land-branch'])('%s files an owner step found outside the issue as an owner steps issue', (name) => {
    const text = readFileSync(join(root, `.claude/skills/flow/skills/${name}/SKILL.md`), 'utf8');
    expect(text).toContain(
      'A step that only the owner does by hand, found outside the issue, becomes a new issue with the `labels.ownerSteps` label of the config. It never stays only in the final text of a report.',
    );
  });
});

describe('dependency update PR checks', () => {
  it('land-branch runs the checks that the project names in its Dependabot section', () => {
    const text = readFileSync(join(root, '.claude/skills/flow/skills/land-branch/SKILL.md'), 'utf8');
    expect(section(text, '## Dependabot')).toContain('each check that the project instructions name for a dependency update PR');
  });

  it('AGENTS.md names the action pin check in Flow steps and the script exists', () => {
    const text = readFileSync(join(root, 'AGENTS.md'), 'utf8');
    expect(section(text, '## Flow steps')).toContain('node tools/check-action-pins.mjs <repo> <PR>');
    expect(existsSync(join(root, 'tools/check-action-pins.mjs'))).toBe(true);
  });
});

describe('start-issue freshness', () => {
  const text = readFileSync(join(root, '.claude/skills/flow/skills/start-issue/SKILL.md'), 'utf8');
  const freshness = section(text, '## Freshness');
  /** @type {(heading: string, number: number) => string} */
  const step = (heading, number) =>
    section(text, heading)
      .split('\n')
      .find((line) => line.startsWith(`${number}. `)) ?? '';

  it('runs the check from Start step 3 and Small-issue lane step 1', () => {
    expect(step('## Start', 3)).toContain('[Freshness](#freshness)');
    expect(step('## Small-issue lane', 1)).toContain('[Freshness](#freshness)');
  });

  it('holds the command, the verdicts, the close reason and the body file', () => {
    for (const part of ['`flow fresh <N>`', '`verdict update`', '`verdict judge`', '--reason "not planned"', '`<worktree>/<planDir>/<N>-issue.md`']) {
      expect(freshness).toContain(part);
    }
  });

  it('starts the update comment with the prefix of the code', () => {
    expect(freshness).toContain(`\`${UPKEEP_PREFIX}update.\``);
  });

  it('names conflicts with the current spec in the plan and fails a plan that follows the issue', () => {
    expect(section(text, '## Plans')).toContain(
      'An issue item that conflicts with the current spec, an ADR or `main` goes under a `Conflicts` section of the plan with its source. The plan follows the source.',
    );
    expect(section(text, '## Plan judge')).toContain(
      '- no task implements an issue item that contradicts the current spec, an ADR or `main`, and each such item is named under `Conflicts` with its source,',
    );
  });

  it('keeps the verdict in the lane report so the planner runs no second check', () => {
    expect(step('## Small-issue lane', 1)).toContain(
      'writes its report with the files it edited to `<worktree>/<planDir>/<N>-lane.md` and reports. That report holds the `verdict` line and its evidence, so the planner of [Plan](#plan) step 2 runs no second check.',
    );
  });
});

describe('flow-resume stored question file', () => {
  const text = readFileSync(join(root, '.claude/skills/flow/skills/flow-resume/SKILL.md'), 'utf8');

  it('writes the printed question to the file that step 5 reads', () => {
    expect(text).toContain(
      'When it printed a question, the slot shows it unanswered: write the printed JSON to `<planDir>/<N>-question.json`, run `flow ask <N> <planDir>/<N>-question.json` and end the turn.',
    );
  });

  it('asks the question file again with no recorded answer, also without the owner label', () => {
    expect(text).toContain(
      'When none exists, `<planDir>/<N>-question.json` exists in the worktree and no comment records an answer to that question: run `flow ask <N> <planDir>/<N>-question.json` and end the turn.',
    );
    expect(text).not.toContain('labels.question');
  });
});

describe('flow-orchestrate owner requests', () => {
  const text = readFileSync(join(root, '.claude/skills/flow/skills/flow-orchestrate/SKILL.md'), 'utf8');
  const owner = section(text, '## Owner requests');

  it('points to the requests of the flow skill and holds no table', () => {
    expect(owner).toContain('](../flow/SKILL.md#requests)');
    expect(owner.split('\n').filter((line) => line.startsWith('|'))).toEqual([]);
  });
});

describe('worktreeSetup', () => {
  const { worktreeSetup } = JSON.parse(readFileSync(join(root, 'flow.config.json'), 'utf8'));

  /** @param {'newer' | 'older' | 'none'} marker */
  function setup(marker) {
    const dir = mkdtempSync(join(tmpdir(), 'setup-'));
    const bin = join(dir, 'bin');
    const log = join(dir, 'npm.log');
    mkdirSync(bin);
    writeFileSync(join(bin, 'npm'), '#!/bin/sh\necho "$@" >> "$NPM_LOG"\n', { mode: 0o755 });
    writeFileSync(join(dir, 'package-lock.json'), '{}');
    utimesSync(join(dir, 'package-lock.json'), 1000, 1000);
    if (marker !== 'none') {
      mkdirSync(join(dir, 'node_modules'));
      writeFileSync(join(dir, 'node_modules', '.package-lock.json'), '{}');
      const time = marker === 'newer' ? 2000 : 500;
      utimesSync(join(dir, 'node_modules', '.package-lock.json'), time, time);
    }
    const run = () =>
      execFileSync('sh', ['-c', worktreeSetup], { cwd: dir, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, NPM_LOG: log } });
    const installs = () =>
      existsSync(log)
        ? readFileSync(log, 'utf8')
            .split('\n')
            .filter((line) => line.startsWith('ci'))
        : [];
    return { run, installs };
  }

  it('skips npm ci when the install marker is newer than the lockfile', () => {
    const { run, installs } = setup('newer');
    run();
    run();
    expect(installs()).toEqual([]);
  });

  it('runs npm ci once when the lockfile is newer than the install marker', () => {
    const { run, installs } = setup('older');
    run();
    expect(installs()).toHaveLength(1);
  });

  it('runs npm ci once without node_modules', () => {
    const { run, installs } = setup('none');
    run();
    expect(installs()).toHaveLength(1);
  });
});
