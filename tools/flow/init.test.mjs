import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SCHEMA } from './config.mjs';
import { detect, init, MANAGERS } from './init.mjs';

const gitEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));

/**
 * @param {{ url?: string, originHead?: boolean, lockfiles?: string[], scripts?: Record<string, string>, answers?: Record<string, string> }} [options]
 */
function setup({ url = 'https://github.com/a/b.git', originHead = true, lockfiles = [], scripts, answers = {} } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'flow-init-')));
  const runIn = (/** @type {string[]} */ words) =>
    execFileSync(/** @type {string} */ (words[0]), words.slice(1), { cwd: root, env: gitEnv, encoding: 'utf8', stdio: 'pipe' }).trim();
  const git = (/** @type {string[]} */ ...args) => runIn(['git', ...args]);
  git('init', '--quiet', '-b', 'trunk');
  git(
    '-c',
    'user.name=Flow Test',
    '-c',
    'user.email=flow@example.com',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '--quiet',
    '--allow-empty',
    '-m',
    'one',
  );
  git('remote', 'add', 'origin', url);
  if (originHead) {
    git('update-ref', 'refs/remotes/origin/trunk', 'HEAD');
    git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/trunk');
  }
  for (const lockfile of lockfiles) writeFileSync(join(root, lockfile), '');
  if (scripts !== undefined) writeFileSync(join(root, 'package.json'), JSON.stringify({ scripts }));
  const read = (/** @type {string[]} */ words) => {
    if (words[0] === 'git') return runIn(words);
    const answer = answers[words.join(' ')];
    if (answer === undefined) throw new Error(`spawnSync ${words[0]} ENOENT`);
    return answer;
  };
  const flowPath = join(root, 'lib', 'flow', 'flow.mjs');
  return { root, read, flowPath, run: () => detect({ root, read, flowPath }) };
}

const [npm, pnpm, yarn, bun] =
  /** @type {[import('./init.mjs').Manager, import('./init.mjs').Manager, import('./init.mjs').Manager, import('./init.mjs').Manager]} */ (MANAGERS);

describe('MANAGERS', () => {
  it('lists the four package managers in spec order', () => {
    expect(MANAGERS).toEqual([
      { name: 'npm', lockfile: 'package-lock.json', install: 'npm ci' },
      { name: 'pnpm', lockfile: 'pnpm-lock.yaml', install: 'pnpm install --frozen-lockfile' },
      { name: 'yarn', lockfile: 'yarn.lock', install: 'yarn install --immutable' },
      { name: 'bun', lockfile: 'bun.lock', install: 'bun install --frozen-lockfile' },
    ]);
  });
});

