import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  cliOptions,
  configErrors,
  defaultValues,
  inspectConfig,
  layerPaths,
  loadLayers,
  parseConfig,
  projectStrings,
  readLayers,
  resolveConfig,
  SCHEMA,
  unknownKeys,
  userConfigPath,
  workerArgs,
} from './config.mjs';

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

const newKeys = ['installCommand', 'mainCheckCommand', 'lockfile', 'planDir', 'questionSkill', 'commitSkill', 'flowDir'];

const projectValues = [
  'paused',
  'asks',
  'urgent',
  'Phase',
  'Doing',
  'trunk',
  'make setup',
  'make order',
  'make milestone',
  'make gate',
  'make install',
  'make check',
  'deps.lock',
  '.plans',
  'ask',
  'commit',
  'lib/flow',
];

/**
 * @param {unknown} value
 * @param {string} [prefix]
 * @returns {string[]}
 */
function leafPaths(value, prefix = '') {
  if (typeof value !== 'object' || value === null) return [prefix];
  return Object.entries(value).flatMap(([key, child]) => leafPaths(child, prefix === '' ? key : `${prefix}.${key}`));
}

/**
 * @param {Record<string, any>} source
 * @param {string} path
 * @returns {Record<string, any>}
 */
function without(source, path) {
  const copy = structuredClone(source);
  const keys = path.split('.');
  const last = /** @type {string} */ (keys.pop());
  const holder = keys.reduce((node, key) => node[key], copy);
  delete holder[last];
  return copy;
}

/**
 * @param {{ project?: unknown, user?: unknown, local?: unknown }} files
 * @returns {{ name: 'project' | 'user' | 'local', path: string, raw: string | undefined }[]}
 */
function layers({ project: projectFile = project, user, local }) {
  return [
    { name: 'project', path: 'project.json', raw: JSON.stringify(projectFile) },
    { name: 'user', path: 'user.json', raw: user === undefined ? undefined : JSON.stringify(user) },
    { name: 'local', path: 'local.json', raw: local === undefined ? undefined : JSON.stringify(local) },
  ];
}

describe('SCHEMA', () => {
  it('lists the keys in the order of the spec table', () => {
    expect(SCHEMA.map((entry) => entry.key)).toEqual([
      'slotCap',
      'activeGroups',
      'stallMinutes',
      'ownerWaitMinutes',
      'idleWakeMinutes',
      'orchestratorWindow',
      'loginWarnHours',
      'cost.runLimit',
      'cost.dayLimit',
      'cost.timeZone',
      'adapters.runner',
      'herdr.spaceLabel',
      'stateDir',
      'maxTurns',
      'startCommand',
      'workerModel',
      'cost.ledgers',
      'adapters.tracker',
      'adapters.sessions',
      'agents.implementer',
      'agents.reviewer',
      'agents.planJudge',
      'labels.parked',
      'labels.question',
      'labels.priority',
      'labels.planning',
      'labels.ownerSteps',
      'labelCaps',
      'trustedBotId',
      'board.statusField',
      'board.inProgress',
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
      'ownerQueue.pullRequestHours',
      'ownerQueue.digestHour',
      'ownerQueue.deployWorkflow',
    ]);
  });

  it('gives every key a scope and a one-line description', () => {
    for (const entry of SCHEMA) {
      expect(['project', 'user']).toContain(entry.scope);
      expect(entry.description).toMatch(/^[^\n]+$/);
    }
  });

  it('keeps each label description within the 100 characters of the tracker limit', () => {
    const labels = SCHEMA.filter((entry) => entry.key.startsWith('labels.'));
    expect(labels.map((entry) => entry.key)).toEqual(['labels.parked', 'labels.question', 'labels.priority', 'labels.planning', 'labels.ownerSteps']);
    for (const entry of labels) expect(entry.description.length).toBeLessThanOrEqual(100);
  });

  it('rejects a file without labels.parked', () => {
    expect(() => parseConfig(JSON.stringify(without(project, 'labels.parked')), 'fixture.json')).toThrow('fixture.json: labels.parked is required');
  });

  it('gives user scope to the capacity, wait, spend and runner keys only', () => {
    expect(SCHEMA.filter((entry) => entry.scope === 'user').map((entry) => entry.key)).toEqual([
      'slotCap',
      'activeGroups',
      'stallMinutes',
      'ownerWaitMinutes',
      'idleWakeMinutes',
      'orchestratorWindow',
      'loginWarnHours',
      'cost.runLimit',
      'cost.dayLimit',
      'cost.timeZone',
      'adapters.runner',
      'herdr.spaceLabel',
      'ownerQueue.pullRequestHours',
      'ownerQueue.digestHour',
    ]);
  });
});

