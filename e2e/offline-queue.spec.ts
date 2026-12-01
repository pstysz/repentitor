import { expect, test } from '@playwright/test';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import en from '../app/src/i18n/en.json' with { type: 'json' };
import {
  answerChoice,
  answerTyped,
  expectAccessible,
  mainNav,
  newLearner,
  nextCard,
  pluralOne,
  practiseExercises,
  progressOf,
  projectId,
  reviewKeys,
  wipeEmulators,
} from './support.ts';

let admin: App;

test.beforeAll(() => {
  admin = initializeApp({ projectId }, 'e2e-offline-queue');
});

test.afterAll(async () => {
  await deleteApp(admin);
});

test.beforeEach(async ({ request }) => {
  await wipeEmulators(request);
});

test('answers given offline upload after reconnect', async ({ page, context }) => {
  const uid = await newLearner(page, admin, 'offline.learner@example.com');
  await practiseExercises(page, 'H01');
  await context.setOffline(true);
  await answerTyped(page, 'at');
  await nextCard(page);
  await answerChoice(page, 'in');
  await nextCard(page);
  await answerTyped(page, 'See you on Friday.');
  await page.waitForTimeout(3000);
  expect(await reviewKeys(admin, uid)).toEqual([]);
  expect(await progressOf(admin, uid, 'H01')).toBeNull();
  await context.setOffline(false);
  await expect.poll(() => reviewKeys(admin, uid)).toEqual(['H01:H01-c01', 'H01:ex:H01-e01', 'H01:ex:H01-e02', 'H01:ex:H01-e03']);
  await expect.poll(() => progressOf(admin, uid, 'H01')).toEqual({ items: ['H01-c01'], exercises: ['H01-e01', 'H01-e02', 'H01-e03'] });
});

test('sign-out warns about an answer not uploaded and Stay keeps it', async ({ page, context }) => {
  const uid = await newLearner(page, admin, 'signout.learner@example.com');
  await practiseExercises(page, 'H01');
  await context.setOffline(true);
  await answerTyped(page, 'at');
  await expect(page.getByRole('button', { name: en['session.next'] })).toBeVisible();
  await page.goto('/#/profile');
  await expect(page.getByText(pluralOne('offline.unsynced'))).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: en['signOut.button'] }).click();
  const dialog = page.getByRole('alertdialog', { name: en['signOut.dialog.title'] });
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await expectAccessible(page);
  await expect(dialog).toContainText(pluralOne('signOut.dialog.text'));
  await dialog.getByRole('button', { name: en['signOut.stay'] }).click();
  await expect(dialog).toBeHidden();
  await expect(mainNav(page)).toBeVisible();
  expect(await reviewKeys(admin, uid)).toEqual([]);
  await context.setOffline(false);
  await expect.poll(() => reviewKeys(admin, uid)).toEqual(['H01:H01-c01', 'H01:ex:H01-e01']);
});