describe('detect', () => {
  it('detects baseRef from origin/HEAD', () => {
    expect(setup().run().baseRef).toBe('origin/trunk');
  });

  it('detects no baseRef without origin/HEAD', () => {
    expect(setup({ originHead: false }).run()).not.toHaveProperty('baseRef');
  });

  it('detects the github tracker from an https origin', () => {
    expect(setup().run()['adapters.tracker']).toBe('github');
  });

  it('resolves an ssh alias origin with ssh -G', () => {
    const answers = { 'ssh -G alias': 'user git\nhostname github.com\nport 22' };
    expect(setup({ url: 'git@alias:a/b.git', answers }).run()['adapters.tracker']).toBe('github');
  });

  it('resolves an ssh url origin with ssh -G', () => {
    const answers = { 'ssh -G alias': 'hostname github.com' };
    expect(setup({ url: 'ssh://git@alias/a/b.git', answers }).run()['adapters.tracker']).toBe('github');
  });

  it('falls back to the literal ssh host when ssh -G fails', () => {
    expect(setup({ url: 'git@github.com:a/b.git' }).run()['adapters.tracker']).toBe('github');
  });

  it('resolves an insteadOf rewrite of the origin url', () => {
    const fixture = setup({ url: 'gh:a/b.git' });
    const base = 'git@github.com:';
    fixture.read(['git', 'config', `url.${base}.insteadOf`, 'gh:']);
    expect(fixture.run()['adapters.tracker']).toBe('github');
  });

  it('fails on an origin host without a tracker adapter', () => {
    expect(() => setup({ url: 'https://gitlab.com/a/b.git' }).run()).toThrow('no tracker adapter for gitlab.com');
  });

  it('fails on an ssh alias that resolves to a host without a tracker adapter', () => {
    const answers = { 'ssh -G alias': 'hostname gitlab.com' };
    expect(() => setup({ url: 'git@alias:a/b.git', answers }).run()).toThrow('no tracker adapter for gitlab.com');
  });

  it('detects no tracker from a local path origin', () => {
    expect(setup({ url: '/srv/repo.git' }).run()).not.toHaveProperty(['adapters.tracker']);
  });

  it.each(MANAGERS)('detects $lockfile with its install command', ({ lockfile, install }) => {
    const detected = setup({ lockfiles: [lockfile] }).run();
    expect(detected.lockfile).toBe(lockfile);
    expect(detected.installCommand).toBe(install);
    expect(detected.worktreeSetup).toBe(install);
  });

  it('takes the first lockfile of the four that exists', () => {
    const detected = setup({ lockfiles: [bun.lockfile, yarn.lockfile, pnpm.lockfile] }).run();
    expect(detected.lockfile).toBe(pnpm.lockfile);
    expect(detected.installCommand).toBe(pnpm.install);
  });

  it('detects no lockfile and no install command without a lockfile', () => {
    const detected = setup({ scripts: { test: 'vitest' } }).run();
    expect(Object.keys(detected).filter((key) => key !== 'baseRef' && key !== 'adapters.tracker' && key !== 'flowDir')).toEqual([]);
  });

  it('detects the check script as the main check command', () => {
    const detected = setup({ lockfiles: [pnpm.lockfile], scripts: { check: 'x', test: 'y' } }).run();
    expect(detected.mainCheckCommand).toBe(`${pnpm.name} run check`);
  });

  it('detects the test script as the main check command without a check script', () => {
    expect(setup({ lockfiles: [npm.lockfile], scripts: { test: 'y' } }).run().mainCheckCommand).toBe(`${npm.name} run test`);
  });

  it('detects no main check command without a check or test script', () => {
    const detected = setup({ lockfiles: [npm.lockfile], scripts: { build: 'x' } }).run();
    expect(detected).not.toHaveProperty('mainCheckCommand');
    expect(detected).not.toHaveProperty('gateCommand');
  });

  it('detects the gate script as the gate command', () => {
    expect(setup({ lockfiles: [yarn.lockfile], scripts: { gate: 'x', test: 'y' } }).run().gateCommand).toBe('yarn run gate');
  });

  it('uses the main check command as the gate command without a gate script', () => {
    const detected = setup({ lockfiles: [pnpm.lockfile], scripts: { check: 'x' } }).run();
    expect(detected.gateCommand).toBe(detected.mainCheckCommand);
    expect(detected.gateCommand).toBe(`${pnpm.name} run check`);
  });

  it('detects flowDir from a CLI inside the root', () => {
    expect(setup().run().flowDir).toBe('lib/flow');
  });

  it('detects no flowDir from a CLI outside the root', () => {
    const { root, read } = setup();
    const outside = join(realpathSync(mkdtempSync(join(tmpdir(), 'flow-init-cli-'))), 'flow.mjs');
    expect(detect({ root, read, flowPath: outside })).not.toHaveProperty('flowDir');
  });
});

const owner = {
  'labels.parked': 'lbl-wait',
  'labels.question': 'lbl-owner',
  'labels.priority': 'lbl-first',
  'board.statusField': 'Column',
  'board.inProgress': 'Busy',
  questionSkill: 'skill-ask',
  commitSkill: 'skill-commit',
  orderCommand: 'cmd-order',
  milestoneCommand: 'cmd-milestone',
  planDir: 'notes',
};
const ownerArgs = Object.entries(owner).map(([key, value]) => `${key}=${value}`);
const usage = 'usage: flow init';
const checkCommand = `${npm.name} run check`;

