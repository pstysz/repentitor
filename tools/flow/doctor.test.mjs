import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createClaudeAgentsSessions } from './adapters/claude-agents.mjs';
import { createGithubTracker } from './adapters/github.mjs';
import { keyDescription, layerPaths, readLayers } from './config.mjs';
import { doctor } from './doctor.mjs';

const FLOW_PATH = 'lib/flow/flow.mjs';
const USAGE = 'usage: node lib/flow/flow.mjs doctor [--fix <check>]';
const SANDBOX_CAUSE = 'session state unknown: run outside the sandbox';

const project = {
  labels: { parked: 'paused', question: 'asks', priority: 'urgent' },
  board: { statusField: 'Phase', inProgress: 'Doing' },
  adapters: { runner: 'herdr' },
  herdr: { spaceLabel: 'space-x' },
  baseRef: 'trunk',
  worktreeSetup: 'make setup',
  orderCommand: 'make order',
  startCommand: '/plug:one',
  milestoneCommand: '/wrap',
  gateCommand: 'npm run gate-all',
  installCommand: 'make install',
  mainCheckCommand: 'npm run verify',
  lockfile: 'deps.lock',
  planDir: '.plans',
  questionSkill: 'ask',
  commitSkill: 'commit',
  flowDir: 'lib/flow',
};

const ownList = JSON.stringify([{ pid: 1, cwd: '/work', sessionId: 'own-1', status: 'busy' }]);

/** @type {Record<string, string>} */
const answers = {
  'hc --version': 'hc 1.0',
  'herdr-app --version': 'herdr-app 1.0',
  'tmux -V': 'tmux 3.4',
  'claude agents --json': ownList,
};

const CHECK_NAMES = ['config', 'groups', 'labels', 'board', 'baseRef', 'lockfile', 'commands', 'skills', 'runner', 'tracker', 'sessions'];

const gitEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));

/**
 * @param {string} path
 * @param {unknown} value
 */
function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value));
}

/**
 * @param {string} folder
 */
function writeSkill(folder) {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'SKILL.md'), '# skill\n');
}

/**
 * @param {{ projectFile?: Record<string, unknown>, labels?: string[], answers?: Record<string, string>, sessionId?: string, home?: string, repositoryError?: string, gaps?: import('./adapters/index.mjs').BoardGap[], gapsError?: string, trackerOf?: () => import('./adapters/index.mjs').Tracker }} [options]
 */
