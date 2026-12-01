import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect, type Page, test } from '@playwright/test';

type PageOptions = {
  baseURL: string | undefined;
  locale: string | undefined;
  timezoneId: string | undefined;
  channel: string | undefined;
};

const withInstallablePage = async (options: PageOptions, body: (page: Page) => Promise<void>): Promise<void> => {
  const folder = mkdtempSync(join(tmpdir(), 'installability-'));
  const launchOptions = Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined));
  const context = await chromium.launchPersistentContext(folder, launchOptions);
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    await body(page);
  } finally {
    await context.close();
    rmSync(folder, { recursive: true, force: true });
  }
};

const activeWorker = (page: Page): Promise<{ state: string | undefined; scope: string }> =>
  page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    const active = registration.active;
    if (active && active.state !== 'activated') {
      await new Promise<void>((resolve) => {
        active.addEventListener('statechange', () => {
          if (active.state === 'activated') resolve();
        });
      });
    }
    return { state: registration.active?.state, scope: registration.scope };
  });

test('the app is installable signed out', async ({ baseURL, locale, timezoneId, channel }) => {
  await withInstallablePage({ baseURL, locale, timezoneId, channel }, async (page) => {
    await page.goto('/');
    const worker = await activeWorker(page);
    expect(worker.state).toBe('activated');
    const cdp = await page.context().newCDPSession(page);
    const manifest = await cdp.send('Page.getAppManifest');
    expect(manifest.errors).toEqual([]);
    const data = JSON.parse(manifest.data ?? '{}');
    for (const field of ['name', 'short_name', 'start_url']) expect(data[field]).toEqual(expect.stringMatching(/\S/));
    expect(data.display).toBe('standalone');
    expect(data.icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sizes: '192x192', type: 'image/png', purpose: 'any' }),
        expect.objectContaining({ sizes: '512x512', type: 'image/png', purpose: 'any' }),
        expect.objectContaining({ sizes: '512x512', type: 'image/png', purpose: 'maskable' }),
      ]),
    );
    expect(new URL(data.start_url, manifest.url).href.startsWith(worker.scope)).toBe(true);
    expect((await cdp.send('Page.getInstallabilityErrors')).installabilityErrors).toEqual([]);
  });
});

test('a browser display manifest is not installable', async ({ baseURL, locale, timezoneId, channel }) => {
  await withInstallablePage({ baseURL, locale, timezoneId, channel }, async (page) => {
    await page.route('**/manifest.webmanifest', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), display: 'browser' } });
    });
    await page.goto('/');
    await activeWorker(page);
    const cdp = await page.context().newCDPSession(page);
    const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
    expect(installabilityErrors).toEqual(expect.arrayContaining([expect.objectContaining({ errorId: 'manifest-display-not-supported' })]));
  });
});
