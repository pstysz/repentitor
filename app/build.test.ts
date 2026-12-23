// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import type { Rolldown } from 'vite';
import { build } from 'vite';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { legalPages } from './legal-pages.ts';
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

const buildEnvNames = ['LEGAL_CONTROLLER_NAME', 'LEGAL_CONTACT_EMAIL', 'VITE_FCM_VAPID_KEY', 'NODE_ENV'] as const;
const testVapidKey = 'test-vapid-key-for-the-build';

beforeAll(async () => {
  const saved = buildEnvNames.map((name) => [name, process.env[name]] as const);
  process.env.LEGAL_CONTROLLER_NAME = 'Test Controller';
  process.env.LEGAL_CONTACT_EMAIL = 'contact@example.com';
  process.env.VITE_FCM_VAPID_KEY = testVapidKey;
  process.env.NODE_ENV = 'production';
  try {
    output = await buildTo(outDir);
  } finally {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}, 0);

afterAll(() => {
  rmSync(outDir, { recursive: true, force: true });
});

test('the default build has the Performance SDK', () => {
  expect(chunkCode(output).includes('fireperf')).toBe(true);
});

test('the default build has the reCAPTCHA Enterprise provider', () => {
  expect(chunkCode(output).includes('exchangeRecaptchaEnterpriseToken')).toBe(true);
});

test('the default build has the Messaging SDK', () => {
  expect(chunkCode(output).includes('firebase-messaging-database')).toBe(true);
});

test('the build passes the VAPID key outside the env object', () => {
  const code = chunkCode(output);
  const envEntry = new RegExp(`VITE_FCM_VAPID_KEY:\\s*["'\`]${testVapidKey}["'\`]`, 'g');
  const outsideEnv = code.replaceAll(envEntry, '');
  expect(outsideEnv.length).toBeLessThan(code.length);
  expect(outsideEnv.includes(testVapidKey)).toBe(true);
});

test('the build hides the reCAPTCHA badge', () => {
  const css = output.output.flatMap((item) => (item.type === 'asset' && item.fileName.endsWith('.css') ? [String(item.source)] : [])).join('\n');
  expect(css).toMatch(/\.grecaptcha-badge\s*\{\s*visibility:\s*hidden/);
});

test('the band plate never paints the body', () => {
  const css = output.output.flatMap((item) => (item.type === 'asset' && item.fileName.endsWith('.css') ? [String(item.source)] : [])).join('\n');
  expect(css).not.toMatch(/body:has\([^{]*\)\s*\{/);
});

test('the band plate paints only the strip under the status bar', () => {
  const css = output.output.flatMap((item) => (item.type === 'asset' && item.fileName.endsWith('.css') ? [String(item.source)] : [])).join('\n');
  const strips = [...css.matchAll(/body:has\([^{]*\)::?before\s*\{([^}]*)\}/g)].map((match) => match[1] ?? '');
  expect(strips.length).toBeGreaterThan(0);
  const strip = strips.join(';');
  expect(strip).toMatch(/position:\s*fixed/);
  expect(strip).toMatch(/top:\s*var\(--app-top,\s*0(px)?\)/);
  expect(strip).toMatch(/height:\s*env\(safe-area-inset-top,\s*0(px)?\)/);
  expect(strip).toMatch(/pointer-events:\s*none/);
});

test('a dialog scrim starts below the status bar strip', () => {
  const css = output.output.flatMap((item) => (item.type === 'asset' && item.fileName.endsWith('.css') ? [String(item.source)] : [])).join('\n');
  const scrims = [...css.matchAll(/\{([^{}]*)\}/g)]
    .map((match) => match[1] ?? '')
    .filter((rule) => /position:\s*fixed/.test(rule) && /background:\s*color-mix\(/.test(rule));
  expect(scrims.length).toBeGreaterThan(0);
  for (const scrim of scrims) {
    expect(scrim).toMatch(/top:\s*calc\(var\(--app-top,\s*0(px)?\)\s*\+\s*env\(safe-area-inset-top,\s*0(px)?\)\)/);
  }
});

test('the bottom tab bar paints above the scrolled content', () => {
  const css = output.output.flatMap((item) => (item.type === 'asset' && item.fileName.endsWith('.css') ? [String(item.source)] : [])).join('\n');
  const bars = [...css.matchAll(/\{([^{}]*)\}/g)]
    .map((match) => match[1] ?? '')
    .filter((rule) => /position:\s*sticky/.test(rule) && /bottom:\s*0/.test(rule));
  expect(bars.length).toBeGreaterThan(0);
  for (const bar of bars) expect(bar).toMatch(/z-index:\s*[1-9]/);
});

test('the selected segment takes the on-current focus ring in all three controls', () => {
  const css = output.output.flatMap((item) => (item.type === 'asset' && item.fileName.endsWith('.css') ? [String(item.source)] : [])).join('\n');
  const selectors = /:has\(:checked:focus-visible\)|\[aria-current=["']?page["']?\]:focus-visible/g;
  const rules = [...css.matchAll(selectors)].map((match) => /^[^{]*\{([^}]*)\}/.exec(css.slice(match.index))?.[1] ?? '');
  expect(rules).toHaveLength(3);
  for (const rule of rules) expect(rule).toMatch(/outline-color:\s*var\(--color-on-current\)/);
});

test('the build writes the root package version into the app-version meta', () => {
  const html = assetSource(output, 'index.html');
  expect(html).toContain(`<meta name="app-version" content="${version}">`);
  expect(html).not.toContain('%APP_VERSION%');
});

test('the viewport meta lays the page out to the full screen', () => {
  expect(assetSource(output, 'index.html')).toContain('<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"');
});

test('the page keeps the default iOS status bar style', () => {
  expect(assetSource(output, 'index.html')).not.toContain('apple-mobile-web-app-status-bar-style');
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
  const script = /<script>([\s\S]*?)<\/script>/i.exec(assetSource(output, 'index.html'))?.[1];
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

test('the build writes version.json with the root package version and the commit time of HEAD in ms', () => {
  const seconds = Number(execFileSync('git', ['show', '-s', '--format=%ct', 'HEAD'], { cwd: appRoot, encoding: 'utf8' }));
  expect(seconds * 1000).toBeGreaterThan(Date.parse('2026-01-01T00:00:00+01:00'));
  expect(JSON.parse(assetSource(output, 'version.json'))).toEqual({ version, commitAt: seconds * 1000 });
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

test.skip('the manifest lists the 192, 512 and maskable icons', () => {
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

test('the build carries the Google verification file of the review site host', () => {
  const name = 'googlee99ba6b5c5b31083.html';
  expect(readFileSync(join(outDir, name), 'utf8')).toBe(`google-site-verification: ${name}`);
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

test('the service worker opens the training view on a notification click', () => {
  expect(readFileSync(join(outDir, 'sw.js'), 'utf8')).toContain('/#/training');
});

test('the service worker leaves out the FCM worker SDK', () => {
  expect(readFileSync(join(outDir, 'sw.js'), 'utf8')).not.toContain('FCM_MSG');
});

const legalPagePaths = ['privacy/index.html', 'privacy/pl/index.html', 'terms/index.html', 'terms/pl/index.html'];

function legalVersion(page: string): string | undefined {
  return /<meta name="legal-version" content="([^"]*)">/.exec(page)?.[1];
}

test('the build emits the four legal pages', () => {
  for (const path of legalPagePaths) {
    expect(assetSource(output, path)).not.toBe('');
    expect(existsSync(join(outDir, path))).toBe(true);
  }
});

test('each legal page carries a YYYY-MM-DD legal-version meta', () => {
  for (const path of legalPagePaths) expect(legalVersion(assetSource(output, path))).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});

test('no legal page holds a placeholder', () => {
  for (const path of legalPagePaths) expect(assetSource(output, path)).not.toMatch(/%[A-Z0-9_]+%/);
});

test('the privacy pages hold the controller name and contact email of the build', () => {
  for (const path of ['privacy/index.html', 'privacy/pl/index.html']) {
    expect(assetSource(output, path)).toContain('Test Controller');
    expect(assetSource(output, path)).toContain('contact@example.com');
  }
});

test('the terms pages hold the contact email of the build', () => {
  for (const path of ['terms/index.html', 'terms/pl/index.html']) expect(assetSource(output, path)).toContain('contact@example.com');
});

test('the en and pl pages of each text carry the same version', () => {
  expect(legalVersion(assetSource(output, 'privacy/pl/index.html'))).toBe(legalVersion(assetSource(output, 'privacy/index.html')));
  expect(legalVersion(assetSource(output, 'terms/pl/index.html'))).toBe(legalVersion(assetSource(output, 'terms/index.html')));
});

test('each legal page links the app and the page of the other language', () => {
  const otherLanguage = {
    'privacy/index.html': '/privacy/pl/',
    'privacy/pl/index.html': '/privacy/',
    'terms/index.html': '/terms/pl/',
    'terms/pl/index.html': '/terms/',
  };
  for (const [path, href] of Object.entries(otherLanguage)) {
    expect(assetSource(output, path)).toContain('href="/"');
    expect(assetSource(output, path)).toContain(`href="${href}"`);
  }
});

test('each legal page sets the lang of its language', () => {
  expect(assetSource(output, 'privacy/index.html')).toContain('<html lang="en">');
  expect(assetSource(output, 'privacy/pl/index.html')).toContain('<html lang="pl">');
  expect(assetSource(output, 'terms/index.html')).toContain('<html lang="en">');
  expect(assetSource(output, 'terms/pl/index.html')).toContain('<html lang="pl">');
});

test('the legal pages load no script and no font file', () => {
  for (const path of legalPagePaths) {
    expect(assetSource(output, path)).not.toContain('<script');
    expect(assetSource(output, path)).not.toContain('@font-face');
  }
});

test('each legal page shows a focus ring on links and follows the colour scheme', () => {
  for (const path of legalPagePaths) {
    expect(assetSource(output, path)).toContain('a:focus-visible');
    expect(assetSource(output, path)).toContain('color-scheme: light dark');
  }
});

test('the service worker navigation fallback skips the legal pages', () => {
  const sw = readFileSync(join(outDir, 'sw.js'), 'utf8');
  expect(sw).toContain('/^\\/privacy/');
  expect(sw).toContain('/^\\/terms/');
});

test('the service worker navigation fallback skips the auth handler', () => {
  const sw = readFileSync(join(outDir, 'sw.js'), 'utf8');
  expect(sw).toContain('/^\\/__\\//');
});

test('the precache leaves out the legal pages', () => {
  const sw = readFileSync(join(outDir, 'sw.js'), 'utf8');
  for (const path of legalPagePaths) expect(sw).not.toContain(path);
});

const controllerEnv = { LEGAL_CONTROLLER_NAME: 'Test Controller', LEGAL_CONTACT_EMAIL: 'contact@example.com' };

function fragment(version: string, body = '<p>%LEGAL_CONTROLLER_NAME% %LEGAL_CONTACT_EMAIL%</p>'): string {
  return `<meta name="legal-version" content="${version}">\n${body}\n`;
}

function fakeFragments(overrides: Record<string, string> = {}): (fileName: string) => string {
  const files: Record<string, string> = {
    'privacy.en.html': fragment('2026-01-02'),
    'privacy.pl.html': fragment('2026-01-02'),
    'terms.en.html': fragment('2026-01-03'),
    'terms.pl.html': fragment('2026-01-03'),
    ...overrides,
  };
  return (fileName) => {
    const source = files[fileName];
    if (source === undefined) throw new Error(`no fake fragment ${fileName}`);
    return source;
  };
}

const missingValues = 'LEGAL_CONTROLLER_NAME and LEGAL_CONTACT_EMAIL must be set for the legal pages.';

test('the generator fails without the controller values', () => {
  expect(() => legalPages({}, fakeFragments())).toThrow(missingValues);
});

test('the generator fails on an empty controller value', () => {
  expect(() => legalPages({ ...controllerEnv, LEGAL_CONTACT_EMAIL: '' }, fakeFragments())).toThrow(missingValues);
});

test('an emulator build fills the fixed test values', () => {
  const pages = legalPages({ VITE_EMULATORS: '1' }, fakeFragments());
  expect(pages.map((page) => page.fileName).sort()).toEqual(legalPagePaths.slice().sort());
  for (const page of pages) {
    expect(page.source).toContain('Emulator Controller');
    expect(page.source).toContain('emulator@example.com');
  }
});

test('an emulator build fills the fixed test values even when the controller values are set', () => {
  const env = { VITE_EMULATORS: '1', LEGAL_CONTROLLER_NAME: 'Set Controller', LEGAL_CONTACT_EMAIL: 'set@example.com' };
  for (const page of legalPages(env, fakeFragments())) {
    expect(page.source).toContain('Emulator Controller');
    expect(page.source).toContain('emulator@example.com');
    expect(page.source).not.toContain('Set Controller');
    expect(page.source).not.toContain('set@example.com');
  }
});

test('the generator fails when the en and pl versions of a text differ', () => {
  expect(() => legalPages(controllerEnv, fakeFragments({ 'terms.pl.html': fragment('2026-01-04') }))).toThrow(/terms/);
});

test('the generator fails on a version that is not a YYYY-MM-DD date', () => {
  const read = fakeFragments({ 'privacy.en.html': fragment('2026-1-2'), 'privacy.pl.html': fragment('2026-1-2') });
  expect(() => legalPages(controllerEnv, read)).toThrow(/YYYY-MM-DD/);
});

test('the generator fails on a fragment without the legal-version meta', () => {
  expect(() => legalPages(controllerEnv, fakeFragments({ 'privacy.en.html': '<p>No version</p>\n' }))).toThrow(/legal-version/);
});

test('the generator fails on a placeholder left after filling', () => {
  const read = fakeFragments({ 'privacy.en.html': fragment('2026-01-02', '<p>%LEGAL_POSTAL_ADDRESS%</p>') });
  expect(() => legalPages(controllerEnv, read)).toThrow(/%LEGAL_POSTAL_ADDRESS%/);
});

test('the generator escapes the controller values', () => {
  const pages = legalPages({ ...controllerEnv, LEGAL_CONTROLLER_NAME: 'A & B <C>' }, fakeFragments());
  for (const page of pages) {
    expect(page.source).toContain('A &amp; B &lt;C&gt;');
    expect(page.source).not.toContain('<C>');
  }
});

test('the generator fills a controller value with a dollar sign as written', () => {
  const pages = legalPages({ ...controllerEnv, LEGAL_CONTROLLER_NAME: 'Pay $& Co' }, fakeFragments());
  for (const page of pages) expect(page.source).toContain('Pay $&amp; Co');
});
