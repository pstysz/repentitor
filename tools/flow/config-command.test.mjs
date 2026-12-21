import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SCHEMA } from './config.mjs';
import { baseRemote } from './config-command.mjs';
import { cli } from './flow.mjs';

const project = {
  labels: { parked: 'paused', question: 'asks', priority: 'urgent' },
  board: { statusField: 'Phase', inProgress: 'Doing' },
  baseRef: 'trunk',
  worktreeSetup: 'make setup',
  orderCommand: 'make order',
  milestoneCommand: 'make milestone',
  gateCommand: 'make gate',
  installCommand: 'make install',
  mainCheckCommand: 'make check',
  lockfile: 'deps.lock',
  planDir: '.plans',
  questionSkill: 'ask',
  commitSkill: 'commit',
  flowDir: 'lib/flow',
};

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
 * @param {unknown} value
 * @returns {string}
 */
function formatted(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

/**
 * @param {Record<string, unknown>} [projectFile]
 */
function setup(projectFile = project) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'flow-config-')));
  const read = (/** @type {string[]} */ words) =>
    execFileSync(/** @type {string} */ (words[0]), words.slice(1), { cwd: root, env: gitEnv, encoding: 'utf8' }).trim();
  read(['git', 'init', '--quiet', '-b', 'trunk']);
  const projectPath = join(root, 'flow.config.json');
  writeJson(projectPath, projectFile);
  const configHome = realpathSync(mkdtempSync(join(tmpdir(), 'flow-config-home-')));
  const env = { XDG_CONFIG_HOME: configHome };
  const flow = (/** @type {string[]} */ ...args) => cli(['config', ...args, '--root', root], env, read);
  return { read, flow, projectPath, userPath: join(configHome, 'flow', 'config.json'), localPath: join(root, '.git', 'flow', 'config.json') };
}

describe('baseRemote', () => {
  it('returns the remote that prefixes the baseRef', () => {
    const { read } = setup();
    read(['git', 'remote', 'add', 'upstream', 'https://example.com/a.git']);
    expect(baseRemote(read, 'upstream/trunk')).toBe('upstream');
  });

  it('returns undefined when no remote prefixes the baseRef', () => {
    const { read } = setup();
    read(['git', 'remote', 'add', 'upstream', 'https://example.com/a.git']);
    expect(baseRemote(read, 'trunk')).toBeUndefined();
    expect(baseRemote(read, 'other/trunk')).toBeUndefined();
  });

  it('returns undefined when the repository has no remote', () => {
    const { read } = setup();
    expect(baseRemote(read, 'upstream/trunk')).toBeUndefined();
  });
});

describe('config show', () => {
  it('gives the layer of each key across all four layers', () => {
    const { flow, projectPath, userPath, localPath } = setup({ ...project, stallMinutes: 20 });
    writeJson(userPath, { slotCap: 3 });
    writeJson(localPath, { idleWakeMinutes: 4 });
    const shown = JSON.parse(flow('show', '--json'));
    expect(shown.files).toEqual({
      project: { path: projectPath, exists: true },
      user: { path: userPath, exists: true },
      local: { path: localPath, exists: true },
    });
    expect(shown.keys.map((/** @type {{ key: string }} */ { key }) => key)).toEqual(SCHEMA.map(({ key }) => key));
    expect(Object.fromEntries(shown.keys.map((/** @type {{ key: string, layer: string }} */ { key, layer }) => [key, layer]))).toMatchObject({
      stallMinutes: 'project',
      baseRef: 'project',
      slotCap: 'user',
      idleWakeMinutes: 'local',
      maxTurns: 'defaults',
      activeGroups: 'defaults',
      'herdr.spaceLabel': null,
    });
    expect(shown.keys[0]).toEqual({
      key: 'slotCap',
      value: 3,
      layer: 'user',
      scope: 'user',
      default: 5,
      description: 'Most workers that run at once',
    });
    expect(shown.keys.find((/** @type {{ key: string }} */ { key }) => key === 'baseRef').default).toBeNull();
    expect(shown.values).toMatchObject({ slotCap: 3, activeGroups: 3, stallMinutes: 20, idleWakeMinutes: 4, baseRef: 'trunk' });
  });

  it('lists ownerWaitMinutes with its default of 20', () => {
    const { flow } = setup();
    const shown = JSON.parse(flow('show', '--json'));
    expect(shown.keys.find((/** @type {{ key: string }} */ { key }) => key === 'ownerWaitMinutes')).toEqual({
      key: 'ownerWaitMinutes',
      value: 20,
      layer: 'defaults',
      scope: 'user',
      default: 20,
      description: 'Minutes a worker waits on the owner before it gives its slot back',
    });
  });

  it('reports a missing user and local file', () => {
    const { flow, userPath, localPath } = setup();
    const { files } = JSON.parse(flow('show', '--json'));
    expect(files.user).toEqual({ path: userPath, exists: false });
    expect(files.local).toEqual({ path: localPath, exists: false });
  });

  it('prints one line per key with its value, layer, scope and description', () => {
    const { flow, userPath } = setup();
    writeJson(userPath, { slotCap: 3 });
    const lines = flow('show').split('\n');
    expect(lines).toHaveLength(SCHEMA.length);
    expect(lines).toContain('slotCap 3 user user Most workers that run at once');
    expect(lines).toContain('baseRef "trunk" project project Ref that branches start from and merge into');
    expect(lines).toContain('herdr.spaceLabel null - user Label of the Herdr space, required with the herdr runner');
  });

  it('fails with the load errors', () => {
    const { flow, userPath } = setup();
    writeJson(userPath, { slotCap: 0 });
    expect(() => flow('show')).toThrow(`${userPath}: slotCap must be an integer of at least 1`);
  });
});