function setup({
  projectFile = project,
  home,
  labels = ['paused', 'asks', 'urgent'],
  answers: given = answers,
  sessionId = 'own-1',
  repositoryError,
  gaps = [],
  gapsError,
  trackerOf,
} = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'flow-doctor-')));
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
  const projectPath = join(root, 'flow.config.json');
  writeJson(projectPath, projectFile);
  writeFileSync(join(root, 'deps.lock'), '');
  writeJson(join(root, 'package.json'), { scripts: { 'gate-all': 'true', verify: 'true' } });
  writeSkill(join(root, '.claude', 'skills', 'ask'));
  writeSkill(join(root, '.claude', 'skills', 'commit'));
  writeJson(join(root, '.claude', 'skills', 'plugdir', '.claude-plugin', 'plugin.json'), { name: 'plug' });
  writeSkill(join(root, '.claude', 'skills', 'plugdir', 'skills', 'one'));
  writeSkill(join(root, '.claude', 'skills', 'plugdir', 'skills', 'wrap'));
  const configHome = realpathSync(mkdtempSync(join(tmpdir(), 'flow-doctor-home-')));
  const env = { XDG_CONFIG_HOME: configHome, CLAUDE_CODE_SESSION_ID: sessionId === '' ? undefined : sessionId, HOME: home };
  /** @type {string[]} */
  const reads = [];
  /** @type {string[]} */
  const writes = [];
  /** @type {string[]} */
  const created = [];
  /** @type {string[]} */
  const descriptions = [];
  /** @type {boolean[]} */
  const writeFlags = [];
  const read = (/** @type {string[]} */ words) => {
    reads.push(words.join(' '));
    if (words[0] === 'git' || words[0] === 'sh') return runIn(words);
    const answer = given[words.join(' ')];
    if (answer === undefined) throw new Error(`spawnSync ${words[0]} ENOENT`);
    return answer;
  };
  const write = (/** @type {string[]} */ words) => {
    writes.push(words.join(' '));
    return runIn(words);
  };
  const known = [...labels];
  let openGaps = [...gaps];
  /** @type {import('./adapters/index.mjs').BoardGap[]} */
  const fixedGaps = [];
  const fakeTracker = {
    repository: () => {
      if (repositoryError !== undefined) throw new Error(repositoryError);
      return { nameWithOwner: 'acme/widgets', owner: 'acme' };
    },
    labels: () => [...known],
    createLabel: (/** @type {string} */ name, /** @type {string} */ description) => {
      created.push(name);
      descriptions.push(description);
      known.push(name);
    },
    boardGaps: () => {
      if (gapsError !== undefined) throw new Error(gapsError);
      return [...openGaps];
    },
    fixBoard: (/** @type {import('./adapters/index.mjs').BoardGap} */ gap) => {
      fixedGaps.push(gap);
      openGaps = openGaps.filter((open) => open !== gap);
    },
  };
  const sessions = createClaudeAgentsSessions({
    read,
    write: () => {
      throw new Error('read-only');
    },
  });
  const adapters = (/** @type {boolean} */ flag) => {
    writeFlags.push(flag);
    const tracker = trackerOf === undefined ? fakeTracker : trackerOf();
    return { tracker, sessions };
  };
  const run = (/** @type {string | undefined} */ fix) =>
    doctor(
      {
        layers: readLayers(layerPaths({ configPath: undefined, commonDir: join(root, '.git'), env })),
        root,
        env,
        read,
        write,
        fix,
        flowPath: FLOW_PATH,
        usage: USAGE,
      },
      adapters,
    );
  return {
    root,
    git,
    projectPath,
    userPath: join(configHome, 'flow', 'config.json'),
    reads,
    writes,
    created,
    descriptions,
    fixedGaps,
    writeFlags,
    run,
  };
}

/**
 * @param {string[]} lines
 * @param {string} prefix
 * @returns {string[]}
 */
function starting(lines, prefix) {
  return lines.filter((line) => line.startsWith(prefix));
}

/**
 * @param {string[]} lines
 * @param {string} check
 * @returns {string | undefined}
 */
function after(lines, check) {
  return lines[lines.findIndex((line) => line.startsWith(`fail ${check} `)) + 1];
}

function brokenFixture() {
  const fixture = setup({
    projectFile: { ...project, baseRef: 'upstream/absent', adapters: { runner: 'tmux' }, gateCommand: 'npm run absent-script' },
    labels: ['paused', 'asks'],
    answers: { 'claude agents --json': ownList },
  });
  fixture.git('remote', 'add', 'upstream', 'https://example.com/a.git');
  return fixture;
}

/**
 * @param {string} folder
 * @returns {string[]}
 */
function listing(folder) {
  return readdirSync(folder, { recursive: true, encoding: 'utf8' }).sort();
}

