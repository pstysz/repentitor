import { expect, test } from '@playwright/test';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import en from '../app/src/i18n/en.json' with { type: 'json' };
import { answerTyped, mainNav, newLearner, projectId, wipeEmulators } from './support.ts';

test.skip(!process.env.README_SCREENSHOTS, 'npm run screenshots runs it');

let admin: App;

test.use({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });

test.beforeAll(() => {
  admin = initializeApp({ projectId }, 'e2e-readme-screenshots');
});

test.afterAll(async () => {
  await deleteApp(admin);
});

test.beforeEach(async ({ request }) => {
  await wipeEmulators(request);
});

test('readme screenshots', async ({ page, browser }) => {
  await newLearner(page, admin, 'readme.learner@example.com');
  await mainNav(page).getByRole('link', { name: en['nav.training'] }).click();
  const latest = page.locator('section', { has: page.getByRole('heading', { name: en['training.latest'] }) });
  await expect(latest).toBeVisible();
  const training = await page.screenshot({ animations: 'disabled' });
  await latest.getByRole('link').click();
  await expect(page).toHaveURL(/#\/lesson\/H01$/);
  await expect(page.getByRole('tabpanel')).toBeVisible();
  const lesson = await page.screenshot({ animations: 'disabled' });
  await page.getByRole('tab', { name: en['lesson.tab.exercises'] }).click();
  await page.getByRole('button', { name: en['lesson.practise.exercises'] }).click();
  await answerTyped(page, 'at');
  const exercise = await page.screenshot({ animations: 'disabled' });

  const sheet = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
  const sheetPage = await sheet.newPage();
  const images = [training, lesson, exercise].map((png) => `<img width="375" height="812" src="data:image/png;base64,${png.toString('base64')}">`);
  await sheetPage.setContent(
    `<body style="margin:0"><div id="row" style="display:inline-flex;gap:24px;padding:24px">${images.join('')}</div></body>`,
  );
  await sheetPage.locator('#row').screenshot({ path: 'docs/screenshots/app.png' });
  await sheet.close();
});
