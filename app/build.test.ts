// @vitest-environment node
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import type { Rolldown } from 'vite';
import { build } from 'vite';
import { afterAll, beforeAll, expect, test } from 'vitest';
import en from './src/i18n/en.json' with { type: 'json' };
import pl from './src/i18n/pl.json' with { type: 'json' };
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

const productionDir = mkdtempSync(join(tmpdir(), 'app-build-production-'));
let productionOutput: Rolldown.RolldownOutput;

function buildTo(dir: string): Promise<Rolldown.RolldownOutput> {
  return build({
    configFile: `${appRoot}vite.config.ts`,
    root: appRoot,
    logLevel: 'silent',
    build: { outDir: dir, emptyOutDir: true },
  }) as Promise<Rolldown.RolldownOutput>;
}

function chunkCode(result: Rolldown.RolldownOutput): string {
  return result.output.flatMap((item) => (item.type === 'chunk' ? [item.code] : [])).join('\n');
}

beforeAll(async () => {
  output = await buildTo(outDir);
  const target = process.env.VITE_TARGET;
  process.env.VITE_TARGET = 'production';
  try {
    productionOutput = await buildTo(productionDir);
  } finally {
    if (target === undefined) delete process.env.VITE_TARGET;
    else process.env.VITE_TARGET = target;
  }
}, 0);

afterAll(() => {
  rmSync(outDir, { recursive: true, force: true });
  rmSync(productionDir, { recursive: true, force: true });
});

test('the default build has the Performance SDK', () => {
  expect(chunkCode(output).includes('fireperf')).toBe(true);
});

test('a production build has no Performance SDK', () => {
  expect(chunkCode(productionOutput).includes('fireperf')).toBe(false);
});

test('the default build has the reCAPTCHA Enterprise provider', () => {
  expect(chunkCode(output).includes('exchangeRecaptchaEnterpriseToken')).toBe(true);
});

test('a production build has no reCAPTCHA Enterprise provider', () => {
  expect(chunkCode(productionOutput).includes('exchangeRecaptchaEnterpriseToken')).toBe(false);
});

test('the build hides the reCAPTCHA badge', () => {
  const css = output.output.flatMap((item) => (item.type === 'asset' && item.fileName.endsWith('.css') ? [String(item.source)] : [])).join('\n');
  expect(css).toMatch(/\.grecaptcha-badge\s*\{\s*visibility:\s*hidden/);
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

test('the page holds the loading text of every catalog', () => {
  const html = assetSource(output, 'index.html');
  expect(html).toContain(en['loading.text']);
  expect(html).toContain(pl['loading.text']);
});

function bootPage(languages: string[]): { text: string; lang: string } {
  const script = /<script>([\s\S]*?)<\/script>/.exec(assetSource(output, 'index.html'))?.[1];
  if (script === undefined) throw new Error('missing inline script');
  const status = { textContent: en['loading.text'] };
  const document = { documentElement: { lang: 'en' }, querySelector: () => status };
  runInNewContext(script, { document, navigator: { languages, language: languages[0] } });
  return { text: status.textContent, lang: document.documentElement.lang };
}

test('the inline script shows the pl loading text and sets lang pl for a Polish browser', () => {
  expect(bootPage(['pl-PL'])).toEqual({ text: pl['loading.text'], lang: 'pl' });
});

test('the inline script keeps the en loading text and lang en for an unsupported browser language', () => {
  expect(bootPage(['de-DE'])).toEqual({ text: en['loading.text'], lang: 'en' });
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

test('the manifest lists the 192, 512 and maskable icons', () => {
  const { icons } = JSON.parse(assetSource(output, 'manifest.webmanifest')) as {
    icons: { src: string; sizes: string; type: string; purpose?: string }[];
  };
  expect(icons).toEqual(
    expect.arrayContaining([
      { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml' },
    ]),
  );
  for (const icon of icons) expect(existsSync(join(outDir, icon.src))).toBe(true);
});

test('the page links the apple touch icon', () => {
  const html = assetSource(output, 'index.html');
  expect(html).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png">');
  expect(existsSync(join(outDir, 'apple-touch-icon.png'))).toBe(true);
});

test('the page links the svg icon', () => {
  expect(assetSource(output, 'index.html')).toContain('<link rel="icon" href="/icon.svg" type="image/svg+xml">');
});

test('the precache lists the icons', () => {
  const sw = readFileSync(join(outDir, 'sw.js'), 'utf8');
  for (const name of ['icon.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png']) expect(sw).toContain(name);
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
  expect(chunks.flatMap((chunk) => chunk.dynamicImports.filter((name) => name !== chunk.fileName))).toEqual([]);
});

test('the service worker skips waiting on request', () => {
  expect(readFileSync(join(outDir, 'sw.js'), 'utf8')).toContain('SKIP_WAITING');
});
