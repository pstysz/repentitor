import { expect, test } from '@playwright/test';
import { lessonPath } from '@repentitor/core/store/paths';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import en from '../app/src/i18n/en.json' with { type: 'json' };
import { newLearner, nextCard, projectId, wipeEmulators } from './support.ts';

let admin: App;

const cards = 30;

test.use({ viewport: { width: 393, height: 852 } });

test.beforeAll(() => {
  admin = initializeApp({ projectId }, 'e2e-summary-line');
});

test.afterAll(async () => {
  await deleteApp(admin);
});

test.beforeEach(async ({ request }) => {
  await wipeEmulators(request);
});

const number = (index: number): string => String(index + 1).padStart(2, '0');

const longLesson = {
  schemaVersion: 1,
  id: 'L02',
  kind: 'lesson',
  number: 2,
  title: 'Lesson 2',
  topic: 'A long session',
  date: '2026-01-19',
  dateApprox: true,
  order: 2,
  items: Array.from({ length: cards }, (_, index) => ({
    id: `L02-v${number(index)}`,
    kind: 'vocab',
    native: `prompt ${number(index)}`,
    en: `answer ${number(index)}`,
    accept: [`answer ${number(index)}`],
    alt: [],
    note: 'A note.',
    tags: ['vocab'],
    source: 'tutor',
  })),
  grammar: [],
  exercises: [],
};

test('the summary line of 30 cards shows each done dot larger than the track', async ({ page }) => {
  const uid = await newLearner(page, admin, 'summary.line@example.com');
  await getFirestore(admin)
    .doc(lessonPath(uid, 'L02'))
    .set({ ...longLesson, updatedAt: FieldValue.serverTimestamp() });
  await page.goto('/#/lesson/L02');
  await page.reload();
  await page.getByRole('button', { name: en['lesson.practise.all'] }).click();

  const field = page.getByLabel(en['session.answer']);
  for (let answered = 0; answered < cards; answered++) {
    await expect(field).toBeVisible();
    const prompt = (await page.locator('p[lang]').allInnerTexts()).join(' ').match(/prompt (\d+)/);
    await field.fill(`answer ${prompt?.[1]}`);
    await field.press('Enter');
    await nextCard(page);
  }
  await expect(page.getByRole('heading', { name: en['session.summary.title'] })).toBeVisible();

  const line = page.locator('ol[data-compact]');
  const dots = line.locator('> li > span:empty:not(span:empty ~ span)');
  await expect(dots).toHaveCount(cards);
  const track = await line
    .locator('> li')
    .first()
    .evaluate((li) => Number.parseFloat(getComputedStyle(li, '::before').height));
  const boxes = await Promise.all((await dots.all()).map((dot) => dot.boundingBox()));
  boxes.forEach((box, index) => {
    expect(box?.height, 'done dot').toBeGreaterThanOrEqual(track * 2);
    const next = boxes[index + 1];
    if (box && next) expect(next.x, 'gap to the next dot').toBeGreaterThan(box.x + box.width);
  });
});
