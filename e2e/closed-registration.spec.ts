import { expect, type Page, test } from '@playwright/test';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import en from '../app/src/i18n/en.json' with { type: 'json' };

const projectId = 'demo-repentitor';

let admin: App;

test.beforeAll(() => {
  admin = initializeApp({ projectId }, 'e2e');
});

test.afterAll(async () => {
  await deleteApp(admin);
});

test.beforeEach(async ({ request }) => {
  const accounts = await request.delete(`http://127.0.0.1:9099/emulator/v1/projects/${projectId}/accounts`);
  expect(accounts.ok()).toBe(true);
  const documents = await request.delete(`http://127.0.0.1:8080/emulator/v1/projects/${projectId}/databases/(default)/documents`);
  expect(documents.ok()).toBe(true);
});

const openGooglePopup = async (page: Page): Promise<Page> => {
  const opened = page.waitForEvent('popup');
  await page.getByRole('button', { name: en['signIn.google'] }).click();
  const popup = await opened;
  await popup.waitForLoadState('domcontentloaded');
  return popup;
};

test('a new sign-up shows the closed message', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText(en['signIn.closed'])).toBeVisible();
  const popup = await openGooglePopup(page);
  await popup.locator('#add-account-button').click();
  await popup.locator('#email-input').fill('new.learner@example.com');
  await popup.locator('#sign-in').click();
  await expect(page.getByRole('status').getByText(en['signIn.closed'])).toBeVisible();
});

test('an account created before signs in', async ({ page }) => {
  const auth = getAuth(admin);
  const email = 'invited.learner@example.com';
  const { uid } = await auth.createUser({ email, displayName: 'Invited Learner' });
  await auth.updateUser(uid, {
    providerToLink: { providerId: 'google.com', uid: 'google-invited-learner', email, displayName: 'Invited Learner' },
  });
  await page.goto('/');
  const popup = await openGooglePopup(page);
  await popup.locator('.js-reuse-account', { hasText: email }).click();
  await expect(page.getByRole('heading', { name: en['onboarding.title'] })).toBeVisible();
  await expect(page.getByLabel(en['profile.displayName'])).toHaveValue('Invited');
  await page.getByRole('checkbox').check();
  await page.getByLabel(en['profile.nativeLanguage']).selectOption('pl');
  await page.getByLabel(en['profile.level']).selectOption('B1');
  await page.getByRole('button', { name: en['onboarding.submit'] }).click();
  await expect(page.getByRole('navigation', { name: en['nav.label'] })).toBeVisible();
});