describe('doctor on a broken fixture', () => {
  it('prints one fail line for each broken check', () => {
    const { lines, failed } = brokenFixture().run(undefined);
    for (const check of ['labels', 'baseRef', 'runner', 'commands']) expect(starting(lines, `fail ${check} `)).toHaveLength(1);
    expect(failed).toBe(true);
  });

  it('prints a fix line after the labels and the baseRef line only', () => {
    const { lines } = brokenFixture().run(undefined);
    expect(after(lines, 'labels')).toBe(`fix node ${FLOW_PATH} doctor --fix labels`);
    expect(after(lines, 'baseRef')).toBe(`fix node ${FLOW_PATH} doctor --fix baseRef`);
    expect(after(lines, 'runner')).not.toMatch(/^fix /);
    expect(after(lines, 'commands')).not.toMatch(/^fix /);
    expect(starting(lines, 'fix ')).toHaveLength(2);
  });

  it('names the missing label, the missing script and the missing runner command', () => {
    const { lines } = brokenFixture().run(undefined);
    expect(starting(lines, 'fail labels ')[0]).toContain('urgent');
    expect(starting(lines, 'fail commands ')[0]).toContain('gateCommand');
    expect(starting(lines, 'fail commands ')[0]).toContain('absent-script');
    expect(starting(lines, 'fail runner ')[0]).toContain('tmux -V');
  });

  it('changes nothing without --fix', () => {
    const fixture = brokenFixture();
    const projectBytes = readFileSync(fixture.projectPath);
    const commonFiles = listing(join(fixture.root, '.git'));
    fixture.run(undefined);
    expect(fixture.created).toEqual([]);
    expect(fixture.writes).toEqual([]);
    expect(fixture.writeFlags).not.toContain(true);
    expect(fixture.reads.filter((command) => command.includes('fetch') || command.includes('create'))).toEqual([]);
    expect(readFileSync(fixture.projectPath)).toEqual(projectBytes);
    expect(listing(join(fixture.root, '.git'))).toEqual(commonFiles);
  });

  it('creates the missing label once with --fix labels and checks again', () => {
    const fixture = brokenFixture();
    const result = fixture.run('labels');
    expect(fixture.created).toEqual(['urgent']);
    expect(fixture.descriptions).toEqual([keyDescription('labels.priority')]);
    expect(fixture.writeFlags).toEqual([true]);
    expect(result).toEqual({ lines: ['ok labels'], failed: false });
  });

  it('creates a missing parked label with the description of labels.parked', () => {
    const fixture = setup({ labels: ['asks', 'urgent'] });
    const result = fixture.run('labels');
    expect(fixture.created).toEqual(['paused']);
    expect(fixture.descriptions).toEqual([keyDescription('labels.parked')]);
    expect(fixture.descriptions[0]).toBe('Tracker label of an issue parked on work with no issue');
    expect(result.lines).toContain('ok labels');
  });
});

describe('doctor', () => {
  it('prints one ok line per check in table order when every check passes', () => {
    expect(setup().run(undefined)).toEqual({ lines: CHECK_NAMES.map((name) => `ok ${name}`), failed: false });
  });

  it('accepts a compound worktreeSetup with a subshell, an or list and an if', () => {
    const { lines } = setup({ projectFile: { ...project, worktreeSetup: '(test -f a || make setup) && if test -f b; then make b; fi' } }).run(
      undefined,
    );
    expect(lines).toContain('ok commands');
  });

  it('prints a config line with the file and the key and still runs the environment checks', () => {
    const fixture = setup();
    writeJson(fixture.userPath, { stallMinutes: 0 });
    const { lines, failed } = fixture.run(undefined);
    expect(lines).toContain(`fail config ${fixture.userPath}: stallMinutes must be an integer of at least 1`);
    expect(lines.slice(1)).toEqual(CHECK_NAMES.slice(1).map((name) => `ok ${name}`));
    expect(failed).toBe(true);
  });

  it('fails a check whose input key has no valid value', () => {
    const { lockfile, ...rest } = project;
    const fixture = setup({ projectFile: rest });
    const { lines } = fixture.run(undefined);
    expect(lines).toContain(`fail config ${fixture.projectPath}: lockfile is required`);
    expect(lines).toContain('fail lockfile lockfile has no valid value');
  });

  it('prints a groups line with both keys, values and layers and no fix line', () => {
    const fixture = setup({ projectFile: { ...project, slotCap: 2 } });
    writeJson(fixture.userPath, { activeGroups: 3 });
    const { lines } = fixture.run(undefined);
    expect(lines).toContain('fail groups activeGroups 3 from user must not exceed slotCap 2 from project');
    expect(after(lines, 'groups')).toBe('ok labels');
    expect(lines).toContain('ok config');
  });

  it('prints a note for an unknown key and keeps the result passing', () => {
    const { lines, failed } = setup({ projectFile: { ...project, foo: 1 } }).run(undefined);
    expect(lines.at(-1)).toBe('note unknown key foo');
    expect(failed).toBe(false);
  });

  it('throws for a check without a fix and for an unknown check', () => {
    const fixture = setup();
    expect(() => fixture.run('groups')).toThrow('groups has no fix');
    expect(() => fixture.run('nonsense')).toThrow(USAGE);
  });
});

