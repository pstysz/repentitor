import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cli, DEFAULT_OUT, MODELS, modelSlug, parseView, USAGE } from './simulator-screenshots.mjs';

const PRO = 'com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro';
const SE = 'com.apple.CoreSimulator.SimDeviceType.iPhone-SE-3rd-generation';
const MAX = 'com.apple.CoreSimulator.SimDeviceType.iPhone-18-Pro-Max';

/**
 * @param {Array<{ udid: string, name: string, state: string, deviceTypeIdentifier: string }>} devices
 * @param {{ failOn?: string }} [options]
 */
function setup(devices, { failOn } = {}) {
  /** @type {string[]} */
  const events = [];
  /** @type {string[][]} */
  const calls = [];
  const deps = {
    /** @param {string[]} args */
    run(args) {
      calls.push(args);
      events.push(args.join(' '));
      if (args[0] === failOn) return { status: 3, stdout: '' };
      if (args[0] === 'list') return { status: 0, stdout: JSON.stringify({ devices: { 'ios-27-2': devices } }) };
      if (args[0] === 'create') return { status: 0, stdout: `NEW-${args[2]?.slice(-6)}\n` };
      return { status: 0, stdout: '' };
    },
    /** @param {number} ms */
    sleep: async (ms) => {
      events.push(`sleep ${ms}`);
    },
    /** @param {string} text */
    prompt: async (text) => {
      events.push(`prompt ${text}`);
    },
    /** @param {string} line */
    log: (line) => {
      events.push(`log ${line}`);
    },
    /** @param {string} dir */
    mkdir: (dir) => {
      events.push(`mkdir ${dir}`);
    },
  };
  return { deps, events, calls };
}

/** @param {string} name @param {string} type @param {string} state @param {string} udid */
const device = (name, type, state, udid) => ({ udid, name, state, deviceTypeIdentifier: type, isAvailable: true });

const OWN = [
  device('iPhone 17 Pro screenshots', PRO, 'Shutdown', 'PRO-1'),
  device('iPhone SE (3rd generation) screenshots', SE, 'Shutdown', 'SE-1'),
  device('iPhone 18 Pro Max screenshots', MAX, 'Shutdown', 'MAX-1'),
];

