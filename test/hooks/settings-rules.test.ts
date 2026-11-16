import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const settings = JSON.parse(readFileSync(join(root, '.claude/settings.json'), 'utf8')) as {
  permissions: { ask: string[]; deny: string[] };
};

it('every Edit path rule matches at any depth', () => {
  const editRules = [...settings.permissions.ask, ...settings.permissions.deny].filter((rule) => rule.startsWith('Edit('));
  expect(editRules.length).toBeGreaterThan(0);
  expect(editRules.filter((rule) => !rule.startsWith('Edit(/**/'))).toEqual([]);
});
