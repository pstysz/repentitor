import { expect, type Locator, type Page, test } from '@playwright/test';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import en from '../app/src/i18n/en.json' with { type: 'json' };
import { answerTyped, mainNav, newLearner, openRegistration, practiseExercises, projectId, signUp, wipeEmulators } from './support.ts';

type Box = { x: number; y: number; width: number; height: number };
type Insets = { top: number; bottom: number; left: number; right: number };
type Area = { left: number; top: number; right: number; bottom: number };

const width = 402;
const height = 874;

let admin: App;

test.use({ viewport: { width, height } });

test.beforeAll(() => {
  admin = initializeApp({ projectId }, 'e2e-safe-area');
});

test.afterAll(async () => {
  await deleteApp(admin);
});

test.beforeEach(async ({ request }) => {
  await wipeEmulators(request);
});

const setInsets = async (page: Page, insets: Insets): Promise<void> => {
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setSafeAreaInsetsOverride', { insets });
};

const boxOf = async (locator: Locator): Promise<Box> => {
  const box = await locator.boundingBox();
  if (box === null) throw new Error('no box');
  return box;
};

const labelBoxOf = (link: Locator): Promise<Box> =>
  link.evaluate((el) => {
    const range = document.createRange();
    if (el.lastChild === null) throw new Error('no label');
    range.selectNodeContents(el.lastChild);
    const { x, y, width, height } = range.getBoundingClientRect();
    return { x, y, width, height };
  });

const expectInside = (box: Box, area: Partial<Area>, name: string): void => {
  if (area.left !== undefined) expect(box.x, `${name} left`).toBeGreaterThanOrEqual(area.left);
  if (area.top !== undefined) expect(box.y, `${name} top`).toBeGreaterThanOrEqual(area.top);
  if (area.right !== undefined) expect(box.x + box.width, `${name} right`).toBeLessThanOrEqual(area.right);
  if (area.bottom !== undefined) expect(box.y + box.height, `${name} bottom`).toBeLessThanOrEqual(area.bottom);
};

const expectNavInside = async (page: Page, area: Area): Promise<Box[]> => {
  const links = await mainNav(page).getByRole('link').all();
  expect(links).toHaveLength(5);
  const boxes: Box[] = [];
  for (const link of links) {
    const name = (await link.textContent()) ?? '';
    const box = await boxOf(link);
    const label = await labelBoxOf(link);
    expectInside(box, area, `${name} link`);
    expectInside(label, area, `${name} label`);
    expectInside(label, { left: box.x, right: box.x + box.width }, `${name} label in its link`);
    boxes.push(box);
  }
  return boxes;
};

const views = [
  ['/#/training', 'view.training.title'],
  ['/#/review', 'view.review.title'],
  ['/#/library', 'view.library.title'],
  ['/#/progress', 'view.progress.title'],
  ['/#/profile', 'view.profile.title'],
] as const;

const heading = (page: Page) => page.getByRole('heading', { level: 1 });

