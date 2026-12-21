import { expect, type Locator, type Page, test } from '@playwright/test';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import en from '../app/src/i18n/en.json' with { type: 'json' };
import {
  answerChoice,
  answerTyped,
  fakeKeyboard,
  type Insets,
  newLearner,
  nextCard,
  practiseExercises,
  projectId,
  setInsets,
  wipeEmulators,
} from './support.ts';

type Box = { x: number; y: number; width: number; height: number };

const keyboard = 336;
const subpixel = 1;
const settleMs = 700;
const eventMs = 100;

let admin: App;

test.beforeAll(() => {
  admin = initializeApp({ projectId }, 'e2e-answer-fit');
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

const bandBottom = async (page: Page): Promise<number> => {
  const band = await boxOf(page.locator('header'));
  return band.y + band.height;
};

const hitsItself = (locator: Locator): Promise<boolean> =>
  locator.evaluate((el) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    const hit = document.elementFromPoint(x + width / 2, y + height / 2);
    return hit !== null && el.contains(hit);
  });

const reachTranslation = async (page: Page): Promise<void> => {
  await practiseExercises(page, 'H01');
  await answerTyped(page, 'at');
  await nextCard(page);
  await answerChoice(page, 'in');
  await nextCard(page);
  await answerTyped(page, 'See you on Friday.');
  await nextCard(page);
  await expect(page.getByLabel(en['session.answer'])).toBeVisible();
};

const expectShown = (box: Box, top: number, bottom: number, name: string): void => {
  expect(box.y, `${name} ${JSON.stringify(box)} top`).toBeGreaterThanOrEqual(top);
  expect(box.y + box.height, `${name} ${JSON.stringify(box)} bottom`).toBeLessThanOrEqual(bottom);
};

const rootScroll = (page: Page): Promise<number> => page.locator('#root').evaluate((el) => el.scrollTop);

const cases: { name: string; width: number; height: number; insets: Insets }[] = [
  { name: '375 by 667 with a top inset of 20', width: 375, height: 667, insets: { top: 20, bottom: 0, left: 0, right: 0 } },
  { name: '393 by 852', width: 393, height: 852, insets: { top: 0, bottom: 0, left: 0, right: 0 } },
];

for (const { name, width, height, insets } of cases) {
  test.describe(name, () => {
    test.use({ viewport: { width, height } });

    test('the answer field and Check show above the keyboard and the root stays still', async ({ page }) => {
      await page.addInitScript(fakeKeyboard, height - keyboard);
      await newLearner(page, admin, `answer.fit.${width}@example.com`);
      await setInsets(page, insets);
      await page.reload();
      await reachTranslation(page);

      const field = page.getByLabel(en['session.answer']);
      const check = page.getByRole('button', { name: en['session.check'], exact: true });
      await page.evaluate(() => {
        (window as unknown as { __keyboard: boolean }).__keyboard = true;
      });
      await field.blur();
      await field.focus();
      await expect(page.locator('html[data-keyboard]')).toHaveCount(1);
      await page.waitForTimeout(settleMs);

      const top = await bandBottom(page);
      const limit = height - keyboard + subpixel;
      expectShown(await boxOf(field), top, limit, 'answer field');
      expectShown(await boxOf(check), top, limit, 'Check');
      expect(await hitsItself(field), 'answer field on top').toBe(true);
      expect(await hitsItself(check), 'Check on top').toBe(true);

      const before = await rootScroll(page);
      await page.evaluate(() => window.visualViewport?.dispatchEvent(new Event('scroll')));
      await page.waitForTimeout(eventMs);
      expect(await rootScroll(page), 'root scroll after a viewport event').toBe(before);
    });
  });
}

test.describe('feedback panel at 393 by 852', () => {
  const width = 393;
  const height = 852;
  test.use({ viewport: { width, height } });

  test('the verdict, the correct answer and the first explanation line show without a scroll', async ({ page }) => {
    await newLearner(page, admin, 'answer.fit.panel@example.com');
    await reachTranslation(page);
    await answerTyped(page, 'The deadline is on Friday.');

    const panel = page.getByRole('region', { name: en['session.verdict.correct'] });
    const top = await bandBottom(page);

    expectShown(await boxOf(panel.locator('p').first()), top, height, 'verdict plate');
    expectShown(await boxOf(panel.locator('p').nth(1)), top, height, 'correct answer');

    const explain = panel.locator('p[lang]').first();
    const line = await explain.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight));
    expect(line, 'explanation line height').toBeGreaterThan(0);
    expectShown({ ...(await boxOf(explain)), height: line }, top, height, 'first explanation line');
  });
});