describe('config set', () => {
  it('writes a new user file and keeps the key order', () => {
    const { flow, userPath } = setup();
    expect(flow('set', 'slotCap', '4', '--user')).toBe(`slotCap set to 4 in ${userPath}`);
    writeFileSync(userPath, JSON.stringify({ slotCap: 4, other: true }));
    flow('set', 'cost.timeZone', 'Europe/Berlin', '--user');
    flow('set', 'slotCap', '2', '--user');
    expect(readFileSync(userPath, 'utf8')).toBe(formatted({ slotCap: 2, other: true, cost: { timeZone: 'Europe/Berlin' } }));
  });

  it.each(['0', 'abc', '2.5'])('refuses the invalid value %s and leaves the file byte-equal', (value) => {
    const { flow, userPath } = setup();
    const text = '{ "slotCap":   3 }';
    mkdirSync(dirname(userPath), { recursive: true });
    writeFileSync(userPath, text);
    expect(() => flow('set', 'slotCap', value, '--user')).toThrow(`${userPath}: slotCap must be an integer of at least 1`);
    expect(readFileSync(userPath, 'utf8')).toBe(text);
  });

  it('refuses an activeGroups value above the slotCap of another layer', () => {
    const { flow, userPath, localPath } = setup();
    writeJson(userPath, { slotCap: 3 });
    expect(() => flow('set', 'activeGroups', '4', '--local')).toThrow('activeGroups 4 from local must not exceed slotCap 3 from user');
    expect(existsSync(localPath)).toBe(false);
  });

  it.each(['--user', '--local'])('refuses a project-scope key with %s and names --project', (flag) => {
    const { flow, userPath, localPath } = setup();
    expect(() => flow('set', 'baseRef', 'trunk', flag)).toThrow('baseRef has project scope: use flow config set --project');
    expect(existsSync(userPath) || existsSync(localPath)).toBe(false);
  });

  it('refuses a cost key in the local file', () => {
    const { flow, localPath } = setup();
    expect(() => flow('set', 'cost.dayLimit', '3', '--local')).toThrow('cost.dayLimit must not be set in the local file: use flow config set --user');
    expect(existsSync(localPath)).toBe(false);
  });

  it('refuses an unknown key', () => {
    const { flow } = setup();
    expect(() => flow('set', 'slotcap', '3', '--user')).toThrow('unknown key slotcap');
  });

  it.each([[[]], [['--user', '--local']]])('requires exactly one layer flag, given %j', (flags) => {
    const { flow } = setup();
    expect(() => flow('set', 'slotCap', '3', ...flags)).toThrow('usage:');
  });

  it('refuses to overwrite a file that does not parse', () => {
    const { flow, userPath } = setup();
    mkdirSync(dirname(userPath), { recursive: true });
    writeFileSync(userPath, '{ slotCap');
    expect(() => flow('set', 'slotCap', '3', '--user')).toThrow(`${userPath}: `);
    expect(readFileSync(userPath, 'utf8')).toBe('{ slotCap');
  });

  it('lets a broken user file be fixed', () => {
    const { flow, userPath } = setup();
    writeJson(userPath, { slotCap: 0 });
    flow('set', 'slotCap', '2', '--user');
    expect(readFileSync(userPath, 'utf8')).toBe(formatted({ slotCap: 2 }));
  });

  it('refuses an invalid value over a value that is already invalid', () => {
    const { flow, userPath } = setup();
    writeJson(userPath, { slotCap: 0 });
    expect(() => flow('set', 'slotCap', 'abc', '--user')).toThrow(`${userPath}: slotCap must be an integer of at least 1`);
    expect(readFileSync(userPath, 'utf8')).toBe(JSON.stringify({ slotCap: 0 }));
  });

  it('runs while the project file fails to load', () => {
    const { baseRef, ...rest } = project;
    const { flow, userPath } = setup(rest);
    expect(() => flow('show')).toThrow('baseRef is required');
    flow('set', 'slotCap', '2', '--user');
    expect(readFileSync(userPath, 'utf8')).toBe(formatted({ slotCap: 2 }));
  });

  it.each(['trunk', 'upstream/trunk'])('writes --project only off the branch of baseRef %s', (baseRef) => {
    const { flow, read, projectPath } = setup({ ...project, baseRef });
    read(['git', 'remote', 'add', 'upstream', 'https://example.com/a.git']);
    const before = readFileSync(projectPath, 'utf8');
    expect(() => flow('set', 'maxTurns', '50', '--project')).toThrow(`--project refused on trunk, the branch of baseRef ${baseRef}`);
    expect(readFileSync(projectPath, 'utf8')).toBe(before);
    read(['git', 'symbolic-ref', 'HEAD', 'refs/heads/feature']);
    expect(flow('set', 'maxTurns', '50', '--project')).toBe('flow.config.json changed: the change needs a PR');
    expect(readFileSync(projectPath, 'utf8')).toBe(formatted({ ...project, baseRef, maxTurns: 50 }));
  });

  it('keeps a remote-like baseRef when no such remote exists', () => {
    const { flow, read } = setup({ ...project, baseRef: 'upstream/trunk' });
    read(['git', 'symbolic-ref', 'HEAD', 'refs/heads/upstream/trunk']);
    expect(() => flow('set', 'maxTurns', '50', '--project')).toThrow('--project refused on upstream/trunk');
  });

  it('writes --project to the file of the current checkout, not the --config file', () => {
    const { flow, read, projectPath } = setup();
    const other = join(realpathSync(mkdtempSync(join(tmpdir(), 'flow-config-other-'))), 'other.json');
    writeJson(other, { ...project, maxTurns: 7 });
    const text = readFileSync(other, 'utf8');
    read(['git', 'symbolic-ref', 'HEAD', 'refs/heads/feature']);
    flow('set', 'maxTurns', '50', '--project', '--config', other);
    expect(readFileSync(projectPath, 'utf8')).toBe(formatted({ ...project, maxTurns: 50 }));
    expect(readFileSync(other, 'utf8')).toBe(text);
  });

  it('writes labelCaps as an object with --project', () => {
    const { flow, read, projectPath } = setup();
    read(['git', 'symbolic-ref', 'HEAD', 'refs/heads/feature']);
    expect(flow('set', 'labelCaps', '{"a":2}', '--project')).toBe('flow.config.json changed: the change needs a PR');
    expect(readFileSync(projectPath, 'utf8')).toBe(formatted({ ...project, labelCaps: { a: 2 } }));
    const line = flow('show')
      .split('\n')
      .find((text) => text.startsWith('labelCaps '));
    expect(line).toBe('labelCaps {"a":2} project project Most slots that the issues of a tracker label hold at once, per label');
  });

  it('refuses a labelCaps value that is not JSON and leaves the file unchanged', () => {
    const { flow, read, projectPath } = setup();
    read(['git', 'symbolic-ref', 'HEAD', 'refs/heads/feature']);
    const before = readFileSync(projectPath, 'utf8');
    expect(() => flow('set', 'labelCaps', 'a=2', '--project')).toThrow('labelCaps must be a JSON object');
    expect(readFileSync(projectPath, 'utf8')).toBe(before);
  });

  it('refuses --user without a user config path', () => {
    const { read } = setup();
    expect(() => cli(['config', 'set', 'slotCap', '3', '--user'], {}, read)).toThrow('no user config path: set XDG_CONFIG_HOME or HOME');
  });

  it('refuses a file that holds no JSON object', () => {
    const { flow, userPath } = setup();
    writeJson(userPath, [1]);
    expect(() => flow('set', 'slotCap', '3', '--user')).toThrow(`${userPath}: must hold a JSON object`);
  });

  it('validates --project with the file of the current checkout as the project layer', () => {
    const { flow, read } = setup();
    read(['git', 'symbolic-ref', 'HEAD', 'refs/heads/feature']);
    expect(() => flow('set', 'planDir', '/abs', '--project')).toThrow('flow.config.json: planDir must be a non-empty relative path');
  });
});

