import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { jsonSchema, SCHEMA } from './config.mjs';
import { generateSchema } from './schema.mjs';

const committed = new URL('./config.schema.json', import.meta.url);

/**
 * @param {Record<string, any>} document
 * @param {string} key
 * @returns {Record<string, any> | undefined}
 */
function leafAt(document, key) {
  /** @type {Record<string, any> | undefined} */
  let node = document;
  for (const name of key.split('.')) node = node?.properties?.[name];
  return node;
}

describe('generateSchema', () => {
  it('accepts the committed file', () => {
    expect(generateSchema({ check: true })).toBe(true);
  });

  it('rejects a stale file', () => {
    const outputPath = join(mkdtempSync(join(tmpdir(), 'flow-schema-')), 'config.schema.json');
    writeFileSync(outputPath, '{}\n');
    expect(generateSchema({ outputPath, check: true })).toBe(false);
  });

  it('rejects a missing file', () => {
    const outputPath = join(mkdtempSync(join(tmpdir(), 'flow-schema-')), 'config.schema.json');
    expect(generateSchema({ outputPath, check: true })).toBe(false);
  });

  it('rejects the committed file against a schema with a changed description', () => {
    const schema = SCHEMA.map((entry, index) => (index === 0 ? { ...entry, description: `${entry.description} changed` } : entry));
    expect(generateSchema({ schema, check: true })).toBe(false);
  });

  it('writes a file that then passes the check', () => {
    const outputPath = join(mkdtempSync(join(tmpdir(), 'flow-schema-')), 'config.schema.json');
    expect(generateSchema({ outputPath, check: false })).toBe(true);
    expect(readFileSync(outputPath, 'utf8')).toBe(readFileSync(committed, 'utf8'));
    expect(generateSchema({ outputPath, check: true })).toBe(true);
  });

  it('keeps tools paths out of the file', () => {
    expect(readFileSync(committed, 'utf8')).not.toMatch(/tools\//);
  });
});

describe('jsonSchema', () => {
  const document = jsonSchema();

  it('is a 2020-12 object schema that allows other keys', () => {
    expect(document.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(document.type).toBe('object');
    expect(JSON.stringify(document)).not.toContain('additionalProperties');
  });

  it('holds every key at its dotted path with its description and default', () => {
    for (const entry of SCHEMA) {
      const leaf = leafAt(document, entry.key);
      expect(leaf?.description, entry.key).toContain(entry.description);
      expect(leaf?.default, entry.key).toEqual(entry.default);
    }
  });

  it('requires the keys without a default and the groups that hold them', () => {
    expect(document.required).toContain('baseRef');
    expect(document.required).toContain('labels');
    expect(document.required).not.toContain('slotCap');
    expect(document.required).not.toContain('activeGroups');
    expect(document.required).not.toContain('herdr');
    expect(document.required).not.toContain('cost');
    const labels = SCHEMA.filter((entry) => entry.key.startsWith('labels.')).map((entry) => ({ ...entry, name: entry.key.slice('labels.'.length) }));
    const requiredLabels = labels.filter((entry) => !entry.optional).map((entry) => entry.name);
    expect(requiredLabels).toHaveLength(3);
    expect(labels.filter((entry) => entry.optional)).toHaveLength(2);
    expect(document.properties.labels.required).toEqual(requiredLabels);
    expect(document.properties.cost.required).toBeUndefined();
  });

  it('types integers with their bounds', () => {
    expect(leafAt(document, 'idleWakeMinutes')).toMatchObject({ type: 'integer', minimum: 1, maximum: 9 });
    expect(leafAt(document, 'slotCap')).toMatchObject({ type: 'integer', minimum: 1 });
    expect(leafAt(document, 'slotCap')).not.toHaveProperty('maximum');
  });

  it('types strings, paths, zones and lists', () => {
    expect(leafAt(document, 'baseRef')).toMatchObject({ type: 'string', minLength: 1 });
    expect(leafAt(document, 'planDir')).toMatchObject({ type: 'string', minLength: 1, pattern: '^[^/]' });
    expect(leafAt(document, 'cost.timeZone')).toMatchObject({ type: 'string' });
    expect(leafAt(document, 'adapters.runner')).toMatchObject({ enum: ['herdr', 'tmux', 'print'] });
  });

  it('types labelCaps as an optional object', () => {
    expect(leafAt(document, 'labelCaps')).toEqual({
      type: 'object',
      description: 'Most slots that the issues of a tracker label hold at once, per label',
    });
    expect(document.required).not.toContain('labelCaps');
  });

  it('says activeGroups defaults to slotCap', () => {
    const leaf = leafAt(document, 'activeGroups');
    expect(leaf?.description).toContain('slotCap');
    expect(leaf).not.toHaveProperty('default');
  });
});
