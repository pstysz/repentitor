// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import type { Rolldown } from 'vite';
import { build } from 'vite';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { contentPolicy, emulatorPorts, LEGAL_PAGE_POLICY } from './content-policy.ts';
import { legalPages } from './legal-pages.ts';
import { RECAPTCHA_ENTERPRISE_SCRIPT } from './src/boot/app-check.ts';
import { BootError } from './src/boot/firebase-config.ts';
import en from './src/i18n/en.json' with { type: 'json' };
import pl from './src/i18n/pl.json' with { type: 'json' };
import { GOOGLE_API_SCRIPT, GOOGLE_IDENTITY_SCRIPT } from './src/profile/picker.ts';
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

const buildEnvNames = ['LEGAL_CONTROLLER_NAME', 'LEGAL_CONTACT_EMAIL', 'VITE_FCM_VAPID_KEY', 'VITE_FIREBASE_CONFIG', 'NODE_ENV'] as const;
const testVapidKey = 'test-vapid-key-for-the-build';
const testFirebaseConfig = JSON.stringify({
  apiKey: 'test-api-key',
  authDomain: 'auth.example.com',
  projectId: 'test-project',
  appId: 'test-app',
  messagingSenderId: '1234567890',
});

beforeAll(async () => {
  const saved = buildEnvNames.map((name) => [name, process.env[name]] as const);
  process.env.LEGAL_CONTROLLER_NAME = 'Test Controller';
  process.env.LEGAL_CONTACT_EMAIL = 'contact@example.com';
  process.env.VITE_FCM_VAPID_KEY = testVapidKey;
  process.env.VITE_FIREBASE_CONFIG = testFirebaseConfig;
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

type HostingTarget = { target: string; headers?: { source?: string; headers: { key: string; value: string }[] }[] };

const firebaseJson = JSON.parse(readFileSync(new URL('../firebase.json', import.meta.url), 'utf8')) as {
  hosting: HostingTarget[];
  emulators: Record<'auth' | 'firestore' | 'functions', { port: number }>;
};
const configEnv = { VITE_FIREBASE_CONFIG: testFirebaseConfig };
const emulatorEnv = { VITE_EMULATORS: '1' };
const policyMeta = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/g;

function directives(policy: string): Record<string, string[]> {
  return Object.fromEntries(
    policy.split('; ').map((directive) => {
      const [name = '', ...sources] = directive.split(' ');
      return [name, sources];
    }),
  );
}

function pagePolicy(html: string): string {
  const metas = [...html.matchAll(policyMeta)];
  expect(metas).toHaveLength(1);
  return metas[0]?.[1] ?? '';
}

function allows(sources: string[], url: string): boolean {
  const { origin, pathname } = new URL(url);
  return sources.some((source) => {
    if (!source.startsWith('https://')) return false;
    const allowed = new URL(source);
    if (allowed.origin !== origin) return false;
    if (!source.slice('https://'.length).includes('/')) return true;
    return allowed.pathname.endsWith('/') ? pathname.startsWith(allowed.pathname) : pathname === allowed.pathname;
  });
}

test('the content policy of a build names the auth domain and the functions host of its config', () => {
  expect(directives(contentPolicy(configEnv, emulatorPorts(), ['abc=']))).toEqual({
    'default-src': ["'self'"],
    'script-src': [
      "'self'",
      "'sha256-abc='",
      'https://www.google.com/recaptcha/',
      'https://www.gstatic.com/recaptcha/',
      'https://apis.google.com',
      'https://accounts.google.com/gsi/client',
    ],
    'style-src': ["'self'", "'unsafe-inline'", 'https://accounts.google.com/gsi/style'],
    'img-src': ["'self'"],
    'font-src': ["'self'"],
    'connect-src': [
      "'self'",
      'https://*.googleapis.com',
      `https://${FUNCTIONS_REGION}-test-project.cloudfunctions.net`,
      'https://www.google.com/recaptcha/',
      'https://accounts.google.com/gsi/',
    ],
    'frame-src': [
      'https://auth.example.com',
      'https://www.google.com/recaptcha/',
      'https://recaptcha.google.com/recaptcha/',
      'https://accounts.google.com/gsi/',
      'https://docs.google.com',
    ],
    'worker-src': ["'self'"],
    'manifest-src': ["'self'"],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
  });
});

test('the content policy covers each script URL that the app loads', () => {
  const scriptSources = directives(contentPolicy(configEnv, emulatorPorts(), []))['script-src'] ?? [];
  for (const url of [RECAPTCHA_ENTERPRISE_SCRIPT, GOOGLE_API_SCRIPT, GOOGLE_IDENTITY_SCRIPT]) expect(allows(scriptSources, url), url).toBe(true);
  expect(allows(scriptSources, 'https://accounts.google.com/o/oauth2/auth')).toBe(false);
});

test('the script sources hold no unsafe-inline and no unsafe-eval', () => {
  const policies = [
    contentPolicy(configEnv, emulatorPorts(), ['abc=']),
    contentPolicy(emulatorEnv, emulatorPorts(), ['abc=']),
    pagePolicy(assetSource(output, 'index.html')),
  ];
  for (const policy of policies) {
    const { 'script-src': scriptSources, 'default-src': defaultSources } = directives(policy);
    expect(scriptSources).toContain("'self'");
    for (const sources of [scriptSources, defaultSources]) {
      expect(sources).not.toContain("'unsafe-inline'");
      expect(sources).not.toContain("'unsafe-eval'");
      expect(sources).not.toContain('*');
    }
  }
});

test('the content policy of an emulator build names the emulator ports of firebase.json', () => {
  const { auth, firestore, functions } = firebaseJson.emulators;
  expect(emulatorPorts()).toEqual({ auth: auth.port, firestore: firestore.port, functions: functions.port });
  const policy = directives(contentPolicy({ ...configEnv, ...emulatorEnv }, { auth: 1001, firestore: 1002, functions: 1003 }, []));
  expect(policy['frame-src']?.[0]).toBe('http://127.0.0.1:1001');
  expect(policy['connect-src']).toEqual([
    "'self'",
    'https://*.googleapis.com',
    'http://127.0.0.1:1003',
    'https://www.google.com/recaptcha/',
    'https://accounts.google.com/gsi/',
    'http://127.0.0.1:1002',
    'http://127.0.0.1:1001',
  ]);
  expect(JSON.stringify(policy)).not.toContain('example.com');
  expect(JSON.stringify(policy)).not.toContain('cloudfunctions.net');
});

test('a build that is no emulator build fails without the Firebase config', () => {
  expect(() => contentPolicy({}, emulatorPorts(), [])).toThrow(BootError);
  expect(() => contentPolicy({ VITE_FIREBASE_CONFIG: '{"projectId":"test-project"}' }, emulatorPorts(), [])).toThrow(BootError);
  expect(() => contentPolicy({ VITE_EMULATORS: '0' }, emulatorPorts(), [])).toThrow(BootError);
});

test('the page holds the content policy before its first script, style and link', () => {
  const html = assetSource(output, 'index.html');
  expect(html).toMatch(/<meta charset="UTF-8" \/>\s*<meta http-equiv="Content-Security-Policy" content="[^"]+">/);
  const meta = html.indexOf('<meta http-equiv="Content-Security-Policy"');
  for (const tag of ['<script', '<style', '<link']) expect(html.indexOf(tag), tag).toBeGreaterThan(meta);
  expect(readFileSync(join(outDir, 'index.html'), 'utf8')).toBe(html);
});

test('the content policy holds the hash of each inline script of the page', () => {
  const html = assetSource(output, 'index.html');
  const inlineScripts = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map((match) => match[1] ?? '');
  expect(inlineScripts).toHaveLength(1);
  const hashes = inlineScripts.map((script) => createHash('sha256').update(script).digest('base64'));
  expect(pagePolicy(html)).toBe(contentPolicy(configEnv, emulatorPorts(), hashes));
  for (const hash of hashes) expect(directives(pagePolicy(html))['script-src']).toContain(`'sha256-${hash}'`);
});

const responseHeaders = [
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
];

test('each hosting target sends the same five response headers', () => {
  expect(firebaseJson.hosting.map((entry) => entry.target)).toEqual(['app', 'review']);
  for (const entry of firebaseJson.hosting) {
    expect(entry.headers).toHaveLength(1);
    expect(entry.headers?.[0]?.headers).toEqual(responseHeaders);
  }
});

test('the response headers leave out the reserved paths', () => {
  for (const entry of firebaseJson.hosting) expect(entry.headers?.map((rule) => rule.source)).toEqual(['!/__/**']);
});

test('the hosting config sets no opener policy and holds no host name', () => {
  const hosting = JSON.stringify(firebaseJson.hosting);
  expect(hosting.toLowerCase()).not.toContain('cross-origin-opener-policy');
  expect(hosting).not.toMatch(/:\/\/|[a-z0-9-]+\.[a-z]{2,}/i);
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

test('each legal page holds a content policy that loads only its own styles and icon', () => {
  expect(LEGAL_PAGE_POLICY).toBe("default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; form-action 'none'");
  for (const path of legalPagePaths) {
    const page = assetSource(output, path);
    expect(pagePolicy(page)).toBe(LEGAL_PAGE_POLICY);
    expect(page).toMatch(/<meta charset="UTF-8">\s*<meta http-equiv="Content-Security-Policy"/);
    const meta = page.indexOf('<meta http-equiv="Content-Security-Policy"');
    for (const tag of ['<style', '<link']) expect(page.indexOf(tag), tag).toBeGreaterThan(meta);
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
