import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createHerdrRunner } from './herdr.mjs';
import { createPrintRunner } from './print.mjs';
import { createTmuxRunner } from './tmux.mjs';

const touched = vi.hoisted(() => /** @type {string[]} */ ([]));

vi.mock('node:fs', async (importOriginal) => {
  const fs = /** @type {Record<string, unknown>} */ (await importOriginal());
  return Object.fromEntries(
    Object.entries(fs).map(([key, value]) =>
      typeof value === 'function' && key !== 'default'
        ? [
            key,
            (/** @type {unknown[]} */ ...args) => {
              if (String(args[0]).includes('groups.json')) touched.push(String(args[0]));
              return value(...args);
            },
          ]
        : [key, value],
    ),
  );
});

const worker = { name: 'w-1', folder: '/tmp/a', prompt: 'go', group: { key: 'issue:540', name: 'Runner groups' } };
const exec = {
  read: () => JSON.stringify({ labels: { 'room.label': 'space-9' } }),
  write: (/** @type {string[]} */ command) => (command[0] === 'herdr-app' ? JSON.stringify({ terminal: 'term-1' }) : '%7'),
};

describe('runner adapters with a group', () => {
  it('take the group from the start call and read no groups.json', () => {
    createHerdrRunner(exec, 'room.label', 't-1').start(worker);
    createTmuxRunner(exec).start(worker);
    createPrintRunner(() => undefined).start(worker);
    expect(touched).toEqual([]);
  });

  it('import neither the flow state module nor groups.json', () => {
    for (const file of ['herdr.mjs', 'tmux.mjs', 'print.mjs', 'worker.mjs']) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8');
      expect(source).not.toMatch(/groups\.json|flow\.mjs|readGroups/);
    }
  });
});
