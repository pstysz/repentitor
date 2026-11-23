import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkCatalogs } from './check-i18n.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** @param {Record<string, unknown>} files file text by file name, objects are written as JSON */
function dirWith(files) {
  const dir = mkdtempSync(join(tmpdir(), 'i18n-'));
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, `${name}.json`), typeof content === 'string' ? content : JSON.stringify(content));
  }
  return dir;
}

describe('checkCatalogs', () => {
  it('passes complete catalogs', () => {
    expect(checkCatalogs(dirWith({ en: { a: 'A' }, pl: { a: 'Ą' } }))).toEqual([]);
  });

  it('reports a missing key', () => {
    expect(checkCatalogs(dirWith({ en: { a: 'A', b: 'B' }, pl: { a: 'Ą' } }))).toEqual(['pl.json: missing key b']);
  });

  it('reports an extra key', () => {
    expect(checkCatalogs(dirWith({ en: { a: 'A' }, pl: { a: 'Ą', z: 'Z' } }))).toEqual(['pl.json: extra key z']);
  });

  it('reports a message that does not parse', () => {
    const [error] = checkCatalogs(dirWith({ en: { a: 'A' }, pl: { a: '{count, plural, one {x}' } }));
    expect(error).toMatch(/^pl\.json: a does not parse/);
  });

  it('checks the messages of en too', () => {
    expect(checkCatalogs(dirWith({ en: { a: '{n, plural, one {x}}' } }))[0]).toMatch(/^en\.json: a does not parse/);
  });

  it('reports a file that is not JSON and a value that is not a string', () => {
    const dir = dirWith({ en: { a: 'A' }, pl: '{', de: { a: 1 } });
    expect(checkCatalogs(dir)).toEqual(['de.json: a is not a string', 'pl.json: not valid JSON']);
  });

  it('passes the real catalogs', () => {
    expect(checkCatalogs(join(root, 'app/src/i18n'))).toEqual([]);
  });
});
