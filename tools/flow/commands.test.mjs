import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { AUDIENCES, COMMANDS, FLAGS, formText, GLOBAL_FLAGS, helpText, usageText } from './commands.mjs';
import { CLI_OPTIONS } from './config.mjs';
import { cli } from './flow.mjs';

const flowPath = fileURLToPath(new URL('./flow.mjs', import.meta.url));
const fixture = {
  slotCap: 5,
  stateDir: 'state',
  labels: { parked: 'paused', question: 'asks', priority: 'urgent' },
  board: { statusField: 'Phase', inProgress: 'Doing' },
  baseRef: 'trunk',
  worktreeSetup: 'make setup',
  orderCommand: 'make order',
  milestoneCommand: 'make milestone',
  startCommand: 'make start',
  gateCommand: 'make gate',
  installCommand: 'make install',
  mainCheckCommand: 'make check',
  lockfile: 'deps.lock',
  planDir: '.plans',
  questionSkill: 'ask',
  commitSkill: 'commit',
  flowDir: 'lib/flow',
};
const prefix = `usage: node ${flowPath} [--root <dir>] [--config <file>]`;

/**
 * @param {string} text
 * @returns {string[]}
 */
function words(text) {
  return text.match(/"[^"]*"|\S+/g) ?? [];
}

/**
 * @param {string} args
 * @returns {{ min: number, max: number }}
 */
function argRange(args) {
  const tokens = args.match(/\[[^\]]*\]|<[^>]*>(?:\.\.\.)?/g) ?? [];
  return tokens.reduce(
    (range, token) => {
      if (token.startsWith('[')) return { min: range.min, max: Number.POSITIVE_INFINITY };
      if (token.endsWith('...')) return { min: range.min + 1, max: Number.POSITIVE_INFINITY };
      return { min: range.min + 1, max: range.max + 1 };
    },
    { min: 0, max: 0 },
  );
}

/**
 * @param {import('./commands.mjs').Form} form
 * @returns {string | undefined}
 */
function exampleProblem(form) {
  const [flow, command, ...rest] = words(form.example);
  if (flow !== 'flow' || command !== form.command) return 'does not start with `flow <command>`';
  const literal = form.sub === undefined ? [] : [form.sub];
  const allowed = [...form.flags, ...GLOBAL_FLAGS];
  /** @type {string[]} */
  const positional = [];
  for (let index = 0; index < rest.length; index += 1) {
    const word = /** @type {string} */ (rest[index]);
    if (!word.startsWith('--')) {
      positional.push(word);
      continue;
    }
    const name = word.slice(2);
    if (!allowed.includes(name)) return `flag ${word} is not a flag of the form`;
    if (FLAGS[name]?.usage.includes(' <')) index += 1;
  }
  if (!literal.every((word, index) => positional[index] === word)) return `literal ${literal.join(' ')} missing`;
  const count = positional.length - literal.length;
  const { min, max } = argRange(form.args);
  return count < min || count > max ? `${count} arguments, the form takes ${min} to ${max}` : undefined;
}

/**
 * @returns {{ run: (args: string[]) => string }}
 */
function repoCli() {
  const repo = mkdtempSync(join(tmpdir(), 'flow-commands-'));
  writeFileSync(join(repo, 'flow.config.json'), JSON.stringify(fixture));
  const commonDir = join(repo, '.git');
  mkdirSync(commonDir, { recursive: true });
  const read = (/** @type {string[]} */ command) => {
    if (command.join(' ') === 'git rev-parse --path-format=absolute --git-common-dir') return commonDir;
    throw new Error(`unexpected read: ${command.join(' ')}`);
  };
  return { run: (args) => cli([...args, '--root', repo], { CLAUDE_CODE_SESSION_ID: 'own' }, read) };
}

/**
 * @param {() => string} run
 * @returns {string}
 */
function thrown(run) {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('did not throw');
}

describe('COMMANDS', () => {
  it('holds 39 commands in 50 forms and no help command', () => {
    expect(new Set(COMMANDS.map((form) => form.command)).size).toBe(39);
    expect(COMMANDS).toHaveLength(50);
    expect(COMMANDS.some((form) => form.command === 'help')).toBe(false);
  });

  it('names no form twice', () => {
    const texts = COMMANDS.map(formText);
    expect(new Set(texts).size).toBe(texts.length);
  });

  it('uses the 11 flags of the option parser, the two global ones included', () => {
    const used = new Set([...COMMANDS.flatMap((form) => form.flags), ...GLOBAL_FLAGS]);
    expect([...used].sort()).toEqual(Object.keys(CLI_OPTIONS).sort());
    expect(used.size).toBe(11);
    expect(Object.keys(FLAGS).sort()).toEqual(Object.keys(CLI_OPTIONS).sort());
  });

  it.each(COMMANDS.map((form) => [formText(form), form]))('%s has an audience, one sentence and a matching example', (_text, form) => {
    expect(form.audience.length).toBeGreaterThan(0);
    expect(form.audience.every((name) => AUDIENCES.includes(name))).toBe(true);
    expect(form.does).toMatch(/^[A-Z][^\n]*\.$/);
    expect(exampleProblem(form)).toBeUndefined();
  });
});

