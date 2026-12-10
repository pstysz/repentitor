import { expect, type Locator, type Page, test } from '@playwright/test';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import en from '../app/src/i18n/en.json' with { type: 'json' };
import { answerChoice, answerTyped, newLearner, nextCard, practiseExercises, projectId, setInsets, wipeEmulators } from './support.ts';

type Box = { x: number; y: number; width: number; height: number };

const keyboard = 336;
const fade = 24;
const phoneInsets = { top: 59, bottom: 34, left: 0, right: 0 };
const explanation = 'We use at with clock times.';

let admin: App;

test.use({ viewport: { width: 393, height: 852 } });

test.beforeAll(() => {
  admin = initializeApp({ projectId }, 'e2e-answer-fit');
});

test.afterAll(async () => {
  await deleteApp(admin);
});

test.beforeEach(async ({ page, request }) => {
  await wipeEmulators(request);
  await page.addInitScript(() => {
    const visual = Object.assign(new EventTarget(), {
      width: innerWidth,
      height: innerHeight,
      offsetTop: 0,
      offsetLeft: 0,
      pageTop: 0,
      pageLeft: 0,
      scale: 1,
    });
    Object.defineProperty(window, 'visualViewport', { value: visual, configurable: true });
    Object.defineProperty(window, '__keyboard', {
      value: (px: number) => {
        visual.height = innerHeight - px;
        visual.dispatchEvent(new Event('resize'));
      },
    });
  });
});

const boxOf = async (locator: Locator): Promise<Box> => {
  const box = await locator.boundingBox();
  if (box === null) throw new Error('no box');
  return box;
};

const firstLineOf = (locator: Locator): Promise<Box> =>
  locator.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const line = range.getClientRects()[0];
    if (line === undefined) throw new Error('no line');
    return { x: line.x, y: line.y, width: line.width, height: line.height };
  });

const rowOf = (button: Locator): Locator => button.locator('xpath=ancestor::div[@data-line][1]');

const gap = (page: Page) => page.getByLabel(en['session.answer']);

const verdictPlate = (page: Page) => page.locator('section p', { hasText: en['session.verdict.wrong'] });

const answerWrong = async (page: Page): Promise<void> => {
  await gap(page).fill('on');
  await gap(page).press('Enter');
  await expect(verdictPlate(page)).toHaveCount(1);
};

const expectAbove = (box: Box, rowTop: number, name: string): void => {
  expect.soft(box.y, `${name} top ${JSON.stringify(box)} row top ${rowTop}`).toBeGreaterThanOrEqual(0);
  expect.soft(box.y + box.height, `${name} bottom ${JSON.stringify(box)} row top ${rowTop}`).toBeLessThanOrEqual(rowTop - fade);
};

const expectFeedbackShown = async (page: Page, round: number): Promise<void> => {
  const rowTop = (await boxOf(rowOf(page.getByRole('button', { name: en['session.next'] })))).y;
  const section = page.locator('section[aria-labelledby]');
  expectAbove(await boxOf(verdictPlate(page)), rowTop, `round ${round} verdict plate`);
  expectAbove(await boxOf(section.locator('p', { hasText: en['session.correctAnswer'] })), rowTop, `round ${round} correct answer`);
  expectAbove(await firstLineOf(section.locator('p', { hasText: explanation })), rowTop, `round ${round} first explanation line`);
};

const expectBandAtTop = async (page: Page): Promise<void> => {
  expect((await boxOf(page.locator('header').first())).y).toBe(0);
};

const redoWrong = async (page: Page): Promise<void> => {
  await nextCard(page);
  await page.getByRole('button', { name: en['session.summary.redo'] }).click();
};

for (const [name, insets] of [
  ['without insets', null],
  ['with the phone insets', phoneInsets],
] as const) {
  test(`the Check button sits above a ${keyboard} point keyboard ${name}`, async ({ page }) => {
    await newLearner(page, admin, 'fit.keyboard@example.com');
    if (insets !== null) await setInsets(page, insets);
    await practiseExercises(page, 'H01');
    await expect(gap(page)).toBeFocused();
    await page.evaluate((px) => (window as unknown as { __keyboard: (px: number) => void }).__keyboard(px), keyboard);

    const check = page.getByRole('button', { name: en['session.check'] });
    const checkBox = await boxOf(check);
    const rowTop = (await boxOf(rowOf(check))).y;
    const fieldBox = await boxOf(gap(page));
    const top = page.viewportSize()?.height ?? 0;
    expect.soft(checkBox.y + checkBox.height, `Check ${JSON.stringify(checkBox)}`).toBeLessThanOrEqual(top - keyboard);
    expect.soft(fieldBox.y + fieldBox.height, `field ${JSON.stringify(fieldBox)} row top ${rowTop}`).toBeLessThanOrEqual(rowTop);
  });
}

test(`the letter row of a hint sits above the action row with a ${keyboard} point keyboard`, async ({ page }) => {
  await newLearner(page, admin, 'fit.hint@example.com');
  await setInsets(page, phoneInsets);
  await practiseExercises(page, 'H01');
  await expect(gap(page)).toBeFocused();
  await page.evaluate((px) => (window as unknown as { __keyboard: (px: number) => void }).__keyboard(px), keyboard);

  await page.getByRole('button', { name: en['session.hint.start'] }).click();

  const letters = page.locator('p', { hasText: en['session.hint.letters'] });
  const rowTop = (await boxOf(rowOf(page.getByRole('button', { name: en['session.check'] })))).y;
  await expect
    .poll(
      async () => {
        const box = await boxOf(letters);
        return box.y + box.height;
      },
      { timeout: 3000 },
    )
    .toBeLessThanOrEqual(rowTop - fade);
});

test('the verdict, the correct answer and the first explanation line sit above the action row', async ({ page }) => {
  await newLearner(page, admin, 'fit.feedback@example.com');
  await setInsets(page, phoneInsets);
  await practiseExercises(page, 'H01');

  await answerWrong(page);
  await expectFeedbackShown(page, 1);
  await nextCard(page);
  await expectBandAtTop(page);
  await answerChoice(page, 'in');
  await nextCard(page);
  await answerTyped(page, 'See you on Friday.');
  await nextCard(page);
  await answerTyped(page, 'The deadline is on Friday.');
  await nextCard(page);
  await answerWrong(page);
  await expectFeedbackShown(page, 2);

  await redoWrong(page);
  await expectBandAtTop(page);
  await answerWrong(page);
  await expect(page.getByRole('button', { name: en['tricky.mark'] })).toBeVisible();
  await expectFeedbackShown(page, 3);
});