describe('defaultValues', () => {
  it('nests the schema defaults and derives activeGroups from slotCap', () => {
    expect(defaultValues()).toEqual({
      slotCap: 5,
      activeGroups: 5,
      stallMinutes: 30,
      ownerWaitMinutes: 20,
      idleWakeMinutes: 8,
      orchestratorWindow: 150000,
      loginWarnHours: 24,
      cost: { runLimit: 1, dayLimit: 10, timeZone: 'UTC', ledgers: 'ledgers' },
      adapters: { runner: 'print', tracker: 'github', sessions: 'claude-agents' },
      stateDir: 'flow',
      maxTurns: 200,
      startCommand: '/flow:start-issue',
      agents: { implementer: 'implementer', reviewer: 'reviewer', planJudge: 'judge' },
      ownerQueue: { pullRequestHours: 24, digestHour: 9 },
    });
  });
});

describe('resolveConfig', () => {
  it('lets the user file beat the project file and the local file beat both', () => {
    const { config, sources } = resolveConfig(
      layers({
        project: { ...project, slotCap: 3, stallMinutes: 40, loginWarnHours: 12 },
        user: { slotCap: 4, stallMinutes: 50 },
        local: { slotCap: 2 },
      }),
    );
    expect(config).toMatchObject({ slotCap: 2, stallMinutes: 50, loginWarnHours: 12, idleWakeMinutes: 8 });
    expect(sources).toMatchObject({ slotCap: 'local', stallMinutes: 'user', loginWarnHours: 'project', idleWakeMinutes: 'defaults' });
  });

  it('lets a user file value of ownerWaitMinutes win over the default', () => {
    expect(resolveConfig(layers({})).config.ownerWaitMinutes).toBe(20);
    const { config, sources } = resolveConfig(layers({ user: { ownerWaitMinutes: 45 } }));
    expect(config.ownerWaitMinutes).toBe(45);
    expect(sources.ownerWaitMinutes).toBe('user');
  });

  it('merges a group per leaf across layers', () => {
    const { config, sources } = resolveConfig(
      layers({ project: { ...project, cost: { dayLimit: 20 } }, user: { cost: { runLimit: 2 }, adapters: { runner: 'tmux' } } }),
    );
    expect(config.cost).toEqual({ runLimit: 2, dayLimit: 20, timeZone: 'UTC', ledgers: 'ledgers' });
    expect(config.adapters).toEqual({ runner: 'tmux', tracker: 'github', sessions: 'claude-agents' });
    expect(sources).toMatchObject({ 'cost.runLimit': 'user', 'cost.dayLimit': 'project', 'cost.timeZone': 'defaults' });
  });

  it('names the layer of each project key and of a derived activeGroups', () => {
    const { sources } = resolveConfig(layers({ user: { slotCap: 4 } }));
    expect(sources).toMatchObject({ baseRef: 'project', 'labels.parked': 'project', activeGroups: 'defaults' });
    expect(resolveConfig(layers({ user: { slotCap: 4 } })).config.activeGroups).toBe(4);
  });

  it('holds only schema keys', () => {
    const { config } = resolveConfig(layers({ project: { ...project, emulatorPortStep: 10, cost: { foo: 1 } } }));
    expect(config).not.toHaveProperty('emulatorPortStep');
    expect(config.cost).not.toHaveProperty('foo');
  });

  it('throws every error joined by a newline', () => {
    expect(() => resolveConfig(layers({ project: { ...project, slotCap: 0, maxTurns: 0 } }))).toThrow(
      'project.json: slotCap must be an integer of at least 1\nproject.json: maxTurns must be an integer of at least 1',
    );
  });
});