describe('doctor baseRef', () => {
  it('fetches the remote of a missing remote ref with --fix baseRef', () => {
    const fixture = setup({ projectFile: { ...project, baseRef: 'upstream/trunk' } });
    const bare = realpathSync(mkdtempSync(join(tmpdir(), 'flow-doctor-bare-')));
    execFileSync('git', ['init', '--quiet', '--bare', bare], { env: gitEnv });
    fixture.git('remote', 'add', 'upstream', bare);
    fixture.git('push', '--quiet', 'upstream', 'trunk');
    fixture.git('update-ref', '-d', 'refs/remotes/upstream/trunk');
    const { lines } = fixture.run(undefined);
    expect(starting(lines, 'fail baseRef ')).toHaveLength(1);
    expect(after(lines, 'baseRef')).toBe(`fix node ${FLOW_PATH} doctor --fix baseRef`);
    expect(fixture.writes).toEqual([]);
    expect(fixture.run('baseRef')).toEqual({ lines: ['ok baseRef'], failed: false });
    expect(fixture.writes).toEqual(['git fetch upstream']);
  });

  it('prints one fail line when the fetch of --fix baseRef fails', () => {
    const fixture = setup({ projectFile: { ...project, baseRef: 'upstream/trunk' } });
    fixture.git('remote', 'add', 'upstream', join(fixture.root, 'missing.git'));
    const { lines, failed } = fixture.run('baseRef');
    expect(fixture.writes).toEqual(['git fetch upstream']);
    expect(lines).toEqual([expect.stringMatching(/^fail baseRef \S/)]);
    expect(failed).toBe(true);
  });

  it('prints no fix line for a baseRef without a remote', () => {
    const fixture = setup({ projectFile: { ...project, baseRef: 'nowhere' } });
    const { lines } = fixture.run(undefined);
    expect(starting(lines, 'fail baseRef ')).toHaveLength(1);
    expect(after(lines, 'baseRef')).not.toMatch(/^fix /);
    expect(fixture.run('baseRef').failed).toBe(true);
    expect(fixture.writes).toEqual([]);
  });
});

