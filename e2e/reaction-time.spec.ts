import { expect, type Page, test } from '@playwright/test';
import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import en from '../app/src/i18n/en.json' with { type: 'json' };
import { expectAccessible, newLearner, nextCard, projectId, wipeEmulators } from './support.ts';

type Probe = { reaction?: Promise<number> };

let admin: App;

test.beforeAll(() => {
  admin = initializeApp({ projectId }, 'e2e-reaction-time');
});

test.afterAll(async () => {
  await deleteApp(admin);
});

test.beforeEach(async ({ request }) => {
  await wipeEmulators(request);
});

const watchReaction = (page: Page): Promise<void> =>
  page.evaluate((next) => {
    (window as Probe).reaction = new Promise<number>((resolve) => {
      let t0: number | undefined;
      const onKey = (event: KeyboardEvent): void => {
        if (event.key === 'Enter') t0 = event.timeStamp;
      };
      document.addEventListener('keydown', onKey, { capture: true });
      const observer = new MutationObserver(() => {
        if (t0 === undefined) return;
        const verdict = Array.from(document.querySelectorAll('[role=status]')).some((status) => (status.textContent?.trim() ?? '') !== '');
        const nextButton = Array.from(document.querySelectorAll('button')).some((button) => button.textContent?.trim() === next);
        if (!verdict || !nextButton) return;
        observer.disconnect();
        document.removeEventListener('keydown', onKey, { capture: true });
        const start = t0;
        requestAnimationFrame(() => setTimeout(() => resolve(performance.now() - start)));
      });
      observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    });
  }, en['session.next']);

test('a typed card shows its verdict within 100 ms at 4x CPU throttling', async ({ page, request }) => {
  await newLearner(page, admin, 'reaction.learner@example.com');
  await request.post(`http://127.0.0.1:5001/${projectId}/${FUNCTIONS_REGION}/check`, { data: { data: {} } });
  await page.goto('/#/lesson/L01');
  await page.getByRole('button', { name: en['lesson.practise.all'] }).click();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const field = page.getByLabel(en['session.answer']);
  const summary = page.getByRole('heading', { name: en['session.summary.title'] });
  const samples: number[] = [];
  while (!(await summary.isVisible())) {
    if (await field.isVisible()) {
      await field.fill('qqq');
      await watchReaction(page);
      await field.press('Enter');
      samples.push(await page.evaluate(() => (window as Probe).reaction as Promise<number>));
    } else {
      await page.getByRole('button', { name: 'lives', exact: true }).click();
    }
    await nextCard(page);
    await expect(page.getByRole('button', { name: en['session.next'] })).toBeHidden();
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await expectAccessible(page);
  console.log(`reaction samples (ms): ${samples.map((sample) => sample.toFixed(1)).join(', ')}`);
  expect(samples.length).toBeGreaterThanOrEqual(3);
  const sorted = [...samples].sort((a, b) => a - b);
  expect(sorted[sorted.length - 2]).toBeLessThan(100);
});
