import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';

const hook = vi.hoisted(() => ({ path: '', live: '' }));

vi.mock('node:fs', async (importOriginal) => {
  const fs = /** @type {typeof import('node:fs')} */ (await importOriginal());
  return {
    ...fs,
    /**
     * @param {string} path
     * @param {...any} rest
     */
    readFileSync: (path, ...rest) => {
      const text = fs.readFileSync(path, ...rest);
      if (path === hook.path && hook.live) {
        fs.writeFileSync(path, hook.live);
        hook.live = '';
      }
      return text;
    },
  };
});

const { withNamedLock } = await import('./flow.mjs');

it('keeps a lock that another waiter took over from a dead holder', () => {
  const root = mkdtempSync(join(tmpdir(), 'flow-race-'));
  mkdirSync(join(root, 'locks'));
  const path = join(root, 'locks', 'main.json');
  const { pid } = spawnSync(process.execPath, ['-e', '']);
  writeFileSync(path, JSON.stringify({ issue: 3, branch: 'chore/3-x', pid, at: '2026-11-27T10:00:00.000Z' }));
  const live = { issue: 4, branch: 'chore/4-x', pid: process.ppid, at: '2026-11-27T10:00:01.000Z' };
  hook.path = path;
  hook.live = JSON.stringify(live);
  let ran = false;
  expect(() =>
    withNamedLock(
      root,
      'main',
      { issue: 7, branch: 'chore/7-x' },
      () => {
        ran = true;
      },
      { waitMs: 50, pollMs: 10 },
    ),
  ).toThrow('lock main held by #4 chore/4-x');
  expect(ran).toBe(false);
  expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(live);
});
