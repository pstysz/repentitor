import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkLinks } from './check-docs-links.mjs';

/** @type {string} */
let root;

/**
 * @param {string} path
 * @param {string} content
 */
function write(path, content) {
  const full = join(root, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'docs-links-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('checkLinks', () => {
  it('reports a missing relative file', async () => {
    write('a.md', 'intro\n\n[x](missing.md)\n');
    const messages = await checkLinks(root);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('a.md:3');
    expect(messages[0]).toContain('missing.md');
  });

  it('accepts a relative file that exists', async () => {
    write('a.md', '[x](docs/b.md)\n');
    write('docs/b.md', '# B\n');
    expect(await checkLinks(root)).toEqual([]);
  });

  it('reports a missing anchor', async () => {
    write('a.md', '[x](b.md#nope)\n');
    write('b.md', '# Real\n');
    const messages = await checkLinks(root);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('#nope');
  });

  it('resolves a GitHub anchor with punctuation', async () => {
    write('a.md', '[x](b.md#features-version-6-2026-11-02)\n');
    write('b.md', '## Features (version 6, 2026-11-02)\n');
    expect(await checkLinks(root)).toEqual([]);
  });

  it('resolves an anchor in the same file and numbers duplicate headings', async () => {
    write('a.md', '# Top\n\n## Same\n\n## Same\n\n[x](#same) [y](#same-1) [z](#same-2)\n');
    const messages = await checkLinks(root);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('#same-2');
  });

  it('keeps underscores and hyphens and ignores headings in code fences', async () => {
    write('a.md', '[x](b.md#snake_case-name) [y](b.md#fenced)\n');
    write('b.md', '## snake_case-name\n\n```sh\n# fenced\n```\n');
    const messages = await checkLinks(root);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('#fenced');
  });

  it('reports a missing backticked repository path', async () => {
    write('a.md', 'See `packages/nope.ts` here.\n');
    mkdirSync(join(root, 'packages'));
    const messages = await checkLinks(root);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('packages/nope.ts');
  });

  it('accepts a backticked path that exists', async () => {
    write('a.md', 'See `packages/core/src/index.ts` and `packages/core/`.\n');
    write('packages/core/src/index.ts', '');
    expect(await checkLinks(root)).toEqual([]);
  });

  it('ignores backticked globs, placeholders and URLs', async () => {
    write(
      'a.md',
      ['`**/*.md` `<APP_DOMAIN>` `students/{uid}` `https://example.com/x/y`', '[x](https://example.com/a) [y](mailto:a@b.c)', ''].join('\n'),
    );
    expect(await checkLinks(root)).toEqual([]);
  });

  it('ignores a backticked token whose first segment is not at the root', async () => {
    write('a.md', 'Call `users/profile` and `functions/index.ts`.\n');
    expect(await checkLinks(root)).toEqual([]);
  });

  it('skips backticked paths under docs/specs but checks their links', async () => {
    write('docs/specs/p.md', 'Creates `docs/later.md`.\n\n[x](gone.md)\n');
    mkdirSync(join(root, 'docs'), { recursive: true });
    const messages = await checkLinks(root);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('gone.md');
  });

  it('reports Markdown under docs/superpowers', async () => {
    write('docs/superpowers/specs/x.md', '# X\n\nA spec.\n');
    const messages = await checkLinks(root);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('docs/superpowers/specs/x.md');
  });

  it('skips backticked paths in docs/roadmap.md but checks its links', async () => {
    write('docs/roadmap.md', 'Adds `docs/later.md` and `.claude/rules/data.md`.\n\n[x](gone.md)\n');
    mkdirSync(join(root, '.claude'), { recursive: true });
    const messages = await checkLinks(root);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('gone.md');
  });

  it('skips ignored directories', async () => {
    for (const dir of ['node_modules/x', 'private', '.superpowers/sdd', '.claude/worktrees/w']) {
      write(`${dir}/a.md`, '[x](missing.md)\n');
    }
    expect(await checkLinks(root)).toEqual([]);
  });

  it('does not check Markdown under .impeccable/', async () => {
    mkdirSync(join(root, 'packages'));
    write('.impeccable/critique/report.md', '[x](missing.md)\n\n`packages/nope.ts:12`\n');
    expect(await checkLinks(root)).toEqual([]);
  });

  it('ignores links inside code fences', async () => {
    write('a.md', '```md\n[x](missing.md)\n```\n');
    expect(await checkLinks(root)).toEqual([]);
  });

  it('reports an undecodable link without throwing', async () => {
    write('x.md', 'intro\n[x](a#50%-rule)\n');
    const messages = await checkLinks(root);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('x.md:2');
    expect(messages[0]).toContain('a#50%-rule');
  });

  it('reports an undecodable anchor of an existing file and an undecodable path', async () => {
    write('a.md', '# 50 rule\n');
    write('x.md', '[x](a.md#50%-rule)\n[y](50%.md)\n');
    const messages = await checkLinks(root);
    expect(messages).toHaveLength(2);
    expect(messages[0]).toContain('x.md:1');
    expect(messages[1]).toContain('x.md:2');
  });

  it('decodes a root-absolute link', async () => {
    write('x.md', '[x](/docs/my%20file.md)\n');
    write('docs/my file.md', '# My\n');
    expect(await checkLinks(root)).toEqual([]);
  });

  it('decodes a relative link and its anchor', async () => {
    write('x.md', '[x](docs/my%20file.md#caf%C3%A9)\n');
    write('docs/my file.md', '# Café\n');
    expect(await checkLinks(root)).toEqual([]);
  });
});

describe('command line', () => {
  it('runs the check when started through a symlink', () => {
    mkdirSync(join(root, 'repo/tools'), { recursive: true });
    copyFileSync(resolve(dirname(fileURLToPath(import.meta.url)), 'check-docs-links.mjs'), join(root, 'repo/tools/check-docs-links.mjs'));
    copyFileSync(resolve(dirname(fileURLToPath(import.meta.url)), 'main-module.mjs'), join(root, 'repo/tools/main-module.mjs'));
    write('repo/a.md', '[x](missing.md)\n');
    mkdirSync(join(root, 'bin'));
    const link = join(root, 'bin/check.mjs');
    symlinkSync(join(root, 'repo/tools/check-docs-links.mjs'), link);
    const result = spawnSync(process.execPath, [link], { encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('a.md:1: broken link target missing.md');
  });
});