describe('configErrors', () => {
  it('returns no error for a valid set of layers', () => {
    expect(configErrors(layers({ user: { slotCap: 4 }, local: { activeGroups: 2 } }))).toEqual([]);
  });

  it('returns two errors for a config with two faults', () => {
    expect(configErrors(layers({ project: without(project, 'baseRef'), user: { stallMinutes: 0 } }))).toEqual([
      'user.json: stallMinutes must be an integer of at least 1',
      'project.json: baseRef is required',
    ]);
  });

  it.each([
    ['user', 'user.json'],
    ['local', 'local.json'],
  ])('rejects a project-scope key in the %s file', (name, file) => {
    expect(configErrors(layers({ [name]: { labels: { question: 'x' } } }))).toEqual([
      `${file}: labels.question has project scope: use flow config set --project`,
    ]);
  });

  it('rejects cost.runLimit in the local file', () => {
    expect(configErrors(layers({ local: { cost: { runLimit: 2 } } }))).toEqual([
      'local.json: cost.runLimit must not be set in the local file: use flow config set --user',
    ]);
  });

  it('rejects a cost key outside the schema in the local file', () => {
    expect(configErrors(layers({ local: { cost: { foo: 1 } } }))).toEqual([
      'local.json: cost.foo must not be set in the local file: use flow config set --user',
    ]);
  });

  it('rejects a cost value that is not an object in the local file', () => {
    expect(configErrors(layers({ local: { cost: 3 } }))).toEqual(['local.json: cost must not be set in the local file: use flow config set --user']);
  });

  it('loads a cost key outside the schema in the project file', () => {
    expect(configErrors(layers({ project: { ...project, cost: { foo: 1 } } }))).toEqual([]);
  });

  it('accepts a cost key in the user file', () => {
    expect(resolveConfig(layers({ user: { cost: { dayLimit: 3 } } })).config.cost.dayLimit).toBe(3);
  });

  it('ignores a key outside the schema at any depth', () => {
    expect(
      configErrors(layers({ project: { ...project, extra: 1, labels: { ...project.labels, other: 'x' } }, user: { extra: { deep: 1 } } })),
    ).toEqual([]);
  });

  it('names both layers when activeGroups exceeds slotCap across layers', () => {
    expect(configErrors(layers({ user: { slotCap: 3 }, local: { activeGroups: 4 } }))).toEqual([
      'activeGroups 4 from local must not exceed slotCap 3 from user',
    ]);
  });

  it('names the defaults layer of slotCap', () => {
    expect(configErrors(layers({ user: { activeGroups: 6 } }))).toEqual(['activeGroups 6 from user must not exceed slotCap 5 from defaults']);
  });

  it('skips the activeGroups rule when a leaf it reads failed', () => {
    expect(configErrors(layers({ user: { slotCap: 'x', activeGroups: 4 } }))).toEqual(['user.json: slotCap must be an integer of at least 1']);
  });

  it('rejects the herdr runner without herdr.spaceLabel and names the runner layer', () => {
    expect(configErrors(layers({ user: { adapters: { runner: 'herdr' } } }))).toEqual(['adapters.runner herdr from user needs herdr.spaceLabel']);
  });

  it('accepts the herdr runner with herdr.spaceLabel from another layer', () => {
    const { config } = resolveConfig(layers({ project: { ...project, herdr: { spaceLabel: 'room' } }, user: { adapters: { runner: 'herdr' } } }));
    expect(config.herdr).toEqual({ spaceLabel: 'room' });
  });

  it('rejects an unknown runner', () => {
    expect(configErrors(layers({ user: { adapters: { runner: 'screen' } } }))).toEqual([
      'user.json: adapters.runner must be one of herdr, tmux, print',
    ]);
  });

  it('accepts a non-empty relative path and rejects an absolute one', () => {
    expect(configErrors(layers({ project: { ...project, planDir: 'docs/plans' } }))).toEqual([]);
    expect(configErrors(layers({ project: { ...project, planDir: '/abs' } }))).toEqual(['project.json: planDir must be a non-empty relative path']);
  });

  it('accepts Europe/Berlin as cost.timeZone and rejects Mars/Base', () => {
    expect(resolveConfig(layers({ user: { cost: { timeZone: 'Europe/Berlin' } } })).config.cost.timeZone).toBe('Europe/Berlin');
    expect(configErrors(layers({ user: { cost: { timeZone: 'Mars/Base' } } }))).toEqual(['user.json: cost.timeZone must be a time zone']);
    expect(configErrors(layers({ user: { cost: { timeZone: 3 } } }))).toEqual(['user.json: cost.timeZone must be a time zone']);
  });

  it('accepts idleWakeMinutes 9 and rejects 10', () => {
    expect(resolveConfig(layers({ user: { idleWakeMinutes: 9 } })).config.idleWakeMinutes).toBe(9);
    expect(configErrors(layers({ user: { idleWakeMinutes: 10 } }))).toEqual(['user.json: idleWakeMinutes must be an integer from 1 to 9']);
  });

  it('reports a parse error with the file', () => {
    const errors = configErrors([...layers({}).slice(0, 2), { name: 'local', path: 'local.json', raw: '{' }]);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^local\.json: /);
  });

  it('reports a file that holds no JSON object', () => {
    expect(configErrors([...layers({}).slice(0, 1), { name: 'user', path: 'user.json', raw: '[]' }])).toEqual(['user.json: must hold a JSON object']);
  });

  it('reports a missing project file once', () => {
    expect(configErrors([{ name: 'project', path: 'project.json', raw: undefined }])).toEqual(['project.json: not found']);
  });

  it('reports a group that is not an object in the user file', () => {
    expect(configErrors(layers({ user: { cost: 'x' } }))).toEqual(['user.json: cost must be an object']);
  });
});

