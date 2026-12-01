import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { initializeApp } from 'firebase-admin/app';
import lighthouse from 'lighthouse';
import config from '../playwright.config.ts';
import { newLearner, projectId } from './support.ts';

const RUNS = 5;
const PORT = 9223;
const REPORTS = '.lighthouseci';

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
  await newLearner(page, initializeApp({ projectId }), 'year.learner@example.com');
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
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
