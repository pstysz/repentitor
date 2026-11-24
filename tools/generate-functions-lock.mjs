import { execFile } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, promisify } from 'node:util';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const run = promisify(execFile);

/** @returns {Promise<string>} the lockfile text npm resolves for functions/package.json from the root lockfile */
export async function generateFunctionsLock() {
  const work = mkdtempSync(join(tmpdir(), 'functions-lock-'));
  try {
    copyFileSync(join(root, 'functions', 'package.json'), join(work, 'package.json'));
    copyFileSync(join(root, 'package-lock.json'), join(work, 'package-lock.json'));
    await run('npm', ['install', '--package-lock-only', '--ignore-scripts', '--offline', '--no-audit', '--no-fund'], {
      cwd: work,
      env: { ...process.env, npm_config_cache: join(work, 'cache') },
    });
    return readFileSync(join(work, 'package-lock.json'), 'utf8');
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/**
 * @param {string} text
 * @returns {{ root: unknown, packages: Record<string, unknown> }}
 */
function entries(text) {
  const { '': rootEntry, ...rest } = JSON.parse(text).packages;
  return {
    root: rootEntry,
    packages: Object.fromEntries(Object.entries(rest).map(([key, { version, resolved, integrity }]) => [key, { version, resolved, integrity }])),
  };
}

/**
 * @param {{ outputPath: string, check: boolean }} options
 * @returns {Promise<boolean>} false when check mode finds a missing or differing file
 */
export async function generate({ outputPath, check }) {
  const output = await generateFunctionsLock();
  if (check) return existsSync(outputPath) && isDeepStrictEqual(entries(readFileSync(outputPath, 'utf8')), entries(output));
  writeFileSync(outputPath, output);
  return true;
}

/** @returns {boolean} */
function isMainModule() {
  try {
    return realpathSync(/** @type {string} */ (process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMainModule()) {
  const check = process.argv.includes('--check');
  if (!(await generate({ outputPath: join(root, 'functions', 'package-lock.json'), check }))) {
    console.error('functions/package-lock.json is out of date. Run npm run functions:lock.');
    process.exit(1);
  }
}
