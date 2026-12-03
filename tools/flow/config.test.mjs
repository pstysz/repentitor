import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cliOptions, DEFAULTS, loadConfig, parseConfig, projectStrings } from './config.mjs';

const project = {
  labels: { waiting: 'paused', needsOwner: 'asks', priority: 'urgent' },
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

describe('parseConfig', () => {
  it('rejects an idleWakeMinutes outside the 10-minute Bash timeout of the orchestrator', () => {
    expect(parseConfig(JSON.stringify({ ...project, idleWakeMinutes: 9 }), 'c.json').idleWakeMinutes).toBe(9);
    expect(() => parseConfig(JSON.stringify({ ...project, idleWakeMinutes: 10 }), 'c.json')).toThrow('c.json: idleWakeMinutes must be below 10');
  });

  it('defaults idleWakeMinutes to 8', () => {
    expect(parseConfig(JSON.stringify(project), 'c.json').idleWakeMinutes).toBe(8);
  });

  it('fills the defaults around a valid file', () => {
    expect(parseConfig(JSON.stringify(project), 'c.json')).toEqual({ ...DEFAULTS, activeGroups: DEFAULTS.slotCap, ...project });
  });

  it.each([3, 5])('defaults activeGroups to a slotCap of %s', (slotCap) => {
    expect(parseConfig(JSON.stringify({ ...project, slotCap }), 'c.json').activeGroups).toBe(slotCap);
  });

  it('loads an explicit activeGroups', () => {
    expect(parseConfig(JSON.stringify({ ...project, slotCap: 3, activeGroups: 2 }), 'c.json').activeGroups).toBe(2);
  });

  it.each([0, 2.5, null, '2'])('rejects an activeGroups of %j', (activeGroups) => {
    expect(() => parseConfig(JSON.stringify({ ...project, slotCap: 3, activeGroups }), 'c.json')).toThrow(
      'c.json: activeGroups must be a positive integer',
    );
  });

  it('rejects an activeGroups above slotCap', () => {
    expect(() => parseConfig(JSON.stringify({ ...project, slotCap: 3, activeGroups: 4 }), 'c.json')).toThrow(
      'c.json: activeGroups must not exceed slotCap',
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
    expect(DEFAULTS.startCommand).toBe('/flow:start-issue');
  });

  it('lets a project override startCommand', () => {
    expect(parseConfig(JSON.stringify({ ...project, startCommand: 'make start' }), 'c.json').startCommand).toBe('make start');
  });

  it.each(newKeys)('rejects a missing %s', (key) => {
    expect(() => parseConfig(JSON.stringify(without(project, key)), 'fixture.json')).toThrow(`fixture.json: ${key} must be a non-empty string`);
  });

  it.each(newKeys)('rejects a non-string %s', (key) => {
    expect(() => parseConfig(JSON.stringify({ ...project, [key]: 3 }), 'fixture.json')).toThrow(`fixture.json: ${key} must be a non-empty string`);
  });

  it('rejects an absolute planDir', () => {
    expect(() => parseConfig(JSON.stringify({ ...project, planDir: '/abs' }), 'c.json')).toThrow('c.json: planDir must be a relative path');
  });

  it('rejects a missing gateCommand', () => {
    expect(() => parseConfig(JSON.stringify(without(project, 'gateCommand')), 'fixture.json')).toThrow(
      'fixture.json: gateCommand must be a non-empty string',
    );
  });

  it('merges a partial default group one level deep', () => {
    const text = JSON.stringify({ ...project, adapters: { runner: 'herdr' }, herdr: { spaceLabel: 'space-fixture' }, maxTurns: 7 });
    const config = parseConfig(text, 'c.json');
    expect(config.adapters).toEqual({ ...DEFAULTS.adapters, runner: 'herdr' });
    expect(config.maxTurns).toBe(7);
    expect(config.slotCap).toBe(DEFAULTS.slotCap);
  });

  it.each(leafPaths(project))('rejects a missing %s and names it', (path) => {
    expect(() => parseConfig(JSON.stringify(without(project, path)), 'c.json')).toThrow(`c.json: ${path} must be`);
  });

  it('rejects an empty project value', () => {
    expect(() => parseConfig(JSON.stringify({ ...project, baseRef: '' }), 'c.json')).toThrow('c.json: baseRef must be');
  });

  it.each([
    ['slotCap', 0],
    ['slotCap', 2.5],
    ['stallMinutes', -1],
    ['idleWakeMinutes', 0],
    ['maxTurns', 1.5],
  ])('rejects %s of %s', (key, value) => {
    expect(() => parseConfig(JSON.stringify({ ...project, [key]: value }), 'c.json')).toThrow(`c.json: ${key} must be`);
  });

  it('rejects an absolute stateDir', () => {
    expect(() => parseConfig(JSON.stringify({ ...project, stateDir: '/abs' }), 'c.json')).toThrow('c.json: stateDir must be');
  });

  it('defaults the cost limits', () => {
    expect(parseConfig(JSON.stringify(project), 'c.json').cost).toEqual(DEFAULTS.cost);
  });

  it('merges a partial cost group', () => {
    const text = JSON.stringify({ ...project, cost: { timeZone: 'Europe/Berlin', ledgers: 'data' } });
    expect(parseConfig(text, 'c.json').cost).toEqual({ runLimit: 1, dayLimit: 10, timeZone: 'Europe/Berlin', ledgers: 'data' });
  });

  it('rejects a cost limit that is not a positive integer', () => {
    const text = JSON.stringify({ ...project, cost: { runLimit: 0.5 } });
    expect(() => parseConfig(text, 'c.json')).toThrow('c.json: cost.runLimit must be a positive integer');
  });

  it('rejects an absolute cost ledgers path', () => {
    const text = JSON.stringify({ ...project, cost: { ledgers: '/abs' } });
    expect(() => parseConfig(text, 'c.json')).toThrow('c.json: cost.ledgers must be a relative path');
  });

  it('rejects the herdr runner without a space label', () => {
    const text = JSON.stringify({ ...project, adapters: { runner: 'herdr' } });
    expect(() => parseConfig(text, 'c.json')).toThrow('spaceLabel must be');
  });

  it.each([null, 'herdr', ['herdr'], 3])('rejects a default group that is not an object: %j', (value) => {
    expect(() => parseConfig(JSON.stringify({ ...project, adapters: value }), 'c.json')).toThrow('c.json: adapters must be an object');
  });

  it('rejects a null scalar instead of using its default', () => {
    expect(() => parseConfig(JSON.stringify({ ...project, slotCap: null }), 'c.json')).toThrow('c.json: slotCap must be');
  });

  it('ignores an odd herdr value when the runner is not herdr', () => {
    const config = parseConfig(JSON.stringify({ ...project, herdr: 'odd' }), 'c.json');
    expect(config.adapters.runner).toBe('print');
  });

  it('drops the herdr value and its strings when the runner is not herdr', () => {
    const config = parseConfig(JSON.stringify({ ...project, herdr: { spaceLabel: 'space-fixture' } }), 'c.json');
    expect(config).not.toHaveProperty('herdr');
    expect(projectStrings(config).sort()).toEqual([...projectValues].sort());
  });

  it('rejects text that is not JSON', () => {
    expect(() => parseConfig('{', 'c.json')).toThrow('c.json: ');
  });
});

describe('loadConfig', () => {
  it('names the path of a missing file', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'flow-config-')), 'absent.json');
    expect(() => loadConfig(path)).toThrow(`${path}: not found`);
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

  it('collects every ledger option', () => {
    expect(cliOptions(['cost', '0.9', '--ledger', 'a.json', '--ledger', 'b.json']).ledgers).toEqual(['a.json', 'b.json']);
  });

  it('reads the dry run flag', () => {
    expect(cliOptions(['chore/1-x', '--dry-run'])).toMatchObject({ dryRun: true, positionals: ['chore/1-x'] });
  });
});