describe('config unset', () => {
  it('removes a user file left empty', () => {
    const { flow, userPath } = setup();
    writeJson(userPath, { slotCap: 3 });
    expect(flow('unset', 'slotCap', '--user')).toBe(`slotCap removed from ${userPath}`);
    expect(existsSync(userPath)).toBe(false);
  });

  it('removes an object left empty and keeps the other keys', () => {
    const { flow, userPath } = setup();
    writeJson(userPath, { slotCap: 3, cost: { dayLimit: 2 }, other: 1 });
    flow('unset', 'cost.dayLimit', '--user');
    expect(readFileSync(userPath, 'utf8')).toBe(formatted({ slotCap: 3, other: 1 }));
  });

  it('removes a project-scope key from the user file', () => {
    const { flow, userPath } = setup();
    writeJson(userPath, { baseRef: 'trunk' });
    flow('unset', 'baseRef', '--user');
    expect(existsSync(userPath)).toBe(false);
  });

  it.each([
    [{ cost: { foo: 1 } }, 'cost.foo'],
    [{ cost: 3 }, 'cost'],
  ])('removes the key outside the schema of %j from the local file', (local, key) => {
    const { flow, localPath } = setup();
    writeJson(localPath, local);
    expect(() => flow('show')).toThrow('must not be set in the local file');
    flow('unset', key, '--local');
    expect(existsSync(localPath)).toBe(false);
  });

  it('refuses an unset that adds an error', () => {
    const { flow, userPath, localPath } = setup();
    writeJson(userPath, { slotCap: 3, activeGroups: 2 });
    writeJson(localPath, { activeGroups: 3 });
    expect(() => flow('unset', 'slotCap', '--user')).not.toThrow();
    writeJson(userPath, { slotCap: 2 });
    writeJson(localPath, { slotCap: 6, activeGroups: 4 });
    expect(() => flow('unset', 'slotCap', '--local')).toThrow('activeGroups 4 from local must not exceed slotCap 2 from user');
    expect(readFileSync(localPath, 'utf8')).toBe(JSON.stringify({ slotCap: 6, activeGroups: 4 }));
  });

  it('refuses --project on the branch of baseRef', () => {
    const { flow } = setup({ ...project, maxTurns: 50 });
    expect(() => flow('unset', 'maxTurns', '--project')).toThrow('--project refused on trunk');
  });

  it('reports a key that is not set', () => {
    const { flow, userPath } = setup();
    expect(flow('unset', 'slotCap', '--user')).toBe(`slotCap is not set in ${userPath}`);
    expect(existsSync(userPath)).toBe(false);
  });
});