describe('inspectConfig', () => {
  it('splits the errors, the group errors and the valid leaves', () => {
    const result = inspectConfig(layers({ user: { stallMinutes: 0, slotCap: 2 }, local: { activeGroups: 4 } }));
    expect(result.errors).toEqual(['user.json: stallMinutes must be an integer of at least 1']);
    expect(result.groupErrors).toEqual(['activeGroups 4 from local must not exceed slotCap 2 from user']);
    expect(result.config).toMatchObject({ slotCap: 2, activeGroups: 4, stallMinutes: 30, baseRef: 'trunk', labels: project.labels });
    expect(result.sources).toMatchObject({ slotCap: 'user', activeGroups: 'local', stallMinutes: 'defaults', baseRef: 'project' });
  });

  it('keeps the herdr span error in errors', () => {
    const result = inspectConfig(layers({ user: { adapters: { runner: 'herdr' } } }));
    expect(result.errors).toEqual(['adapters.runner herdr from user needs herdr.spaceLabel']);
    expect(result.groupErrors).toEqual([]);
  });

  it('leaves a missing required key out of the config', () => {
    const result = inspectConfig(layers({ project: without(project, 'baseRef') }));
    expect(result.errors).toEqual(['project.json: baseRef is required']);
    expect(result.config).not.toHaveProperty('baseRef');
    expect(result.sources).not.toHaveProperty('baseRef');
    expect(result.config.slotCap).toBe(5);
  });

  it('does not throw on a file that is not JSON', () => {
    const broken = [{ name: /** @type {const} */ ('project'), path: 'project.json', raw: '{' }];
    const result = inspectConfig(broken);
    expect(result.errors).toHaveLength(1);
    expect(result.config.slotCap).toBe(5);
  });

  it('returns no error for a valid set of layers', () => {
    expect(inspectConfig(layers({}))).toMatchObject({ errors: [], groupErrors: [] });
  });
});

describe('configErrors with group errors', () => {
  it('keeps the activeGroups error before the herdr error', () => {
    expect(configErrors(layers({ user: { activeGroups: 6, adapters: { runner: 'herdr' } } }))).toEqual([
      'activeGroups 6 from user must not exceed slotCap 5 from defaults',
      'adapters.runner herdr from user needs herdr.spaceLabel',
    ]);
  });
});

describe('unknownKeys', () => {
  it('lists a top-level key outside the schema', () => {
    expect(unknownKeys(layers({ project: { ...project, foo: 1 } }))).toEqual(['foo']);
  });

  it('lists a key outside the schema inside a group of the project file', () => {
    expect(unknownKeys(layers({ project: { ...project, cost: { foo: 1 } } }))).toEqual(['cost.foo']);
  });

  it('lists $schema', () => {
    expect(unknownKeys(layers({ project: { ...project, $schema: 'x' } }))).toEqual(['$schema']);
  });

  it('lists nothing for a cost key in the local file', () => {
    expect(unknownKeys(layers({ local: { cost: { foo: 1 } } }))).toEqual([]);
  });

  it('lists nothing for a known group that is not an object', () => {
    expect(unknownKeys(layers({ user: { herdr: 3 } }))).toEqual([]);
  });

  it('lists nothing for a known key', () => {
    expect(unknownKeys(layers({ user: { slotCap: 2, herdr: { spaceLabel: 'x' } } }))).toEqual([]);
  });

  it('lists the same key of two layers once', () => {
    expect(unknownKeys(layers({ project: { ...project, foo: 1 }, user: { foo: 2, bar: 3 } }))).toEqual(['foo', 'bar']);
  });

  it('lists nothing for a layer that is missing or not JSON', () => {
    expect(
      unknownKeys([
        { name: 'project', path: 'p.json', raw: undefined },
        { name: 'user', path: 'u.json', raw: '{' },
      ]),
    ).toEqual([]);
  });
});

describe('userConfigPath', () => {
  it('uses XDG_CONFIG_HOME first', () => {
    expect(userConfigPath({ XDG_CONFIG_HOME: '/x', HOME: '/h' })).toBe(join('/x', 'flow', 'config.json'));
  });

  it('falls back to HOME/.config', () => {
    expect(userConfigPath({ HOME: '/h' })).toBe(join('/h', '.config', 'flow', 'config.json'));
  });

  it('has no user layer without either variable', () => {
    expect(userConfigPath({})).toBeUndefined();
  });
});

describe('layerPaths', () => {
  it('puts the local file under the stateDir of the project file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'flow-layers-'));
    const commonDir = join(dir, '.git');
    writeFileSync(join(dir, 'flow.config.json'), JSON.stringify({ ...project, stateDir: 'state' }));
    expect(layerPaths({ configPath: undefined, commonDir, env: { XDG_CONFIG_HOME: '/x' } })).toEqual({
      project: join(dir, 'flow.config.json'),
      user: join('/x', 'flow', 'config.json'),
      local: join(commonDir, 'state', 'config.json'),
    });
  });

  it.each([
    ['a missing', undefined],
    ['an unparseable', '{'],
    ['an absolute stateDir in a', JSON.stringify({ stateDir: '/abs' })],
  ])('falls back to the default stateDir for %s project file', (_, text) => {
    const dir = mkdtempSync(join(tmpdir(), 'flow-layers-'));
    const configPath = join(dir, 'c.json');
    if (text !== undefined) writeFileSync(configPath, text);
    expect(layerPaths({ configPath, commonDir: join(dir, '.git'), env: {} })).toEqual({
      project: configPath,
      user: undefined,
      local: join(dir, '.git', 'flow', 'config.json'),
    });
  });
});

