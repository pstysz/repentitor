import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { generate, generateFunctionsLock } from './generate-functions-lock.mjs';

/** @param {string} path */
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

/** @type {string} */
let dir;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'functions-lock-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('functions lockfile', () => {
  it('every entry of the functions lockfile has the root lockfile version', () => {
    const functionsPackages = readJson('functions/package-lock.json').packages;
    const rootPackages = readJson('package-lock.json').packages;
    const entries = Object.entries(functionsPackages).filter(([key]) => key !== '');
    expect(entries.length).toBeGreaterThan(0);
    for (const [key, entry] of entries) {
      expect(rootPackages[key]?.version, key).toBe(entry.version);
    }
  });

  it('the lockfile root entry matches functions/package.json dependencies', () => {
    const { dependencies } = readJson('functions/package.json');
    expect(readJson('functions/package-lock.json').packages[''].dependencies).toEqual(dependencies);
  });

  it('is fresh against the generated text', async () => {
    expect(await generate({ outputPath: 'functions/package-lock.json', check: true })).toBe(true);
  }, 60_000);

  it('--check fails on a stale file and leaves it unchanged', async () => {
    const outputPath = join(dir, 'package-lock.json');
    const lock = JSON.parse(await generateFunctionsLock());
    lock.packages['node_modules/firebase-admin'].version = '0.0.0';
    const stale = `${JSON.stringify(lock, null, 2)}\n`;
    writeFileSync(outputPath, stale);
    expect(await generate({ outputPath, check: true })).toBe(false);
    expect(readFileSync(outputPath, 'utf8')).toBe(stale);
  }, 60_000);

  it('--check fails on a missing file and writes nothing', async () => {
    const outputPath = join(dir, 'package-lock.json');
    expect(await generate({ outputPath, check: true })).toBe(false);
    expect(() => readFileSync(outputPath)).toThrow();
  }, 60_000);

  it('--check ignores formatting', async () => {
    const outputPath = join(dir, 'package-lock.json');
    writeFileSync(outputPath, JSON.stringify(JSON.parse(await generateFunctionsLock())));
    expect(await generate({ outputPath, check: true })).toBe(true);
  }, 60_000);
});
