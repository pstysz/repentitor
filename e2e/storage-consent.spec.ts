import { expect, type Page, test } from '@playwright/test';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import en from '../app/src/i18n/en.json' with { type: 'json' };
import { expectAccessible, newLearner, projectId, wipeEmulators } from './support.ts';

test.use({ storageState: { cookies: [], origins: [] } });

const HEARTBEAT = 'firebase-heartbeat-database';
const EMULATOR_PORTS = [9099, 8080, 5001];

let admin: App;

test.beforeAll(() => {
  admin = initializeApp({ projectId }, 'e2e');
});

test.afterAll(async () => {
  await deleteApp(admin);
});

test.beforeEach(async ({ request }) => {
  await wipeEmulators(request);
});

const watchEmulatorRequests = (page: Page): string[] => {
  const urls: string[] = [];
  page.on('request', (request) => {
    if (EMULATOR_PORTS.includes(Number(new URL(request.url()).port))) urls.push(request.url());
  });
  return urls;
};

const databaseNames = (page: Page): Promise<string[]> =>
  page.evaluate(async () => (await indexedDB.databases()).map((database) => database.name ?? ''));

const expectNothingStarted = async (page: Page, emulatorRequests: string[]): Promise<void> => {
  expect((await databaseNames(page)).filter((name) => name.startsWith('firebase'))).toEqual([]);
  expect(emulatorRequests).toEqual([]);
};

test('a first launch asks before Firebase starts', async ({ page }) => {
  const emulatorRequests = watchEmulatorRequests(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: en['storageConsent.title'] })).toBeVisible();
  await expectAccessible(page);
  await expectNothingStarted(page, emulatorRequests);
});

test('a refusal starts nothing', async ({ page }) => {
  const emulatorRequests = watchEmulatorRequests(page);
  await page.goto('/');
  await page.getByRole('button', { name: en['storageConsent.refuse'] }).click();
  await expect(page.getByRole('heading', { name: en['storageConsent.refused.title'] })).toBeVisible();
  await expect(page.getByText(en['storageConsent.refused.text'])).toBeVisible();
  await expectAccessible(page);
  await expectNothingStarted(page, emulatorRequests);
});

test('accept starts the app', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: en['storageConsent.accept'] }).click();
  await expect(page.getByRole('button', { name: en['signIn.google'] })).toBeVisible();
  await expect.poll(() => databaseNames(page)).toContain(HEARTBEAT);
});

test('withdrawal deletes the database', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: en['storageConsent.accept'] }).click();
  await newLearner(page, admin, 'withdrawing.learner@example.com');
  await expect.poll(() => databaseNames(page)).toContain(HEARTBEAT);
  await page.goto('/#/settings');
  await page.getByRole('button', { name: en['storageConsent.withdraw.settings'] }).click();
  await expect(page.getByRole('heading', { name: en['storageConsent.title'] })).toBeVisible();
  await expect.poll(() => databaseNames(page)).not.toContain(HEARTBEAT);
});