describe('loadLayers', () => {
  it('reads the three files and treats a missing user or local file as empty', () => {
    const dir = mkdtempSync(join(tmpdir(), 'flow-layers-'));
    writeFileSync(join(dir, 'p.json'), JSON.stringify({ ...project, slotCap: 3 }));
    writeFileSync(join(dir, 'u.json'), JSON.stringify({ slotCap: 4 }));
    expect(loadLayers({ project: join(dir, 'p.json'), user: join(dir, 'u.json'), local: join(dir, 'absent.json') }).slotCap).toBe(4);
    mkdirSync(join(dir, 'l'));
    writeFileSync(join(dir, 'l', 'config.json'), JSON.stringify({ slotCap: 2 }));
    expect(loadLayers({ project: join(dir, 'p.json'), user: join(dir, 'u.json'), local: join(dir, 'l', 'config.json') }).slotCap).toBe(2);
    expect(loadLayers({ project: join(dir, 'p.json') }).slotCap).toBe(3);
  });

  it('returns the layers with their names and paths', () => {
    const dir = mkdtempSync(join(tmpdir(), 'flow-layers-'));
    writeFileSync(join(dir, 'p.json'), '{}');
    expect(readLayers({ project: join(dir, 'p.json'), local: join(dir, 'absent.json') })).toEqual([
      { name: 'project', path: join(dir, 'p.json'), raw: '{}' },
      { name: 'local', path: join(dir, 'absent.json'), raw: undefined },
    ]);
  });
});

describe('test environment', () => {
  it('points XDG_CONFIG_HOME at a temp folder', () => {
    const home = process.env.XDG_CONFIG_HOME ?? '';
    expect(home).not.toBe('');
    expect(realpathSync(home).startsWith(realpathSync(tmpdir()))).toBe(true);
  });
});