test('the bars keep their content inside the safe area', async ({ page }) => {
  await newLearner(page, admin, 'safe.area@example.com');
  await page.goto('/#/training');
  await expect(heading(page)).toHaveText(en['view.training.title']);

  const links = mainNav(page).getByRole('link');
  const first = await boxOf(links.first());
  const last = await boxOf(links.last());
  expect(first.x).toBe(0);
  expect(last.x + last.width).toBe(width);
  for (const box of [first, last]) {
    expect(box.y + box.height).toBe(height);
    expect(box.height).toBe(64);
  }
  const band = await boxOf(page.locator('header'));
  expect(band.y).toBe(0);
  expect(band.height).toBe(48);

  await page.setViewportSize({ width: 1024, height });
  expect(await boxOf(mainNav(page))).toEqual({ x: 0, y: 0, width: 104, height });
  expect(await boxOf(links.first())).toEqual({ x: 8, y: 16, width: 88, height: 72 });
  await page.setViewportSize({ width, height });

  await setInsets(page, { top: 62, bottom: 34, left: 0, right: 0 });
  await page.reload();
  const safe = { left: 0, top: 62, right: width, bottom: height - 34 };
  for (const [path, title] of views) {
    await page.goto(path);
    await expect(heading(page)).toHaveText(en[title]);
    expectInside(await boxOf(heading(page)), safe, `${title} heading`);
    const boxes = await expectNavInside(page, safe);
    expect(boxes[0]?.x).toBeGreaterThanOrEqual(12);
    const end = boxes.at(-1);
    expect(end && end.x + end.width).toBeLessThanOrEqual(width - 12);
  }

  await practiseExercises(page, 'H01');
  await answerTyped(page, 'at');
  expect((await boxOf(heading(page))).y).toBeGreaterThanOrEqual(62);
  expectInside(await boxOf(page.getByRole('button', { name: en['session.next'] })), { bottom: height - 34 }, 'next button');

  await setInsets(page, { top: 62, bottom: 34, left: 20, right: 20 });
  await page.reload();
  await page.goto('/#/training');
  await expect(heading(page)).toHaveText(en['view.training.title']);
  const sides = { left: 20, top: 62, right: width - 20, bottom: height - 34 };
  await expectNavInside(page, sides);
  expectInside(await boxOf(heading(page)), sides, 'training heading');
});

const iphone: Insets = { top: 62, bottom: 34, left: 20, right: 20 };
const noInsets: Insets = { top: 0, bottom: 0, left: 0, right: 0 };
const phone: Area = { left: 20, top: 62, right: width - 20, bottom: height - 34 };

type Column = { x: number; width: number };

const expectColumn = (box: Box, expected: Column, name: string): void => {
  expect({ x: box.x, width: box.width }, name).toEqual(expected);
};

const expectCentred = (box: Box, name: string, area: Pick<Area, 'top' | 'bottom'> = { top: 0, bottom: height }): void => {
  expect(box.y, `${name} centred`).toBeCloseTo(area.top + (area.bottom - area.top - box.height) / 2, 1);
};

const scrollToEnd = (page: Page): Promise<void> => page.locator('#root').evaluate((el) => el.scrollTo(0, el.scrollHeight));

test('sign-in and onboarding stay inside the safe area', async ({ page }) => {
  openRegistration();
  await page.goto('/');
  const signIn = page.getByRole('button', { name: en['signIn.google'] });
  await expect(signIn).toBeVisible();
  expectColumn(await boxOf(signIn), { x: 16, width: 370 }, 'sign-in button');
  expectColumn(await boxOf(page.getByRole('main')), { x: 0, width: 402 }, 'sign-in page');

  await setInsets(page, iphone);
  await page.reload();
  await expect(signIn).toBeVisible();
  expectInside(await boxOf(signIn), phone, 'sign-in button');

  await signUp(page, 'safe.area.pages@example.com');
  expectInside(await boxOf(page.getByRole('heading', { name: en['onboarding.title'] })), phone, 'onboarding heading');
  await scrollToEnd(page);
  const submit = page.getByRole('button', { name: en['onboarding.submit'] });
  expectInside(await boxOf(submit), phone, 'onboarding submit');

  await setInsets(page, noInsets);
  await page.reload();
  await expect(submit).toBeVisible();
  await page.locator('#root').evaluate((el) => el.scrollTo(0, 0));
  expectColumn(await boxOf(page.getByRole('heading', { name: en['onboarding.title'] })), { x: 16, width: 370 }, 'onboarding heading');
  await scrollToEnd(page);
  expectColumn(await boxOf(submit), { x: 16, width: 370 }, 'onboarding submit');
});

test.describe('storage consent', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('the storage consent card stays inside the safe area', async ({ page }) => {
    await page.goto('/');
    const card = page.getByRole('region', { name: en['storageConsent.title'] });
    await expect(card).toBeVisible();
    expectColumn(await boxOf(page.getByRole('heading', { name: en['storageConsent.title'] })), { x: 41, width: 320 }, 'consent heading');
    expectColumn(await boxOf(card), { x: 16, width: 370 }, 'consent card');

    await setInsets(page, iphone);
    await page.reload();
    await expect(card).toBeVisible();
    expectInside(await boxOf(card), phone, 'consent card');
    expectInside(await boxOf(page.getByRole('button', { name: en['storageConsent.accept'] })), phone, 'consent accept');
  });
});