describe('doctor board', () => {
  const fixLine = `fix node ${FLOW_PATH} doctor --fix board`;
  const missingOption = { project: 1, owner: 'acme', field: { id: 'F_phase', options: [{ id: 'o_todo', name: 'Todo' }] } };
  const missingField = { project: 2, owner: 'acme' };
  const notSingleSelect = { project: 3, owner: 'acme', field: { id: 'F_phase' }, singleSelect: /** @type {const} */ (false) };

  it('prints a fail line and a fix line for a missing option and changes nothing without --fix', () => {
    const fixture = setup({ gaps: [missingOption] });
    const { lines, failed } = fixture.run(undefined);
    expect(starting(lines, 'fail board ')).toEqual(['fail board project 1: Phase option Doing not found']);
    expect(after(lines, 'board')).toBe(fixLine);
    expect(failed).toBe(true);
    expect(fixture.fixedGaps).toEqual([]);
    expect(fixture.writeFlags).not.toContain(true);
  });

  it('prints a fail line and a fix line for a missing field', () => {
    const { lines } = setup({ gaps: [missingField] }).run(undefined);
    expect(starting(lines, 'fail board ')).toEqual(['fail board project 2: field Phase not found']);
    expect(after(lines, 'board')).toBe(fixLine);
  });

  it('prints one fail line for each gap', () => {
    const { lines } = setup({ gaps: [missingOption, missingField] }).run(undefined);
    expect(starting(lines, 'fail board ')).toHaveLength(2);
    expect(starting(lines, 'fix ')).toEqual([fixLine]);
  });

  it('prints no fix line for a field that is not single select', () => {
    const { lines } = setup({ gaps: [notSingleSelect] }).run(undefined);
    expect(starting(lines, 'fail board ')).toEqual(['fail board project 3: field Phase is not a single select field']);
    expect(starting(lines, 'fix ')).toEqual([]);
  });

  it('prints no fix line when one gap of several cannot be fixed', () => {
    const { lines } = setup({ gaps: [missingOption, notSingleSelect] }).run(undefined);
    expect(starting(lines, 'fail board ')).toHaveLength(2);
    expect(starting(lines, 'fix ')).toEqual([]);
  });

  it('prints no fix line for a missing field when the in-progress name holds a comma', () => {
    const fixture = setup({ projectFile: { ...project, board: { statusField: 'Phase', inProgress: 'Doing, now' } }, gaps: [missingField] });
    const { lines } = fixture.run(undefined);
    expect(starting(lines, 'fail board ')).toHaveLength(1);
    expect(starting(lines, 'fix ')).toEqual([]);
    expect(fixture.run('board').failed).toBe(true);
    expect(fixture.fixedGaps).toEqual([]);
  });

  it('keeps the fix line for a missing option when the in-progress name holds a comma', () => {
    const { lines } = setup({ projectFile: { ...project, board: { statusField: 'Phase', inProgress: 'Doing, now' } }, gaps: [missingOption] }).run(
      undefined,
    );
    expect(starting(lines, 'fix ')).toEqual([fixLine]);
  });

  it('prints the message and no fix line when no open project is linked', () => {
    const { lines } = setup({ gapsError: 'no open project linked to acme/widgets' }).run(undefined);
    expect(lines).toContain('fail board no open project linked to acme/widgets');
    expect(starting(lines, 'fix ')).toEqual([]);
  });

  it('fixes each gap with --fix board through a writing adapter and checks again', () => {
    const fixture = setup({ gaps: [missingOption, missingField] });
    const result = fixture.run('board');
    expect(fixture.writeFlags).toEqual([true]);
    expect(fixture.fixedGaps).toEqual([missingOption, missingField]);
    expect(result).toEqual({ lines: ['ok board'], failed: false });
  });

  it('prints ok and writes nothing for --fix board without a gap', () => {
    const fixture = setup();
    expect(fixture.run('board')).toEqual({ lines: ['ok board'], failed: false });
    expect(fixture.fixedGaps).toEqual([]);
    expect(fixture.writes).toEqual([]);
  });

  it('adds the missing option through the github tracker and finds the board whole on the second read', () => {
    let added = false;
    /** @type {string[]} */
    const written = [];
    const options = () => [
      { id: 'o_todo', name: 'Todo', color: 'GREEN', description: '' },
      ...(added ? [{ id: 'o_doing', name: 'Doing', color: 'GRAY', description: '' }] : []),
    ];
    const remotes = /** @type {Record<string, string>} */ ({
      'git remote': 'origin\n',
      'git remote get-url origin': 'git@github-personal:acme/widgets.git\n',
    });
    const exec = {
      read: (/** @type {string[]} */ command) => {
        const remote = remotes[command.join(' ')];
        if (remote !== undefined) return remote;
        if (command.join(' ') === 'gh repo view acme/widgets --json nameWithOwner,owner,projectsV2') {
          return JSON.stringify({ nameWithOwner: 'acme/widgets', owner: { login: 'acme' }, projectsV2: { Nodes: [{ number: 1, closed: false }] } });
        }
        if (command.join(' ') === 'gh project field-list 1 --owner acme --format json --limit 1000') {
          return JSON.stringify({ fields: [{ id: 'F_phase', name: 'Phase', options: options().map(({ id, name }) => ({ id, name })) }] });
        }
        if (command.slice(0, 3).join(' ') === 'gh api graphql' && command.includes('id=F_phase')) {
          return JSON.stringify({ data: { node: { options: options() } } });
        }
        throw new Error(`unexpected read: ${command.join(' ')}`);
      },
      write: (/** @type {string[]} */ command) => {
        written.push(command.join(' '));
        added = true;
        return '';
      },
    };
    const fixture = setup({ trackerOf: () => createGithubTracker(exec, project.board, 'origin/trunk') });
    expect(fixture.run(undefined).lines).toContain('fail board project 1: Phase option Doing not found');
    expect(written).toEqual([]);
    expect(fixture.run('board')).toEqual({ lines: ['ok board'], failed: false });
    expect(written).toHaveLength(1);
    expect(written[0]).toContain('updateProjectV2Field');
    expect(written[0]).toContain('{ id: "o_todo", name: "Todo", color: GREEN, description: "" }, { name: "Doing", color: GRAY, description: "" }');
  });
});