describe('parseConfig', () => {
  it('rejects an idleWakeMinutes outside the 10-minute Bash timeout of the orchestrator', () => {
    expect(parseConfig(JSON.stringify({ ...project, idleWakeMinutes: 9 }), 'c.json').idleWakeMinutes).toBe(9);
    expect(() => parseConfig(JSON.stringify({ ...project, idleWakeMinutes: 10 }), 'c.json')).toThrow(
      'c.json: idleWakeMinutes must be an integer from 1 to 9',
    );
  });

  it('defaults idleWakeMinutes to 8', () => {
    expect(parseConfig(JSON.stringify(project), 'c.json').idleWakeMinutes).toBe(8);
  });

  it('fills the defaults around a valid file', () => {
    expect(parseConfig(JSON.stringify(project), 'c.json')).toEqual({ ...defaultValues(), ...project });
  });

  it.each([3, 5])('defaults activeGroups to a slotCap of %s', (slotCap) => {
    expect(parseConfig(JSON.stringify({ ...project, slotCap }), 'c.json').activeGroups).toBe(slotCap);
  });

  it('loads an explicit activeGroups', () => {
    expect(parseConfig(JSON.stringify({ ...project, slotCap: 3, activeGroups: 2 }), 'c.json').activeGroups).toBe(2);
  });

  it.each([0, 2.5, null, '2'])('rejects an activeGroups of %j', (activeGroups) => {
    expect(() => parseConfig(JSON.stringify({ ...project, slotCap: 3, activeGroups }), 'c.json')).toThrow(
      'c.json: activeGroups must be an integer of at least 1',
    );
  });

  it('rejects an activeGroups above slotCap', () => {
    expect(() => parseConfig(JSON.stringify({ ...project, slotCap: 3, activeGroups: 4 }), 'c.json')).toThrow(
      'activeGroups 4 from project must not exceed slotCap 3 from project',
    );
  });

  it('defaults orchestratorWindow to 150000', () => {
    expect(parseConfig(JSON.stringify(project), 'c.json').orchestratorWindow).toBe(150000);
  });

  it('defaults loginWarnHours to 24', () => {
    expect(parseConfig(JSON.stringify(project), 'c.json').loginWarnHours).toBe(24);
  });

  it('defaults startCommand to the plugin start skill', () => {
    expect(parseConfig(JSON.stringify(project), 'c.json').startCommand).toBe('/flow:start-issue');
    expect(defaultValues().startCommand).toBe('/flow:start-issue');
  });

  it('lets a project override startCommand', () => {
    expect(parseConfig(JSON.stringify({ ...project, startCommand: 'make start' }), 'c.json').startCommand).toBe('make start');
  });

  it.each(newKeys)('rejects a missing %s', (key) => {
    expect(() => parseConfig(JSON.stringify(without(project, key)), 'fixture.json')).toThrow(`fixture.json: ${key} is required`);
  });

  it.each(newKeys)('rejects a non-string %s', (key) => {
    expect(() => parseConfig(JSON.stringify({ ...project, [key]: 3 }), 'fixture.json')).toThrow(`fixture.json: ${key} must be a non-empty`);
  });

  it('rejects an absolute planDir', () => {
    expect(() => parseConfig(JSON.stringify({ ...project, planDir: '/abs' }), 'c.json')).toThrow('c.json: planDir must be a non-empty relative path');
  });

  it('rejects a missing gateCommand', () => {
    expect(() => parseConfig(JSON.stringify(without(project, 'gateCommand')), 'fixture.json')).toThrow('fixture.json: gateCommand is required');
  });

  it('merges a partial default group per leaf', () => {
    const text = JSON.stringify({ ...project, adapters: { runner: 'herdr' }, herdr: { spaceLabel: 'space-fixture' }, maxTurns: 7 });
    const config = parseConfig(text, 'c.json');
    expect(config.adapters).toEqual({ ...defaultValues().adapters, runner: 'herdr' });
    expect(config.maxTurns).toBe(7);
    expect(config.slotCap).toBe(defaultValues().slotCap);
  });

  it.each(leafPaths(project))('rejects a missing %s and names it', (path) => {
    expect(() => parseConfig(JSON.stringify(without(project, path)), 'c.json')).toThrow(`c.json: ${path} is required`);
  });

  it('rejects an empty project value', () => {
    expect(() => parseConfig(JSON.stringify({ ...project, baseRef: '' }), 'c.json')).toThrow('c.json: baseRef must be a non-empty string');
  });

  it.each([
    ['slotCap', 0],
    ['slotCap', 2.5],
    ['stallMinutes', -1],
    ['ownerWaitMinutes', 0],
    ['idleWakeMinutes', 0],
    ['maxTurns', 1.5],
  ])('rejects %s of %s', (key, value) => {
    expect(() => parseConfig(JSON.stringify({ ...project, [key]: value }), 'c.json')).toThrow(`c.json: ${key} must be an integer`);
  });

  it('rejects an absolute stateDir', () => {
    expect(() => parseConfig(JSON.stringify({ ...project, stateDir: '/abs' }), 'c.json')).toThrow(
      'c.json: stateDir must be a non-empty relative path',
    );
  });

  it('defaults the cost limits', () => {
    expect(parseConfig(JSON.stringify(project), 'c.json').cost).toEqual(defaultValues().cost);
  });

  it('merges a partial cost group', () => {
    const text = JSON.stringify({ ...project, cost: { timeZone: 'Europe/Berlin', ledgers: 'data' } });
    expect(parseConfig(text, 'c.json').cost).toEqual({ runLimit: 1, dayLimit: 10, timeZone: 'Europe/Berlin', ledgers: 'data' });
  });

  it('rejects a cost limit that is not a positive integer', () => {
    const text = JSON.stringify({ ...project, cost: { runLimit: 0.5 } });
    expect(() => parseConfig(text, 'c.json')).toThrow('c.json: cost.runLimit must be an integer of at least 1');
  });

  it('rejects an absolute cost ledgers path', () => {
    const text = JSON.stringify({ ...project, cost: { ledgers: '/abs' } });
    expect(() => parseConfig(text, 'c.json')).toThrow('c.json: cost.ledgers must be a non-empty relative path');
  });

  it('rejects the herdr runner without a space label', () => {
    const text = JSON.stringify({ ...project, adapters: { runner: 'herdr' } });
    expect(() => parseConfig(text, 'c.json')).toThrow('adapters.runner herdr from project needs herdr.spaceLabel');
  });

  it.each([null, 'herdr', ['herdr'], 3])('rejects a default group that is not an object: %j', (value) => {
    expect(() => parseConfig(JSON.stringify({ ...project, adapters: value }), 'c.json')).toThrow('c.json: adapters must be an object');
  });

  it('rejects a null scalar instead of using its default', () => {
    expect(() => parseConfig(JSON.stringify({ ...project, slotCap: null }), 'c.json')).toThrow('c.json: slotCap must be an integer');
  });

  it('rejects an odd herdr value also when the runner is not herdr', () => {
    expect(() => parseConfig(JSON.stringify({ ...project, herdr: 'odd' }), 'c.json')).toThrow('c.json: herdr must be an object');
  });

  it('keeps a set herdr value and its strings when the runner is not herdr', () => {
    const config = parseConfig(JSON.stringify({ ...project, herdr: { spaceLabel: 'space-fixture' } }), 'c.json');
    expect(config.adapters.runner).toBe('print');
    expect(config.herdr).toEqual({ spaceLabel: 'space-fixture' });
    expect(projectStrings(config).sort()).toEqual([...projectValues, 'space-fixture'].sort());
  });

  it('loads without labels.planning', () => {
    expect(parseConfig(JSON.stringify(project), 'c.json').labels).toEqual(project.labels);
  });

  it('gives labels.planning from the project file', () => {
    const labels = { ...project.labels, planning: 'plan-label' };
    expect(parseConfig(JSON.stringify({ ...project, labels }), 'c.json').labels.planning).toBe('plan-label');
    expect(inspectConfig(layers({ project: { ...project, labels } })).config.labels?.planning).toBe('plan-label');
  });

  it('loads without labels.ownerSteps', () => {
    expect(parseConfig(JSON.stringify(project), 'c.json').labels.ownerSteps).toBeUndefined();
  });

  it('gives labels.ownerSteps from the project file', () => {
    const labels = { ...project.labels, ownerSteps: 'by-hand' };
    expect(parseConfig(JSON.stringify({ ...project, labels }), 'c.json').labels.ownerSteps).toBe('by-hand');
    expect(inspectConfig(layers({ project: { ...project, labels } })).config.labels?.ownerSteps).toBe('by-hand');
  });

  it('gives labelCaps from the project file', () => {
    const config = parseConfig(JSON.stringify({ ...project, labelCaps: { tooling: 1 } }), 'c.json');
    expect(config.labelCaps).toEqual({ tooling: 1 });
    expect(inspectConfig(layers({ project: { ...project, labelCaps: { tooling: 1 } } })).config.labelCaps).toEqual({ tooling: 1 });
  });

  it('loads without labelCaps', () => {
    expect(parseConfig(JSON.stringify(project), 'c.json').labelCaps).toBeUndefined();
  });

  it('gives a labelCaps of zero', () => {
    expect(parseConfig(JSON.stringify({ ...project, labelCaps: { tooling: 0 } }), 'c.json').labelCaps).toEqual({ tooling: 0 });
  });

  it.each([{ a: -1 }, { a: 1.5 }, { a: '1' }, { '': 1 }, [1], 'tooling', null])('rejects labelCaps of %j', (labelCaps) => {
    expect(() => parseConfig(JSON.stringify({ ...project, labelCaps }), 'c.json')).toThrow(
      'c.json: labelCaps must map each label to an integer of at least 0',
    );
  });

  it('rejects labelCaps in a user file as a project key', () => {
    expect(configErrors(layers({ user: { labelCaps: { a: 1 } } }))).toEqual([
      'user.json: labelCaps has project scope: use flow config set --project',
    ]);
  });

  it('lists no unknown key for labelCaps', () => {
    expect(unknownKeys(layers({ project: { ...project, labelCaps: { a: 1 } } }))).toEqual([]);
  });

  it('gives trustedBotId from the project file', () => {
    expect(parseConfig(JSON.stringify({ ...project, trustedBotId: 700 }), 'c.json').trustedBotId).toBe(700);
    expect(inspectConfig(layers({ project: { ...project, trustedBotId: 700 } })).config.trustedBotId).toBe(700);
  });

  it('loads without trustedBotId', () => {
    expect(parseConfig(JSON.stringify(project), 'c.json').trustedBotId).toBeUndefined();
  });

  it.each([0, 1.5, '700'])('rejects trustedBotId of %j', (trustedBotId) => {
    expect(() => parseConfig(JSON.stringify({ ...project, trustedBotId }), 'c.json')).toThrow(
      'c.json: trustedBotId must be an integer of at least 1',
    );
  });

  it('rejects trustedBotId in a user file as a project key', () => {
    expect(configErrors(layers({ user: { trustedBotId: 700 } }))).toEqual([
      'user.json: trustedBotId has project scope: use flow config set --project',
    ]);
  });

  it('loads without ownerQueue.deployWorkflow and gives the owner queue defaults', () => {
    const config = parseConfig(JSON.stringify(project), 'c.json');
    expect(config.ownerQueue).toEqual({ pullRequestHours: 24, digestHour: 9 });
  });

  it('gives ownerQueue.deployWorkflow from the project file', () => {
    const text = JSON.stringify({ ...project, ownerQueue: { deployWorkflow: 'ship.yml' } });
    expect(parseConfig(text, 'c.json').ownerQueue.deployWorkflow).toBe('ship.yml');
  });

  it('rejects ownerQueue.deployWorkflow in a user file as a project key', () => {
    expect(configErrors(layers({ user: { ownerQueue: { deployWorkflow: 'ship.yml' } } }))).toEqual([
      'user.json: ownerQueue.deployWorkflow has project scope: use flow config set --project',
    ]);
  });

  it('loads without workerModel and gives no worker args', () => {
    const config = parseConfig(JSON.stringify(project), 'c.json');
    expect(config.workerModel).toBeUndefined();
    expect(workerArgs(config)).toEqual([]);
  });

  it('gives workerModel from the project file as the model args', () => {
    const config = parseConfig(JSON.stringify({ ...project, workerModel: 'm-1' }), 'c.json');
    expect(config.workerModel).toBe('m-1');
    expect(workerArgs(config)).toEqual(['--model', 'm-1']);
  });

  it('rejects workerModel in a user file as a project key', () => {
    expect(configErrors(layers({ user: { workerModel: 'm-1' } }))).toEqual([
      'user.json: workerModel has project scope: use flow config set --project',
    ]);
  });

  it('lets a user file set the owner queue wait and hour', () => {
    const config = resolveConfig(layers({ user: { ownerQueue: { pullRequestHours: 48, digestHour: 0 } } })).config;
    expect(config.ownerQueue).toEqual({ pullRequestHours: 48, digestHour: 0 });
  });

  it.each([
    ['digestHour', 24, 'c.json: ownerQueue.digestHour must be an integer from 0 to 23'],
    ['digestHour', -1, 'c.json: ownerQueue.digestHour must be an integer from 0 to 23'],
    ['pullRequestHours', 0, 'c.json: ownerQueue.pullRequestHours must be an integer of at least 1'],
  ])('rejects ownerQueue.%s of %s', (key, value, message) => {
    expect(() => parseConfig(JSON.stringify({ ...project, ownerQueue: { [key]: value } }), 'c.json')).toThrow(message);
  });

  it('omits herdr when it is not set', () => {
    expect(parseConfig(JSON.stringify(project), 'c.json')).not.toHaveProperty('herdr');
  });

  it('rejects text that is not JSON', () => {
    expect(() => parseConfig('{', 'c.json')).toThrow('c.json: ');
  });
});