describe('MODELS', () => {
  it('lists the device types of the three models in order', () => {
    expect(MODELS).toEqual([
      { name: 'iPhone 17 Pro', deviceType: PRO },
      { name: 'iPhone SE (3rd generation)', deviceType: SE },
      { name: 'iPhone 18 Pro Max', deviceType: MAX },
    ]);
  });

  const spec = readFileSync(new URL('../docs/specs/app-mvp.md', import.meta.url), 'utf8');
  const section = /^## iOS Simulator screenshots\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(spec)?.[1];

  it.skipIf(section === undefined)('match the models that the spec section names', () => {
    const named = [...(section ?? '').matchAll(/^- `?(iPhone [^`\n]+?)`?$/gm)].map((match) => match[1]);
    expect(MODELS.map((model) => model.name)).toEqual(named);
  });
});

describe('modelSlug', () => {
  it('lower-cases and joins runs of other characters with one dash', () => {
    expect(modelSlug('iPhone 17 Pro')).toBe('iphone-17-pro');
    expect(modelSlug('iPhone SE (3rd generation)')).toBe('iphone-se-3rd-generation');
    expect(modelSlug('iPhone 18 Pro Max')).toBe('iphone-18-pro-max');
  });
});

describe('parseView', () => {
  it('reads name=path', () => {
    expect(parseView('settings=/settings')).toEqual({ name: 'settings', path: '/settings' });
  });

  it('reads a bare name as the root path', () => {
    expect(parseView('start')).toEqual({ name: 'start', path: '/' });
  });

  it('rejects a bad name', () => {
    expect(parseView('Bad Name=/x')).toBeUndefined();
    expect(parseView('a=b')).toBeUndefined();
    expect(parseView('')).toBeUndefined();
  });
});

describe('cli arguments', () => {
  it('exits 1 with the usage line when --url is missing without --wait', async () => {
    const { deps, events, calls } = setup(OWN);
    expect(await cli([], deps)).toBe(1);
    expect(events).toEqual([`log ${USAGE}`]);
    expect(calls).toEqual([]);
  });

  it('exits 1 with the usage line for a bad view name', async () => {
    const { deps, events, calls } = setup(OWN);
    expect(await cli(['--url', 'https://site.test', '--view', 'Bad=/x'], deps)).toBe(1);
    expect(events).toEqual([`log ${USAGE}`]);
    expect(calls).toEqual([]);
  });

  it('exits 1 with the usage line for an unknown flag', async () => {
    const { deps, events } = setup(OWN);
    expect(await cli(['--nope'], deps)).toBe(1);
    expect(events).toEqual([`log ${USAGE}`]);
  });

  it('writes to .superpowers/ios-screens by default', async () => {
    expect(DEFAULT_OUT).toBe('.superpowers/ios-screens');
    const { deps, events } = setup(OWN);
    expect(await cli(['--url', 'https://site.test'], deps)).toBe(0);
    expect(events).toContain('mkdir .superpowers/ios-screens');
    expect(events).toContain('io PRO-1 screenshot .superpowers/ios-screens/iphone-17-pro-start.png');
  });
});

describe('cli device pick', () => {
  it('reuses an existing device of its own and creates none', async () => {
    const { deps, calls } = setup(OWN);
    await cli(['--url', 'https://site.test'], deps);
    expect(calls.filter((call) => call[0] === 'create')).toEqual([]);
  });

  it('creates a missing device once with its name and device type', async () => {
    const { deps, calls } = setup(OWN.filter((entry) => entry.udid !== 'SE-1'));
    await cli(['--url', 'https://site.test'], deps);
    expect(calls.filter((call) => call[0] === 'create')).toEqual([['create', 'iPhone SE (3rd generation) screenshots', SE]]);
    expect(calls).toContainEqual(['bootstatus', `NEW-${SE.slice(-6)}`, '-b']);
  });

  it('ignores a device with another name and the same device type', async () => {
    const { deps, calls } = setup([device('iPhone 17 Pro', PRO, 'Booted', 'OTHER'), ...OWN]);
    await cli(['--url', 'https://site.test'], deps);
    expect(calls.flat()).not.toContain('OTHER');
  });
});

describe('cli run', () => {
  it('boots, opens, waits and shoots per model and view in order', async () => {
    const { deps, calls } = setup(OWN);
    const code = await cli(['--url', 'https://site.test/', '--view', 'start=/', '--view', 'settings=/settings', '--out', 'out'], deps);
    expect(code).toBe(0);
    expect(calls).toEqual([
      ['list', 'devices', 'available', '-j'],
      ['bootstatus', 'PRO-1', '-b'],
      ['openurl', 'PRO-1', 'https://site.test/'],
      ['io', 'PRO-1', 'screenshot', 'out/iphone-17-pro-start.png'],
      ['openurl', 'PRO-1', 'https://site.test/settings'],
      ['io', 'PRO-1', 'screenshot', 'out/iphone-17-pro-settings.png'],
      ['shutdown', 'PRO-1'],
      ['bootstatus', 'SE-1', '-b'],
      ['openurl', 'SE-1', 'https://site.test/'],
      ['io', 'SE-1', 'screenshot', 'out/iphone-se-3rd-generation-start.png'],
      ['openurl', 'SE-1', 'https://site.test/settings'],
      ['io', 'SE-1', 'screenshot', 'out/iphone-se-3rd-generation-settings.png'],
      ['shutdown', 'SE-1'],
      ['bootstatus', 'MAX-1', '-b'],
      ['openurl', 'MAX-1', 'https://site.test/'],
      ['io', 'MAX-1', 'screenshot', 'out/iphone-18-pro-max-start.png'],
      ['openurl', 'MAX-1', 'https://site.test/settings'],
      ['io', 'MAX-1', 'screenshot', 'out/iphone-18-pro-max-settings.png'],
      ['shutdown', 'MAX-1'],
    ]);
  });

  it('sleeps once between each open and its screenshot', async () => {
    const { deps, events } = setup(OWN);
    await cli(['--url', 'https://site.test', '--out', 'out'], deps);
    const open = events.indexOf('openurl PRO-1 https://site.test/');
    expect(events[open + 1]).toMatch(/^sleep \d+$/);
    expect(events[open + 2]).toBe('io PRO-1 screenshot out/iphone-17-pro-start.png');
    expect(events.filter((event) => event.startsWith('sleep '))).toHaveLength(MODELS.length);
  });

  it('keeps a device that was booted before the run booted', async () => {
    const { deps, calls } = setup([device('iPhone 17 Pro screenshots', PRO, 'Booted', 'PRO-1'), ...OWN.slice(1)]);
    await cli(['--url', 'https://site.test'], deps);
    expect(calls.filter((call) => call[0] === 'shutdown')).toEqual([
      ['shutdown', 'SE-1'],
      ['shutdown', 'MAX-1'],
    ]);
  });

  it('stops with exit 1 and names the command that failed', async () => {
    const { deps, events, calls } = setup(OWN, { failOn: 'openurl' });
    expect(await cli(['--url', 'https://site.test'], deps)).toBe(1);
    expect(events.at(-1)).toBe('log failed: xcrun simctl openurl PRO-1 https://site.test/');
    expect(calls.some((call) => call[0] === 'io')).toBe(false);
    expect(calls).toContainEqual(['shutdown', 'PRO-1']);
  });

  it('shuts the device down when the boot fails', async () => {
    const { deps, calls } = setup(OWN, { failOn: 'bootstatus' });
    expect(await cli(['--url', 'https://site.test'], deps)).toBe(1);
    expect(calls).toContainEqual(['shutdown', 'PRO-1']);
  });
});

describe('cli --wait', () => {
  it('opens nothing and prompts once per view before each screenshot', async () => {
    const { deps, events, calls } = setup(OWN);
    const code = await cli(['--wait', '--view', 'a=/a', '--view', 'b=/b', '--out', 'out'], deps);
    expect(code).toBe(0);
    expect(calls.some((call) => call[0] === 'openurl')).toBe(false);
    expect(events.filter((event) => event.startsWith('prompt '))).toHaveLength(MODELS.length * 2);
    const prompt = events.indexOf('prompt iPhone 17 Pro: set up a, then press Enter');
    expect(events[prompt + 1]).toBe('io PRO-1 screenshot out/iphone-17-pro-a.png');
    expect(events.some((event) => event.startsWith('sleep '))).toBe(false);
  });
});
