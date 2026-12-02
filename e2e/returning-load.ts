import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { initializeApp } from 'firebase-admin/app';
import lighthouse from 'lighthouse';
import en from '../app/src/i18n/en.json' with { type: 'json' };
import config from '../playwright.config.ts';
import { mainNav, newLearner, openGooglePopup, projectId } from './support.ts';

const RUNS = 5;
const PORT = 9223;
const REPORTS = '.lighthouseci';
const EMAIL = 'year.learner@example.com';

const { baseURL, locale, timezoneId } = config.use ?? {};
if (baseURL === undefined || locale === undefined || timezoneId === undefined)
  throw new Error('playwright.config.ts has no baseURL, locale or timezoneId');

interface UserTiming {
  name: string;
  startTime: number;
}

const appReadyOf = (report: string): number | undefined => {
  const items = JSON.parse(report).audits['user-timings'].details.items as UserTiming[];
  return items.find((item) => item.name === 'app-ready')?.startTime;
};

interface Counts {
  lessons: number;
  wordPages: number;
  trainingDays: number;
}

const seededCounts = (output: string): Counts => {
  const match = /^year learner: lessons (\d+), word pages (\d+), training days (\d+), bytes \d+$/m.exec(output);
  if (match === null) throw new Error(`unexpected seed output: ${output}`);
  return { lessons: Number(match[1]), wordPages: Number(match[2]), trainingDays: Number(match[3]) };
};

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[middle] as number) : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
};

const profile = await mkdtemp(join(tmpdir(), 'returning-load-'));
const context = await chromium.launchPersistentContext(profile, {
  channel: 'chromium',
  baseURL,
  locale,
  timezoneId,
  args: [`--remote-debugging-port=${PORT}`],
});
try {
  const page = context.pages()[0] ?? (await context.newPage());
  const uid = await newLearner(page, initializeApp({ projectId }), EMAIL);
  const seeded = seededCounts(execFileSync(process.execPath, ['tools/seed-year-learner.ts', '--uid', uid], { encoding: 'utf8' }));

  await page.goto('/#/profile');
  await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: en['signOut.button'] }).click()]);
  const popup = await openGooglePopup(page);
  await popup.locator('.js-reuse-account', { hasText: EMAIL }).click();
  await page.waitForFunction(() => performance.getEntriesByName('learner-fresh', 'mark').length > 0, undefined, { timeout: 60_000 });
  const fresh = await page.evaluate(() => (performance.getEntriesByName('learner-fresh', 'mark')[0] as PerformanceMark).detail as Counts);
  console.log(`learner-fresh: lessons ${fresh.lessons}, word pages ${fresh.wordPages}, training days ${fresh.trainingDays}`);
  expect(fresh).toEqual(seeded);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.goto('about:blank');

  await rm(REPORTS, { recursive: true, force: true });
  await mkdir(REPORTS, { recursive: true });
  const times: number[] = [];
  for (let run = 1; run <= RUNS; run++) {
    const result = await lighthouse(
      `${baseURL}/`,
      { port: PORT, output: 'json' },
      { extends: 'lighthouse:default', settings: { onlyCategories: ['performance'], throttlingMethod: 'devtools', disableStorageReset: true } },
    );
    const report = result?.report;
    if (typeof report !== 'string') throw new Error(`run ${run} returned no report`);
    await writeFile(join(REPORTS, `lhr-${run}.json`), report);
    const appReady = appReadyOf(report);
    console.log(`run ${run} app-ready: ${appReady === undefined ? 'missing' : `${appReady.toFixed(0)} ms`}`);
    if (appReady !== undefined) times.push(appReady);
  }
  console.log(`median app-ready: ${times.length === RUNS ? `${median(times).toFixed(0)} ms` : 'missing'}`);

  await page.goto('/');
  const signedIn = await mainNav(page)
    .waitFor({ state: 'visible', timeout: 10_000 })
    .then(
      () => true,
      () => false,
    );
  const controlled = await page.evaluate(() => navigator.serviceWorker.controller !== null);
  console.log(`service worker controls the page: ${controlled}`);
  console.log(`signed in: main navigation ${signedIn ? 'visible' : 'missing'}`);
  if (!controlled || !signedIn) throw new Error('the returning learner has no service worker control or is signed out');
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