describe('usageText', () => {
  const full = usageText();

  it('is one line with the global flags and the forms', () => {
    expect(full.split('\n')).toHaveLength(1);
    expect(full.startsWith(`${prefix} `)).toBe(true);
    expect(full).toContain('[--root <dir>] [--config <file>]');
    expect(full).toContain(' status [--json] ');
    expect(full).toContain(' | config | ');
  });

  it('holds no removed form and no removed flag', () => {
    const forms = full.slice(prefix.length + 1).split(' | ');
    expect(forms).toHaveLength(50);
    for (const form of forms) {
      expect(form).not.toMatch(/^(claim|inbox|log|help|question|resume)( |$)/);
      expect(form).not.toMatch(/^queue list/);
    }
    expect(forms).toContain('resume-claim <issue> [--dry-run]');
    expect(full).not.toContain('--timeout');
    expect(full).not.toContain('--watch');
  });

  it('keeps the forms of one command in the order of the table', () => {
    expect(full).toContain('| hold <issue>... | hold add <issue>... | hold rm <issue>... | hold clear |');
  });

  it('shows only the forms of one command', () => {
    expect(usageText('hold')).toBe(`${prefix} hold <issue>... | hold add <issue>... | hold rm <issue>... | hold clear`);
  });

  it('falls back to every form for a word that is no command', () => {
    expect(usageText('bogus')).toBe(full);
  });
});

describe('helpText', () => {
  it('defines flow, lists every form once and puts the owner lines first', () => {
    const lines = helpText(flowPath).split('\n');
    expect(lines[0]).toContain(`flow is node ${flowPath}`);
    expect(lines[0]).toContain('--root <dir>');
    expect(lines[0]).toContain('--config <file>');
    const formLines = lines.filter((line) => line.includes('  e.g. flow '));
    expect(formLines).toHaveLength(50);
    const audiences = formLines.map((line) => line.split('  ')[1]?.split(',')[0]);
    expect(audiences.indexOf('worker')).toBeGreaterThan(audiences.lastIndexOf('owner'));
    expect(audiences.indexOf('orchestrator')).toBeGreaterThan(audiences.lastIndexOf('worker'));
  });

  it('lists the loop command for the orchestrator with its sentence and example', () => {
    const line = helpText(flowPath, 'loop')
      .split('\n')
      .find((candidate) => candidate.startsWith('loop'));
    expect(line).toBe('loop  orchestrator  Run the wake loop: tick, watch and the line actions.  e.g. flow loop');
    expect(usageText('loop')).toBe(`${prefix} loop`);
  });

  it('prints a line as form, audiences, sentence and example', () => {
    const line = helpText(flowPath, 'hold')
      .split('\n')
      .find((candidate) => candidate.startsWith('hold clear'));
    expect(line).toBe('hold clear  owner  Remove the hold.  e.g. flow hold clear');
  });

  it('names the meaning of each flag of the command', () => {
    const lines = helpText(flowPath, 'stop').split('\n');
    expect(lines.some((line) => line.startsWith('--wait  '))).toBe(true);
    expect(
      helpText(flowPath, 'hold')
        .split('\n')
        .some((line) => line.startsWith('--')),
    ).toBe(false);
  });
});

describe('cli help', () => {
  it('prints the help for no command', () => {
    const lines = cli([], {}, () => {
      throw new Error('read');
    }).split('\n');
    expect(lines).toEqual(helpText(flowPath).split('\n'));
  });

  it('throws the usage line and the help lines of the command', () => {
    const message = thrown(() => repoCli().run(['hold', 'add']));
    const lines = message.split('\n');
    expect(lines[0]).toBe(`${prefix} hold <issue>... | hold add <issue>... | hold rm <issue>... | hold clear`);
    expect(lines[1]).toBe(helpText(flowPath, 'hold').split('\n')[0]);
    expect(lines.slice(2)).toHaveLength(4);
    expect(lines.slice(2).every((line) => line.startsWith('hold '))).toBe(true);
  });

  it('throws the full usage and the full help for an unknown command', () => {
    const lines = thrown(() => repoCli().run(['bogus'])).split('\n');
    expect(lines[0]).toBe(usageText());
    expect(lines.slice(1)).toEqual(helpText(flowPath).split('\n'));
  });
});
