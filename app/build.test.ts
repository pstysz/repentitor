// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Rolldown } from 'vite';
import { build } from 'vite';
import { afterAll, beforeAll, expect, test } from 'vitest';
import en from './src/i18n/en.json' with { type: 'json' };
import { tokens } from './src/theme/tokens.generated.ts';

const appRoot = fileURLToPath(new URL('.', import.meta.url));
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  version: string;
};

const outDir = mkdtempSync(join(tmpdir(), 'app-build-'));
let output: Rolldown.RolldownOutput;

function assetSource(result: Rolldown.RolldownOutput, fileName: string): string {
  const asset = result.output.find((item) => item.fileName === fileName);
  if (asset?.type !== 'asset') throw new Error(`missing asset ${fileName}`);
  return typeof asset.source === 'string' ? asset.source : new TextDecoder().decode(asset.source);
}

beforeAll(async () => {
  output = (await build({
    configFile: `${appRoot}vite.config.ts`,
    root: appRoot,
    logLevel: 'silent',
    build: { outDir, emptyOutDir: true },
  })) as Rolldown.RolldownOutput;
});

afterAll(() => {
  rmSync(outDir, { recursive: true, force: true });
});

test('the build writes the root package version into the app-version meta', () => {
  const html = assetSource(output, 'index.html');
  expect(html).toContain(`<meta name="app-version" content="${version}">`);
  expect(html).not.toContain('%APP_VERSION%');
});

test('the page holds the loading placeholder before any script runs', () => {
  expect(assetSource(output, 'index.html')).toMatch(/<div id="root">\s*<[^>]+role="status"[^>]*>Loading…</);
});

test('the loading placeholder takes its text from the en catalog', () => {
  expect(assetSource(output, 'index.html')).toContain(`>${en['loading.text']}</p>`);
});

test('the build writes version.json with the root package version', () => {
  expect(JSON.parse(assetSource(output, 'version.json'))).toEqual({ version });
});

test('the loading placeholder takes its colours from the tokens', () => {
  const html = assetSource(output, 'index.html');
  expect(html).toContain(tokens.colors.light.bg);
  expect(html).toContain(tokens.colors.dark.bg);
  expect(html).not.toMatch(/%[A-Z0-9_]+%/);
});

test('the build writes the manifest', () => {
  expect(JSON.parse(assetSource(output, 'manifest.webmanifest'))).toMatchObject({
    display: 'standalone',
    name: 'RepENtitor',
    theme_color: tokens.colors.light['line-items-plate'],
  });
});

test('the build writes the service worker', () => {
  expect(readFileSync(join(outDir, 'sw.js'), 'utf8')).not.toBe('');
});

test('the precache leaves out version.json', () => {
  expect(readFileSync(join(outDir, 'sw.js'), 'utf8')).not.toContain('version.json');
});

test('the build emits one JavaScript chunk', () => {
  const chunks = output.output.filter((item) => item.type === 'chunk');
  expect(chunks).toHaveLength(1);
  expect(chunks.flatMap((chunk) => chunk.dynamicImports)).toEqual([]);
});

test('the service worker skips waiting on request', () => {
  expect(readFileSync(join(outDir, 'sw.js'), 'utf8')).toContain('SKIP_WAITING');
});
