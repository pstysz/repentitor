import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkLinks } from './check-docs-links.mjs';

let root;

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

  it('skips backticked paths under docs/superpowers but checks their links', async () => {
    write('docs/superpowers/plans/p.md', 'Creates `docs/later.md`.\n\n[x](gone.md)\n');
    mkdirSync(join(root, 'docs'), { recursive: true });
    const messages = await checkLinks(root);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('gone.md');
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

  it('ignores links inside code fences', async () => {
    write('a.md', '```md\n[x](missing.md)\n```\n');
    expect(await checkLinks(root)).toEqual([]);
  });
});