test('dialogs stay inside the safe area', async ({ page }) => {
  await newLearner(page, admin, 'safe.area.dialogs@example.com');

  const deletion = async (): Promise<Box> => {
    await page.goto('/#/profile');
    await page.getByRole('button', { name: en['profile.data.deleteAccount'] }).click();
    const box = await boxOf(page.getByRole('alertdialog', { name: en['accountDeletion.title'] }));
    await page.getByRole('button', { name: en['accountDeletion.keep'] }).click();
    return box;
  };
  const skip = async (): Promise<Box> => {
    await practiseExercises(page, 'H01');
    await page.getByRole('button', { name: en['session.skip'] }).click();
    const box = await boxOf(page.getByRole('dialog', { name: en['session.skipDialog.title'] }));
    await page.getByRole('button', { name: en['session.skipDialog.cancel'] }).click();
    return box;
  };

  const deletionBox = await deletion();
  expectColumn(deletionBox, { x: 16, width: 370 }, 'account deletion dialog');
  expectCentred(deletionBox, 'account deletion dialog');
  const skipBox = await skip();
  expectColumn(skipBox, { x: 16, width: 370 }, 'skip dialog');
  expectCentred(skipBox, 'skip dialog');

  await setInsets(page, iphone);
  await page.reload();
  const deletionWithInsets = await deletion();
  expectInside(deletionWithInsets, phone, 'account deletion dialog');
  expectCentred(deletionWithInsets, 'account deletion dialog with insets', phone);
  const skipWithInsets = await skip();
  expectInside(skipWithInsets, phone, 'skip dialog');
  expectCentred(skipWithInsets, 'skip dialog with insets', phone);
});

test('the status strip keeps the band plate above each dialog scrim', async ({ page }) => {
  await newLearner(page, admin, 'safe.area.strip@example.com');
  await setInsets(page, iphone);
  await page.reload();

  const strip = { x: 0, y: 0, width, height: iphone.top };
  const grab = (): Promise<Buffer> => page.screenshot({ clip: strip, animations: 'disabled' });
  const expectStripKept = async (open: () => Promise<Locator>, close: () => Promise<void>, name: string): Promise<void> => {
    const closed = await grab();
    const dialog = await open();
    await expect(dialog).toBeVisible();
    const opened = await grab();
    expect(opened.equals(closed), `${name} leaves the strip as it was`).toBe(true);
    await close();
    await expect(dialog).toBeHidden();
  };

  await practiseExercises(page, 'H01');
  await expectStripKept(
    async () => {
      await page.getByRole('button', { name: en['session.skip'] }).click();
      return page.getByRole('dialog', { name: en['session.skipDialog.title'] });
    },
    () => page.getByRole('button', { name: en['session.skipDialog.cancel'] }).click(),
    'skip dialog',
  );

  await answerTyped(page, 'at');
  await expectStripKept(
    async () => {
      await page.getByRole('button', { name: en['session.more'] }).click();
      await page.getByRole('menuitem', { name: en['report.open'] }).click();
      return page.getByRole('dialog', { name: en['report.title'] });
    },
    () => page.getByRole('button', { name: en['report.cancel'] }).click(),
    'report dialog',
  );

  await page.goto('/#/profile');
  await expect(heading(page)).toHaveText(en['view.profile.title']);
  await expectStripKept(
    async () => {
      await page.getByRole('button', { name: en['profile.data.deleteAccount'] }).click();
      return page.getByRole('alertdialog', { name: en['accountDeletion.title'] });
    },
    () => page.getByRole('button', { name: en['accountDeletion.keep'] }).click(),
    'account deletion dialog',
  );
});
