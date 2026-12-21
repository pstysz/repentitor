import { expect, type Locator, type Page, test } from '@playwright/test';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import en from '../app/src/i18n/en.json' with { type: 'json' };
import { answerChoice, answerTyped, newLearner, nextCard, practiseExercises, projectId, wipeEmulators } from './support.ts';

type Point = { x: number; y: number };

let admin: App;

const width = 393;
const height = 852;

test.use({ viewport: { width, height } });

test.beforeAll(() => {
  admin = initializeApp({ projectId }, 'e2e-top-band');
});

test.afterAll(async () => {
  await deleteApp(admin);
});

test.beforeEach(async ({ request }) => {
  await wipeEmulators(request);
});

const centreOf = async (locator: Locator): Promise<Point> => {
  const box = await locator.boundingBox();
  if (box === null) throw new Error('no box');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

const hitsBand = (page: Page, point: Point): Promise<boolean> =>
  page.evaluate(({ x, y }) => {
    const hit = document.elementFromPoint(x, y);
    return hit !== null && (document.querySelector('header')?.contains(hit) ?? false);
  }, point);

test('the top band paints above a scrolled translation card', async ({ page }) => {
  await newLearner(page, admin, 'top.band@example.com');
  await practiseExercises(page, 'H01');
  await answerTyped(page, 'at');
  await nextCard(page);
  await answerChoice(page, 'in');
  await nextCard(page);
  await answerTyped(page, 'See you on Friday.');
  await nextCard(page);
  const band = page.locator('header[data-line="translations"]');
  await expect(band).toBeVisible();

  const dots = page.locator('ol[data-line] > li > span:empty:not(span:empty ~ span)');
  await expect(dots).toHaveCount(4);
  // Without the keyboard the card fits the viewport, so a spacer lets the root scroll.
  await page.addStyleTag({ content: `main::after { content: ''; display: block; height: ${height}px; }` });
  const bandCentre = await centreOf(band);
  const dotCentre = await centreOf(dots.first());
  const root = page.locator('#root');
  const scrolled = await root.evaluate((el, by) => {
    el.scrollBy(0, by);
    return el.scrollTop;
  }, dotCentre.y - bandCentre.y);
  expect(scrolled).toBeGreaterThan(0);
  expect((await centreOf(dots.first())).y).toBeCloseTo(bandCentre.y, 0);

  const title = band.getByRole('heading', { level: 1 });
  const end = band.getByRole('button', { name: en['session.end'] });
  expect(await hitsBand(page, await centreOf(title)), 'band title on top').toBe(true);
  expect(await hitsBand(page, await centreOf(end)), 'end button on top').toBe(true);
  for (const dot of await dots.all()) {
    expect(await hitsBand(page, await centreOf(dot)), 'band on top of each station').toBe(true);
  }
});
