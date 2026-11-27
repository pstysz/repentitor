import { mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { isMainModule } from './main-module.mjs';

const originalArgv1 = process.argv[1];

/** @param {string} name */
function tempFile(name) {
  const path = join(mkdtempSync(join(tmpdir(), 'main-module-')), name);
  writeFileSync(path, '');
  return path;
}

describe('isMainModule', () => {
  afterEach(() => {
    process.argv[1] = /** @type {string} */ (originalArgv1);
  });

  it('is true when argv[1] is the module file', () => {
    const module = tempFile('script.mjs');
    process.argv[1] = module;
    expect(isMainModule(pathToFileURL(module).href)).toBe(true);
  });

  it('is true when argv[1] is a symlink to the module file', () => {
    const module = tempFile('script.mjs');
    const link = join(mkdtempSync(join(tmpdir(), 'main-module-')), 'link.mjs');
    symlinkSync(module, link);
    process.argv[1] = link;
    expect(isMainModule(pathToFileURL(module).href)).toBe(true);
  });

  it('is false when argv[1] is another file', () => {
    process.argv[1] = tempFile('other.mjs');
    expect(isMainModule(pathToFileURL(tempFile('script.mjs')).href)).toBe(false);
  });

  it('is false when argv[1] is undefined', () => {
    process.argv.length = 1;
    expect(isMainModule(pathToFileURL(tempFile('script.mjs')).href)).toBe(false);
  });
});
