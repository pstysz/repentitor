import { expect, test } from '@playwright/test';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import en from '../app/src/i18n/en.json' with { type: 'json' };
import { answerTyped, expectAccessible, mainNav, newLearner, projectId, wipeEmulators } from './support.ts';

let admin: App;

test.use({ viewport: { width: 375, height: 812 } });

test.beforeAll(() => {
  admin = initializeApp({ projectId }, 'e2e-first-exercise');
});

test.afterAll(async () => {
  await deleteApp(admin);
});

test.beforeEach(async ({ request }) => {
  await wipeEmulators(request);
});

test('a fresh account reaches a first exercise from Training', async ({ page }) => {
  expect(page.viewportSize()).toEqual({ width: 375, height: 812 });
  await newLearner(page, admin, 'fresh.learner@example.com');
  await mainNav(page).getByRole('link', { name: en['nav.training'] }).click();
  const latest = page.locator('section', { has: page.getByRole('heading', { name: en['training.latest'] }) });
  await expect(latest).toBeVisible();
  await expectAccessible(page);
  await latest.getByRole('link').click();
  await expect(page).toHaveURL(/#\/lesson\/H01$/);
  const exercises = page.getByRole('tab', { name: en['lesson.tab.exercises'] });
  await expect(exercises).toBeVisible();
  await expectAccessible(page);
  await exercises.click();
  await page.getByRole('button', { name: en['lesson.practise.exercises'] }).click();
  await expect(page.getByRole('textbox')).toBeVisible();
  await expectAccessible(page);
  await answerTyped(page, 'at');
  await expectAccessible(page);
});