describe('config', () => {
  it('prints the usage and every key with its type, default, range, scope and description', () => {
    const { flow, userPath } = setup();
    writeJson(userPath, { slotCap: 0 });
    const lines = flow().split('\n');
    expect(lines[0]).toMatch(/^usage: .* config show \[--json\]/);
    expect(lines.slice(1)).toHaveLength(SCHEMA.length);
    expect(lines).toContain('slotCap integer 5 >=1 user Most workers that run at once');
    expect(lines).toContain('activeGroups integer slotCap >=1 user Most issue groups that hold a turn at once');
    expect(lines).toContain('idleWakeMinutes integer 8 1..9 user Minutes before an idle orchestrator watch wakes, below the 10-minute Bash timeout');
    expect(lines).toContain('adapters.runner herdr|tmux|print "print" - user Terminal runner that starts the sessions');
    expect(lines).toContain('herdr.spaceLabel string - - user Label of the Herdr space, required with the herdr runner');
    expect(lines).toContain('baseRef string required - project Ref that branches start from and merge into');
    expect(lines).toContain('labelCaps labelMap - >=0 project Most slots that the issues of a tracker label hold at once, per label');
  });

  it('names config in the usage of the CLI', () => {
    const { read } = setup();
    expect(() => cli(['nope'], {}, read)).toThrow(/\| config show \[--json\] \| config set <key> <value>/);
  });
});
