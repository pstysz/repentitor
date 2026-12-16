import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { isMainModule } from './main-module.mjs';

export const MODELS = [
  { name: 'iPhone 17 Pro', deviceType: 'com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro' },
  { name: 'iPhone SE (3rd generation)', deviceType: 'com.apple.CoreSimulator.SimDeviceType.iPhone-SE-3rd-generation' },
  { name: 'iPhone 18 Pro Max', deviceType: 'com.apple.CoreSimulator.SimDeviceType.iPhone-18-Pro-Max' },
];

export const DEFAULT_OUT = '.superpowers/ios-screens';
export const USAGE = 'usage: screenshots:ios --url <base> [--view <name>[=</path>]]... [--out <dir>] [--wait]';
const SETTLE_MS = 30000;

/** @param {string} name */
export function modelSlug(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * @param {string} value
 * @returns {{ name: string, path: string } | undefined}
 */
export function parseView(value) {
  const match = /^([a-z0-9-]+)(?:=(\/.*))?$/.exec(value);
  return match?.[1] === undefined ? undefined : { name: match[1], path: match[2] ?? '/' };
}

/**
 * @typedef {{ run: (args: string[]) => { status: number, stdout: string }, sleep: (ms: number) => Promise<void>, prompt: (text: string) => Promise<void>, log: (line: string) => void, mkdir: (dir: string) => void }} Deps
 */

/**
 * @param {string[]} argv
 * @returns {{ url: string | undefined, views: Array<{ name: string, path: string }>, out: string, wait: boolean } | undefined}
 */
function parseCli(argv) {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: { url: { type: 'string' }, view: { type: 'string', multiple: true }, out: { type: 'string' }, wait: { type: 'boolean' } },
    }));
  } catch {
    return undefined;
  }
  const views = (values.view ?? ['start']).map(parseView);
  const wait = values.wait === true;
  if (views.some((view) => view === undefined) || (values.url === undefined && !wait)) return undefined;
  return { url: values.url, views: /** @type {Array<{ name: string, path: string }>} */ (views), out: values.out ?? DEFAULT_OUT, wait };
}

/**
 * @param {string[]} argv
 * @param {Deps} deps
 * @returns {Promise<number>}
 */
export async function cli(argv, { run, sleep, prompt, log, mkdir }) {
  const options = parseCli(argv);
  if (options === undefined) {
    log(USAGE);
    return 1;
  }
  /** @param {string[]} args */
  const simctl = (args) => {
    const result = run(args);
    if (result.status !== 0) throw new Error(`failed: xcrun simctl ${args.join(' ')}`);
    return result.stdout;
  };
  try {
    mkdir(options.out);
    const listed = JSON.parse(simctl(['list', 'devices', 'available', '-j']));
    /** @type {Array<{ udid: string, name: string, state: string, deviceTypeIdentifier: string }>} */
    const devices = Object.values(listed.devices).flat();
    for (const model of MODELS) {
      const deviceName = `${model.name} screenshots`;
      const existing = devices.find((entry) => entry.name === deviceName && entry.deviceTypeIdentifier === model.deviceType);
      const udid = existing?.udid ?? simctl(['create', deviceName, model.deviceType]).trim();
      const wasShutdown = existing === undefined || existing.state === 'Shutdown';
      try {
        simctl(['bootstatus', udid, '-b']);
        for (const view of options.views) {
          if (options.wait) {
            await prompt(`${model.name}: set up ${view.name}, then press Enter`);
          } else {
            simctl(['openurl', udid, `${options.url?.replace(/\/+$/, '')}${view.path}`]);
            await sleep(SETTLE_MS);
          }
          simctl(['io', udid, 'screenshot', join(options.out, `${modelSlug(model.name)}-${view.name}.png`)]);
        }
      } finally {
        if (wasShutdown) run(['shutdown', udid]);
      }
    }
    return 0;
  } catch (error) {
    log(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

if (isMainModule(import.meta.url)) {
  process.exitCode = await cli(process.argv.slice(2), {
    run: (args) => {
      const result = spawnSync('xcrun', ['simctl', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
      return { status: result.status ?? 1, stdout: result.stdout ?? '' };
    },
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    prompt: async (text) => {
      const readline = createInterface({ input: process.stdin, output: process.stdout });
      await readline.question(`${text}\n`);
      readline.close();
    },
    log: console.log,
    mkdir: (dir) => {
      mkdirSync(dir, { recursive: true });
    },
  });
}
