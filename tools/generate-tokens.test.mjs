import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseFrontmatter, parseLayout, renderTokens } from './generate-tokens.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** @param {string} path */
const read = (path) => readFileSync(join(root, path), 'utf8');

describe('parseFrontmatter', () => {
  it('parses nested maps and unquoted numbers', () => {
    const markdown = '---\ntypography:\n  prompt:\n    fontWeight: 800\n    lineHeight: 1.12\n    fontSize: "2rem"\n---\n# Body\n';
    expect(parseFrontmatter(markdown)).toEqual({ typography: { prompt: { fontWeight: 800, lineHeight: 1.12, fontSize: '2rem' } } });
  });

  it('reads only the block between the first two separators', () => {
    expect(parseFrontmatter('---\nname: A\n---\nlater: 1\n---\n')).toEqual({ name: 'A' });
  });
});

describe('parseLayout', () => {
  /** @param {string[]} rows */
  const table = (rows) =>
    `# Design\n\n## Layout\n\nText.\n\n| Token | Value | Use |\n|---|---|---|\n${rows.join('\n')}\n\n## Elevation\n\n| \`late\` | 1 px | x |\n`;

  it('reads the layout tokens from the Layout table', () => {
    const markdown = table([
      '| `space-1` to `space-10` | 4, 8 px | Gaps. |',
      '| `tap` | 44 px | Touch target. |',
      '| List row | 72 px minimum | Rows. |',
      '| `card-max` | 640 px | Column. |',
    ]);
    expect(parseLayout(markdown)).toEqual({ tap: '44px', 'card-max': '640px' });
  });

  it('reads the six layout tokens of DESIGN.md', () => {
    expect(parseLayout(read('DESIGN.md'))).toEqual({
      tap: '44px',
      'control-h': '56px',
      'band-h': '64px',
      'rail-w': '104px',
      'card-max': '640px',
      'admin-max': '960px',
    });
  });

  it('fails on a malformed layout row', () => {
    expect(() => parseLayout(table(['| `tap` | about 44 | Touch target. |']))).toThrow('| `tap` | about 44 | Touch target. |');
  });

  it('fails without a Layout table', () => {
    expect(() => parseLayout('# Design\n\n## Layout\n\nNo table.\n')).toThrow('no Layout table');
  });
});

describe('renderTokens', () => {
  it('emits the layout tokens', () => {
    const output = renderTokens({ colors: {}, typography: {}, rounded: {}, spacing: {} }, { tap: '44px' });
    expect(output).toContain("layout: {\n    tap: '44px',\n  },");
  });

  it('pairs light and dark colours', () => {
    const output = renderTokens({ colors: { bg: '#ffffff', 'bg-dark': '#0d1420' }, typography: {}, rounded: {}, spacing: {} });
    expect(output).toContain("light: {\n      bg: '#ffffff',\n    },");
    expect(output).toContain("dark: {\n      bg: '#0d1420',\n    },");
  });

  it('fails on a colour without a dark pair', () => {
    expect(() => renderTokens({ colors: { 'ok-plate': '#17723f' }, typography: {}, rounded: {}, spacing: {} })).toThrow('ok-plate');
  });

  it('fails on a dark colour without a light pair', () => {
    expect(() => renderTokens({ colors: { 'ok-plate-dark': '#1f6a43' }, typography: {}, rounded: {}, spacing: {} })).toThrow('ok-plate');
  });

  it('skips components', () => {
    const output = renderTokens({ colors: {}, typography: {}, rounded: {}, spacing: {}, components: { button: { textColor: '{colors.ink}' } } });
    expect(output).not.toContain('components');
    expect(output).not.toContain('textColor');
  });

  it('starts with the generated header and ends with as const', () => {
    const output = renderTokens({ colors: {}, typography: {}, rounded: {}, spacing: {} });
    expect(output.startsWith('// Generated from DESIGN.md by `npm run tokens:generate`. Do not edit.\n')).toBe(true);
    expect(output.endsWith('} as const;\n')).toBe(true);
  });

  it('keeps numbers unquoted and quotes keys that are not identifiers', () => {
    const output = renderTokens({
      colors: {},
      typography: { 'body-large': { fontWeight: 500, lineHeight: 1.45 } },
      rounded: {},
      spacing: {},
    });
    expect(output).toContain("'body-large': {");
    expect(output).toContain('fontWeight: 500,');
    expect(output).toContain('lineHeight: 1.45,');
  });
});

describe('generated file', () => {
  it('is current', () => {
    const design = read('DESIGN.md');
    expect(renderTokens(parseFrontmatter(design), parseLayout(design))).toBe(read('app/src/theme/tokens.generated.ts'));
  });
});