describe('doctor commands', () => {
  const chained = 'npm run lint:all && npm run unit && npm run build -w pkg';

  it('looks up a script after a workspace flag in the workspace package.json', () => {
    const fixture = setup({ projectFile: { ...project, gateCommand: chained } });
    writeJson(join(fixture.root, 'package.json'), { scripts: { 'lint:all': 'true', unit: 'true', verify: 'true' } });
    writeJson(join(fixture.root, 'pkg', 'package.json'), { scripts: { build: 'true' } });
    expect(fixture.run(undefined).lines).toContain('ok commands');
  });

  it('fails when the workspace script is only in the root package.json', () => {
    const fixture = setup({ projectFile: { ...project, gateCommand: chained } });
    writeJson(join(fixture.root, 'package.json'), { scripts: { 'lint:all': 'true', unit: 'true', verify: 'true', build: 'true' } });
    writeJson(join(fixture.root, 'pkg', 'package.json'), { scripts: {} });
    const failures = starting(fixture.run(undefined).lines, 'fail commands ');
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain(join(fixture.root, 'pkg', 'package.json'));
  });

  it('never takes the value word of a workspace flag for the script', () => {
    for (const gateCommand of ['npm run -w pkg build', 'npm run --workspace pkg build', 'npm run --workspace=pkg build']) {
      const fixture = setup({ projectFile: { ...project, gateCommand } });
      writeJson(join(fixture.root, 'pkg', 'package.json'), { scripts: { build: 'true' } });
      expect(fixture.run(undefined).lines).toContain('ok commands');
    }
  });

  it('names the missing file of a workspace given by name', () => {
    const fixture = setup({ projectFile: { ...project, gateCommand: 'npm run build -w named-pkg' } });
    const failures = starting(fixture.run(undefined).lines, 'fail commands ');
    expect(failures).toEqual([expect.stringContaining(join(fixture.root, 'named-pkg', 'package.json'))]);
  });

  it('fails a missing script that follows a single ampersand', () => {
    const fixture = setup({ projectFile: { ...project, gateCommand: 'npm run gate-all & npm run absent' } });
    const failures = starting(fixture.run(undefined).lines, 'fail commands ');
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain('gateCommand');
    expect(failures[0]).toContain('absent');
  });

  it('names the script after an ampersand with no spaces', () => {
    const fixture = setup({ projectFile: { ...project, gateCommand: 'npm run gate-all&npm run absent' } });
    const failures = starting(fixture.run(undefined).lines, 'fail commands ');
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain('absent');
    expect(failures[0]).not.toContain('gate-all&npm');
  });

  it('keeps a redirection ampersand inside its segment', () => {
    const fixture = setup({ projectFile: { ...project, gateCommand: 'npm run build 2>&1 -w pkg' } });
    writeJson(join(fixture.root, 'pkg', 'package.json'), { scripts: { build: 'true' } });
    expect(fixture.run(undefined).lines).toContain('ok commands');
  });

  it('fails a command that sh -n rejects with one line', () => {
    const failures = starting(setup({ projectFile: { ...project, worktreeSetup: 'if then fi' } }).run(undefined).lines, 'fail commands ');
    expect(failures).toEqual(['fail commands worktreeSetup fails sh -n']);
  });
});