describe('loadLayers of a missing project file', () => {
  it('names the path of a missing file', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'flow-config-')), 'absent.json');
    expect(() => loadLayers({ project: path })).toThrow(`${path}: not found`);
  });
});

describe('projectStrings', () => {
  it('returns the project values and not the default startCommand', () => {
    const config = parseConfig(JSON.stringify(project), 'c.json');
    expect(projectStrings(config)).not.toContain('/flow:start-issue');
    expect(projectStrings(config).sort()).toEqual([...projectValues].sort());
  });

  it('returns the project values and no default', () => {
    const config = parseConfig(JSON.stringify({ ...project, adapters: { runner: 'herdr' }, herdr: { spaceLabel: 'space-fixture' } }), 'c.json');
    expect(projectStrings(config).sort()).toEqual([...projectValues, 'space-fixture'].sort());
  });

  it('returns the labels of labelCaps', () => {
    const config = parseConfig(JSON.stringify({ ...project, labelCaps: { tooling: 1 } }), 'c.json');
    expect(projectStrings(config)).toContain('tooling');
  });

  it('skips the cost group', () => {
    const config = parseConfig(JSON.stringify({ ...project, cost: { ledgers: 'data' } }), 'c.json');
    expect(projectStrings(config)).not.toContain('data');
    expect(projectStrings(config)).not.toContain('UTC');
  });
});

