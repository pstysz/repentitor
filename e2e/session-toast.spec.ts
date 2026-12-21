import { expect, type Locator, type Page, test } from '@playwright/test';
import { AUTO_REMOVE_GAP } from '@repentitor/core/srs/hard';
import { DAY } from '@repentitor/core/srs/time';
import { progressPath } from '@repentitor/core/store/paths';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import en from '../app/src/i18n/en.json' with { type: 'json' };
import { answerTyped, newLearner, nextCard, practiseExercises, projectId, wipeEmulators } from './support.ts';

type Box = { x: number; y: number; width: number; height: number };

const width = 393;
const height = 852;
const keyboard = 336;
const TOAST_MAX_MS = 8000;

let admin: App;

test.use({ viewport: { width, height }, hasTouch: true });

test.beforeAll(() => {
  admin = initializeApp({ projectId }, 'e2e-session-toast');
});

test.afterAll(async () => {
  await deleteApp(admin);
});

test.beforeEach(async ({ request }) => {
  await wipeEmulators(request);
});

const boxOf = async (locator: Locator): Promise<Box> => {
  const box = await locator.boundingBox();
  if (box === null) throw new Error('no box');
  return box;
};

const overlap = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

const expectApart = (toast: Box, other: Box, name: string): void => {
  expect(toast.width, 'toast width').toBeGreaterThan(0);
  expect(toast.height, 'toast height').toBeGreaterThan(0);
  expect(other.width, `${name} width`).toBeGreaterThan(0);
  expect(other.height, `${name} height`).toBeGreaterThan(0);
  expect(overlap(toast, other), `toast ${JSON.stringify(toast)} against ${name} ${JSON.stringify(other)}`).toBe(false);
};

const seedTricky = async (uid: string): Promise<void> => {
  const now = Date.now();
  const last = now - AUTO_REMOVE_GAP - 3_600_000;
  const first = now - 2 * AUTO_REMOVE_GAP - 2 * 3_600_000;
  await getFirestore(admin)
    .doc(progressPath(uid, 'H01'))
    .set({
      schemaVersion: 1,
      updatedAt: FieldValue.serverTimestamp(),
      exercises: {
        'H01-e01': {
          state: 2,
          scheduleStatus: 'review',
          stability: 3,
          stabilityFast: 3,
          difficulty: 5,
          dueAt: now - DAY,
          lastReviewAt: last,
          reps: 4,
          lapses: 1,
          scheduledDays: 3,
          learningStep: 0,
          v: 1,
          recent: [
            { t: first, o: 'correct' },
            { t: last, o: 'correct' },
          ],
          hard: { state: 'hard', at: first - DAY, auto: false },
        },
      },
    });
};

const fakeKeyboard = (): void => {
  const native = Object.getOwnPropertyDescriptor(VisualViewport.prototype, 'height')?.get;
  if (native === undefined) throw new Error('no visualViewport height');
  Object.defineProperty(VisualViewport.prototype, 'height', {
    configurable: true,
    get() {
      const open = (window as unknown as { __keyboard?: boolean }).__keyboard === true;
      return open ? 852 - 336 : native.call(this);
    },
  });
};

const toastOf = (page: Page): Locator => page.getByRole('region', { name: en['toast.label'] }).locator('> *').first();

test('the session toast stays clear of the feedback, the field and the row, and times out after a skip', async ({ page }) => {
  await page.addInitScript(fakeKeyboard);
  const uid = await newLearner(page, admin, 'session.toast@example.com');
  await seedTricky(uid);
  await page.reload();

  await practiseExercises(page, 'H01');
  await answerTyped(page, 'at');
  const toast = toastOf(page);
  const answered = {
    verdict: page.getByRole('region', { name: en['session.verdict.correct'] }),
    row: page.locator('div[data-line]').filter({ has: page.getByRole('button', { name: en['session.next'] }) }),
  };
  await expect(toast).toBeVisible();
  const toastAnswered = await boxOf(toast);
  expectApart(toastAnswered, await boxOf(answered.verdict), 'correct region');
  expectApart(toastAnswered, await boxOf(answered.row), 'action row');
  expect(toastAnswered.y + toastAnswered.height, 'toast bottom against row top').toBeLessThanOrEqual((await boxOf(answered.row)).y);
  const rowAnswered = await boxOf(answered.row);
  expect(rowAnswered.y + rowAnswered.height, `action row ${JSON.stringify(rowAnswered)} in view`).toBeLessThanOrEqual(height);

  await nextCard(page);
  await page.getByRole('button', { name: en['session.skip'] }).click();
  const dialog = page.getByRole('dialog', { name: en['session.skipDialog.title'] });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: en['session.skipDialog.session'] }).click();
  await expect(dialog).toBeHidden();

  const field = page.getByLabel(en['session.answer']);
  await expect(field).toBeVisible();
  await page.evaluate(() => {
    (window as unknown as { __keyboard: boolean }).__keyboard = true;
  });
  await field.blur();
  await field.focus();
  await expect(page.locator('html[data-keyboard]')).toHaveCount(1);
  await expect(toast).toBeVisible();
  const toastTyping = await boxOf(toast);
  expectApart(toastTyping, await boxOf(field), 'answer field');
  const typingRow = page.locator('div[data-line]').filter({ has: page.getByRole('button', { name: en['session.skip'] }) });
  expectApart(toastTyping, await boxOf(typingRow), 'action row');
  expect(toastTyping.y + toastTyping.height, 'toast above the keyboard').toBeLessThanOrEqual(height - keyboard);

  await expect(toast).toBeVisible();
  await toast.tap();
  await expect(toast).toBeHidden({ timeout: TOAST_MAX_MS });
});