/**
 * @param {Parameters<typeof setup>[0]} [options]
 */
function project(options = { lockfiles: [npm.lockfile], scripts: { check: 'x' } }) {
  const fixture = setup(options);
  const configPath = join(fixture.root, 'flow.config.json');
  const run = (/** @type {string[]} */ args = [], dryRun = false) =>
    init({ root: fixture.root, read: fixture.read, flowPath: fixture.flowPath, configPath, args, dryRun, usage });
  const written = () => JSON.parse(readFileSync(configPath, 'utf8'));
  const leftovers = () => readdirSync(fixture.root).filter((name) => name.endsWith('.tmp'));
  return { ...fixture, configPath, run, written, leftovers };
}

/**
 * @param {string[]} lines
 * @returns {{ file: Record<string, any>, missing: string[] }}
 */
function dryRunOutput(lines) {
  const first = lines.findIndex((line) => line.startsWith('missing '));
  const end = first === -1 ? lines.length : first;
  return { file: JSON.parse(lines.slice(0, end).join('\n')), missing: lines.slice(end) };
}

describe('init', () => {
  it('prints the detected keys and a missing line per other required key in a dry run', () => {
    const { run, configPath } = project();
    const { file, missing } = dryRunOutput(run([], true));
    expect(file).toEqual({
      $schema: './lib/flow/config.schema.json',
      baseRef: 'origin/trunk',
      lockfile: npm.lockfile,
      flowDir: 'lib/flow',
      worktreeSetup: npm.install,
      gateCommand: checkCommand,
      installCommand: npm.install,
      mainCheckCommand: checkCommand,
    });
    expect(Object.keys(file)).toEqual([
      '$schema',
      'baseRef',
      'lockfile',
      'flowDir',
      'worktreeSetup',
      'gateCommand',
      'installCommand',
      'mainCheckCommand',
    ]);
    expect(missing[0]).toBe('missing labels.parked Tracker label of an issue parked on work with no issue');
    expect(missing).toEqual(SCHEMA.filter(({ key }) => Object.hasOwn(owner, key)).map(({ key, description }) => `missing ${key} ${description}`));
    expect(existsSync(configPath)).toBe(false);
  });

  it('prints the file with two spaces of indent in a dry run', () => {
    const lines = project().run([], true);
    expect(lines[0]).toBe('{');
    expect(lines[1]).toBe('  "$schema": "./lib/flow/config.schema.json",');
  });

  it('writes $schema, the required keys and the keys that differ from their default', () => {
    const { run, written, configPath } = project();
    expect(run([...ownerArgs, 'maxTurns=80'])).toEqual([`flow.config.json written: ${configPath}`]);
    const file = written();
    expect(file).toEqual({
      $schema: './lib/flow/config.schema.json',
      maxTurns: 80,
      labels: { parked: 'lbl-wait', question: 'lbl-owner', priority: 'lbl-first' },
      board: { statusField: 'Column', inProgress: 'Busy' },
      baseRef: 'origin/trunk',
      lockfile: npm.lockfile,
      questionSkill: 'skill-ask',
      commitSkill: 'skill-commit',
      flowDir: 'lib/flow',
      worktreeSetup: npm.install,
      orderCommand: 'cmd-order',
      milestoneCommand: 'cmd-milestone',
      gateCommand: checkCommand,
      installCommand: npm.install,
      mainCheckCommand: checkCommand,
      planDir: 'notes',
    });
    expect(Object.keys(file)).toEqual([
      '$schema',
      'maxTurns',
      'labels',
      'board',
      'baseRef',
      'lockfile',
      'questionSkill',
      'commitSkill',
      'flowDir',
      'worktreeSetup',
      'orderCommand',
      'milestoneCommand',
      'gateCommand',
      'installCommand',
      'mainCheckCommand',
      'planDir',
    ]);
    expect(file).not.toHaveProperty('adapters');
  });

  it('ends the written file with a newline', () => {
    const { run, configPath } = project();
    run(ownerArgs);
    expect(readFileSync(configPath, 'utf8').endsWith('}\n')).toBe(true);
  });

  it('leaves out a given key equal to its default', () => {
    const { run, written } = project();
    run([...ownerArgs, 'maxTurns=200']);
    expect(written()).not.toHaveProperty('maxTurns');
  });

  it('leaves out activeGroups equal to the final slotCap', () => {
    const { run, written } = project();
    run([...ownerArgs, 'slotCap=3', 'activeGroups=3']);
    expect(written().slotCap).toBe(3);
    expect(written()).not.toHaveProperty('activeGroups');
  });

  it('writes activeGroups below the final slotCap', () => {
    const { run, written } = project();
    run([...ownerArgs, 'slotCap=3', 'activeGroups=2']);
    expect(written().activeGroups).toBe(2);
  });

  it('lets a given value win over a detected one', () => {
    const { run, written } = project();
    run([...ownerArgs, 'baseRef=origin/other']);
    expect(written().baseRef).toBe('origin/other');
  });

  it('derives worktreeSetup from a given installCommand', () => {
    const { run, written } = project();
    run([...ownerArgs, 'installCommand=custom install']);
    expect(written().installCommand).toBe('custom install');
    expect(written().worktreeSetup).toBe('custom install');
  });

  it('derives gateCommand from a given mainCheckCommand without a gate script', () => {
    const { run, written } = project({ lockfiles: [npm.lockfile] });
    run([...ownerArgs, 'mainCheckCommand=custom check']);
    expect(written().gateCommand).toBe('custom check');
  });

  it('keeps the detected gate script over a given mainCheckCommand', () => {
    const { run, written } = project({ lockfiles: [npm.lockfile], scripts: { gate: 'x' } });
    run([...ownerArgs, 'mainCheckCommand=custom check']);
    expect(written().gateCommand).toBe(`${npm.name} run gate`);
  });

  it('derives gateCommand from the mainCheckCommand of an existing file', () => {
    const { run, written, configPath } = project();
    writeFileSync(configPath, JSON.stringify({ mainCheckCommand: 'custom check' }));
    run(ownerArgs);
    expect(written().mainCheckCommand).toBe('custom check');
    expect(written().gateCommand).toBe('custom check');
  });

  it('keeps the keys, values and order of an existing file and adds only the missing keys', () => {
    const { run, written, configPath } = project();
    const existing = {
      $schema: './x.json',
      slotCap: 3,
      labels: { parked: 'old-wait' },
      emulatorPortStep: 10,
      baseRef: 'origin/other',
      maxTurns: 200,
    };
    writeFileSync(configPath, JSON.stringify(existing));
    const { 'labels.parked': _, ...rest } = owner;
    run(Object.entries(rest).map(([key, value]) => `${key}=${value}`));
    const file = written();
    expect(file).toMatchObject(existing);
    expect(file.labels).toEqual({ parked: 'old-wait', question: 'lbl-owner', priority: 'lbl-first' });
    expect(Object.keys(file)).toEqual([
      '$schema',
      'slotCap',
      'labels',
      'emulatorPortStep',
      'baseRef',
      'maxTurns',
      'board',
      'lockfile',
      'questionSkill',
      'commitSkill',
      'flowDir',
      'worktreeSetup',
      'orderCommand',
      'milestoneCommand',
      'gateCommand',
      'installCommand',
      'mainCheckCommand',
      'planDir',
    ]);
  });

  it('adds $schema first to an existing file without one', () => {
    const { run, written, configPath } = project();
    writeFileSync(configPath, JSON.stringify({ maxTurns: 80 }));
    run(ownerArgs);
    expect(Object.keys(written()).slice(0, 2)).toEqual(['$schema', 'maxTurns']);
    expect(written().$schema).toBe('./lib/flow/config.schema.json');
  });

  it('fails on a given key that the existing file holds', () => {
    const { run, configPath } = project();
    const text = JSON.stringify({ baseRef: 'origin/other' });
    writeFileSync(configPath, text);
    expect(() => run([...ownerArgs, 'baseRef=origin/new'])).toThrow(`baseRef is set in ${configPath}: use flow config set --project`);
    expect(() => run(['baseRef=origin/new'], true)).toThrow('use flow config set --project');
    expect(readFileSync(configPath, 'utf8')).toBe(text);
  });

  it('records a given label in a project with no config while required keys are missing', () => {
    const { run, written, configPath, leftovers } = project();
    const output = run(['labels.parked=lbl-wait']);
    expect(output[0]).toBe(`flow.config.json written: ${configPath}`);
    expect(written().labels.parked).toBe('lbl-wait');
    expect(leftovers()).toEqual([]);
    const expected = SCHEMA.filter(({ key }) => Object.hasOwn(owner, key) && key !== 'labels.parked').map(
      ({ key, description }) => `missing ${key} ${description}`,
    );
    const dry = dryRunOutput(run([], true));
    expect(dry.missing).toEqual(expected);
    expect(output.slice(1)).toEqual(expected);
  });

  it('writes the file and prints the missing lines after the written line', () => {
    const { run, written, configPath, leftovers } = project();
    const { 'board.inProgress': _, ...rest } = owner;
    const output = run(Object.entries(rest).map(([key, value]) => `${key}=${value}`));
    expect(output).toEqual([`flow.config.json written: ${configPath}`, 'missing board.inProgress Board field value of a started issue']);
    expect(written()).toMatchObject({
      labels: { parked: 'lbl-wait', question: 'lbl-owner', priority: 'lbl-first' },
      board: { statusField: 'Column' },
    });
    expect(written().board).not.toHaveProperty('inProgress');
    expect(written().planDir).toBe('notes');
    expect(leftovers()).toEqual([]);
  });

  it('fails on an invalid given value and leaves the file unchanged', () => {
    const { run, configPath, leftovers } = project();
    const text = JSON.stringify({ maxTurns: 80 });
    writeFileSync(configPath, text);
    expect(() => run([...ownerArgs, 'slotCap=0'])).toThrow(`${configPath}: slotCap must be an integer of at least 1`);
    expect(() => run(['slotCap=0'], true)).toThrow('slotCap must be an integer of at least 1');
    expect(readFileSync(configPath, 'utf8')).toBe(text);
    expect(leftovers()).toEqual([]);
  });

  it('fails on an unknown given key', () => {
    expect(() => project().run(['nope=1'])).toThrow('unknown key nope');
  });

  it('fails with the usage on an argument without =', () => {
    expect(() => project().run(['baseRef'])).toThrow(usage);
  });

  it('splits an argument at the first =', () => {
    const { run, written } = project();
    run([...ownerArgs, 'installCommand=A=1 install']);
    expect(written().installCommand).toBe('A=1 install');
  });

  it('fails on a GitLab origin in both modes', () => {
    const { run } = project({ url: 'https://gitlab.com/a/b.git' });
    expect(() => run([], true)).toThrow('no tracker adapter for gitlab.com');
    expect(() => run(ownerArgs)).toThrow('no tracker adapter for gitlab.com');
  });

  it('leaves out $schema when the CLI lies outside the root', () => {
    const { root, read, configPath } = project();
    const outside = join(realpathSync(mkdtempSync(join(tmpdir(), 'flow-init-cli-'))), 'flow.mjs');
    const lines = init({ root, read, flowPath: outside, configPath, args: [], dryRun: true, usage });
    expect(dryRunOutput(lines).file).not.toHaveProperty('$schema');
  });

  it('writes flow.config.json at the root without a config path', () => {
    const { root, read, flowPath, written } = project();
    const lines = init({ root, read, flowPath, configPath: undefined, args: ownerArgs, dryRun: false, usage });
    expect(lines).toEqual([`flow.config.json written: ${join(root, 'flow.config.json')}`]);
    expect(written().baseRef).toBe('origin/trunk');
  });
});