describe('cliOptions', () => {
  it('defaults the root to the cwd and leaves the config path unset', () => {
    expect(cliOptions(['status'])).toEqual({
      root: process.cwd(),
      configPath: undefined,
      dryRun: false,
      wait: false,
      first: false,
      json: false,
      ledgers: [],
      user: false,
      local: false,
      project: false,
      given: [],
      positionals: ['status'],
    });
  });

  it('keeps the given root and config', () => {
    expect(cliOptions(['--root', '/r', '--config', '/c.json', 'status'])).toEqual({
      root: '/r',
      configPath: '/c.json',
      dryRun: false,
      wait: false,
      first: false,
      json: false,
      ledgers: [],
      user: false,
      local: false,
      project: false,
      given: ['root', 'config'],
      positionals: ['status'],
    });
  });

  it('reads the json flag', () => {
    expect(cliOptions(['status', '--json']).json).toBe(true);
  });

  it('reads the first flag', () => {
    expect(cliOptions(['queue', 'add', '5', '--first'])).toMatchObject({ first: true, positionals: ['queue', 'add', '5'] });
  });

  it('cliOptions accepts --wait', () => {
    expect(cliOptions(['paused', '-', '--wait'])).toMatchObject({ wait: true, positionals: ['paused', '-'] });
  });

  it('lists the flags that argv holds, once per use', () => {
    expect(cliOptions(['stop', '--wait', '--root=/r', '--ledger', 'a', '--ledger', 'b']).given).toEqual(['wait', 'root', 'ledger', 'ledger']);
    expect(cliOptions(['cost', '--', '--json']).given).toEqual([]);
  });

  it('refuses --watch and --timeout', () => {
    expect(() => cliOptions(['owner', '--watch'])).toThrow();
    expect(() => cliOptions(['stop', '--wait', '--timeout', '5'])).toThrow();
  });

  it('collects every ledger option', () => {
    expect(cliOptions(['cost', '0.9', '--ledger', 'a.json', '--ledger', 'b.json']).ledgers).toEqual(['a.json', 'b.json']);
  });

  it('reads the dry run flag', () => {
    expect(cliOptions(['chore/1-x', '--dry-run'])).toMatchObject({ dryRun: true, positionals: ['chore/1-x'] });
  });

  it('reads the fix option', () => {
    expect(cliOptions(['doctor', '--fix', 'labels'])).toMatchObject({ fix: 'labels', positionals: ['doctor'] });
    expect(cliOptions(['doctor']).fix).toBeUndefined();
  });

  it('reads the layer flags', () => {
    expect(cliOptions(['config', 'set', 'slotCap', '3', '--user', '--local', '--project'])).toMatchObject({
      user: true,
      local: true,
      project: true,
      positionals: ['config', 'set', 'slotCap', '3'],
    });
  });
});
