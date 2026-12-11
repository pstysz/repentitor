import { expect, type Locator, test } from '@playwright/test';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import en from '../app/src/i18n/en.json' with { type: 'json' };
import { newLearner, practiseExercises, projectId, wipeEmulators } from './support.ts';

const height = 480;

let admin: App;

test.use({ viewport: { width: 402, height } });

test.beforeAll(() => {
  admin = initializeApp({ projectId }, 'e2e-keyboard-fit');
});

test.afterAll(async () => {
  await deleteApp(admin);
});

test.beforeEach(async ({ request }) => {
  await wipeEmulators(request);
});

const expectInView = async (locator: Locator, name: string): Promise<void> => {
  const box = await locator.boundingBox();
  if (box === null) throw new Error(`no box for ${name}`);
  expect(box.y, `${name} top`).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height, `${name} bottom`).toBeLessThanOrEqual(height);
  const uncovered = await locator.evaluate((el) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    const hit = document.elementFromPoint(x + width / 2, y + height / 2);
    return hit !== null && el.contains(hit);
  });
  expect(uncovered, `${name} uncovered`).toBe(true);
};

test('the prompt, the answer field and Check fit above the keyboard', async ({ page }) => {
  await newLearner(page, admin, 'keyboard.fit@example.com');
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 62, bottom: 0, left: 0, right: 0 } });
  await page.reload();
  await practiseExercises(page, 'H01');
  const field = page.getByLabel(en['session.answer']);
  await field.focus();
  await expect(field).toBeFocused();
  await expectInView(page.locator('p', { hasText: '___' }), 'prompt');
  await expectInView(field, 'answer field');
  await expectInView(page.getByRole('button', { name: en['session.check'] }), 'Check button');
});