describe('doctor skills', () => {
  it('passes a project skill and a plugin skill', () => {
    expect(setup({ projectFile: { ...project, startCommand: '/plug:wrap', questionSkill: '/ask now' } }).run(undefined).lines).toContain('ok skills');
  });

  it('passes a skill that exists only in the user skills folder', () => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'flow-doctor-user-')));
    writeSkill(join(home, '.claude', 'skills', 'only-user'));
    expect(setup({ projectFile: { ...project, questionSkill: 'only-user' }, home }).run(undefined).lines).toContain('ok skills');
  });

  it('fails a user skill when no home folder is set', () => {
    const { lines } = setup({ projectFile: { ...project, questionSkill: 'only-user' } }).run(undefined);
    expect(starting(lines, 'fail skills ')).toEqual([expect.stringContaining('questionSkill')]);
  });

  it('fails a missing skill with its key', () => {
    const { lines } = setup({ projectFile: { ...project, commitSkill: 'absent', startCommand: '/plug:absent' } }).run(undefined);
    expect(starting(lines, 'fail skills ')).toEqual([expect.stringContaining('startCommand'), expect.stringContaining('commitSkill')]);
  });

  it('fails a plugin skill of an unknown plugin', () => {
    const { lines } = setup({ projectFile: { ...project, startCommand: '/other:begin' } }).run(undefined);
    expect(starting(lines, 'fail skills ')).toEqual([expect.stringContaining('startCommand')]);
  });
});

describe('doctor runner, tracker and sessions', () => {
  it('passes the print runner with no command run', () => {
    const fixture = setup({ projectFile: { ...project, adapters: { runner: 'print' } } });
    expect(fixture.run(undefined).lines).toContain('ok runner');
    expect(fixture.reads.filter((command) => /^(hc|herdr-app|tmux) /.test(command))).toEqual([]);
  });

  it('fails the herdr runner when hc is missing', () => {
    const { 'hc --version': _hc, ...rest } = answers;
    const { lines } = setup({ answers: rest }).run(undefined);
    expect(starting(lines, 'fail runner ')).toEqual([expect.stringContaining('hc --version')]);
  });

  it('prints the message of a tracker that cannot read the repository', () => {
    expect(setup({ repositoryError: 'gh: not logged in' }).run(undefined).lines).toContain('fail tracker gh: not logged in');
  });

  it('fails the sessions check when the list lacks the own session', () => {
    const list = JSON.stringify([{ pid: 1, cwd: '/work', sessionId: 'other-2', status: 'busy' }]);
    const { lines } = setup({ answers: { ...answers, 'claude agents --json': list } }).run(undefined);
    expect(lines).toContain(`fail sessions ${SANDBOX_CAUSE}`);
  });

  it('fails the sessions check when the list cannot be read', () => {
    const { 'claude agents --json': _list, ...rest } = answers;
    expect(setup({ answers: rest }).run(undefined).lines).toContain(`fail sessions ${SANDBOX_CAUSE}`);
  });

  it('passes the sessions check without a session id when the list parses', () => {
    expect(setup({ sessionId: '' }).run(undefined).lines).toContain('ok sessions');
  });
});
