import { expect, type Locator, type Page, test } from '@playwright/test';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import en from '../app/src/i18n/en.json' with { type: 'json' };
import { tokens } from '../app/src/theme/tokens.generated.ts';
import {
  answerTyped,
  type Insets,
  mainNav,
  newLearner,
  openRegistration,
  openTranslationsCard,
  practiseExercises,
  projectId,
  setInsets,
  signUp,
  wipeEmulators,
} from './support.ts';

type Box = { x: number; y: number; width: number; height: number };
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

const focusRingOf = (link: Locator): Promise<{ visible: boolean; offset: string }> =>
  link.evaluate((el) => {
    el.focus();
    return { visible: el.matches(':focus-visible'), offset: getComputedStyle(el).outlineOffset };
  });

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
  await setInsets(page, { top: 0, bottom: 20, left: 0, right: 0 });
  await page.reload();
  await expect(heading(page)).toHaveText(en['view.training.title']);
  expect(await boxOf(links.first())).toEqual({ x: 8, y: 16, width: 88, height: 72 });
  expect(await focusRingOf(links.first())).toEqual({ visible: true, offset: '-3px' });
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
  await openRegistration(admin);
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

const measured: Insets = { top: 0, bottom: 34, left: 0, right: 0 };
const measuredHeight = 812;

test('the bars follow the rule set at the measured insets', async ({ page }) => {
  await page.setViewportSize({ width, height: measuredHeight });
  await newLearner(page, admin, 'safe.area.measured@example.com');
  await setInsets(page, measured);
  await page.reload();
  const safeBottom = measuredHeight - measured.bottom;

  for (const [path, title] of views) {
    await page.goto(path);
    await expect(heading(page)).toHaveText(en[title]);
    expect(await boxOf(page.locator('header')), `${title} band`).toEqual({ x: 0, y: 0, width, height: 48 });
    const bar = await boxOf(mainNav(page));
    expect({ x: bar.x, width: bar.width }, `${title} tab bar`).toEqual({ x: 0, width });
    expect(bar.y + bar.height, `${title} tab bar bottom`).toBeCloseTo(measuredHeight, 0);
    await expectNavInside(page, { left: 0, top: 0, right: width, bottom: safeBottom });
    for (const link of await mainNav(page).getByRole('link').all()) {
      const name = `${title} ${await link.textContent()}`;
      const box = await boxOf(link);
      const label = await labelBoxOf(link);
      expect(box.y + box.height, `${name} link bottom`).toBeCloseTo(safeBottom, 0);
      expect(box.height, `${name} link height`).toBeGreaterThanOrEqual(48);
      const space = box.y + box.height - (label.y + label.height);
      expect.soft(space, `${name} space below the label`).toBeGreaterThanOrEqual(0);
      expect.soft(space, `${name} space below the label`).toBeLessThanOrEqual(3);
    }
  }

  const link = mainNav(page).getByRole('link').first();
  expect.soft(await focusRingOf(link), 'focus ring at the bottom inset').toEqual({ visible: true, offset: '0px' });
  await setInsets(page, noInsets);
  await page.reload();
  await expect(heading(page)).toHaveText(en['view.profile.title']);
  expect(await focusRingOf(link), 'focus ring without an inset').toEqual({ visible: true, offset: '-3px' });
});

test('the session action row takes the bottom inset at the measured insets', async ({ page }) => {
  await page.setViewportSize({ width, height: measuredHeight });
  await newLearner(page, admin, 'safe.area.session@example.com');
  await setInsets(page, measured);
  await page.reload();
  await practiseExercises(page, 'H01');

  await expect(mainNav(page)).toHaveCount(0);
  const row = page.locator('[data-reveal]');
  await expect(row).toHaveCSS('padding-bottom', '34px');
  const check = page.getByRole('button', { name: en['session.check'], exact: true });
  await expect(check).toBeVisible();
  const rowBox = await boxOf(row);
  const checkBox = await boxOf(check);
  expect(rowBox.y + rowBox.height - (checkBox.y + checkBox.height), 'space below the Check button').toBeCloseTo(measured.bottom, 0);
});

test('the toast keeps its gap to the tab bar and the side insets', async ({ page }) => {
  await page.setViewportSize({ width, height: measuredHeight });
  await newLearner(page, admin, 'safe.area.toast@example.com');
  const rounds: [string, Insets][] = [
    ['measured', measured],
    ['none', noInsets],
    ['iphone', iphone],
  ];
  for (const [name, insets] of rounds) {
    await setInsets(page, insets);
    await page.reload();
    await page.goto('/#/profile');
    await expect(heading(page)).toHaveText(en['view.profile.title']);
    const field = page.getByLabel(en['profile.displayName']);
    await field.fill(`Learner ${name}`);
    await page.getByRole('button', { name: en['profile.save'] }).click();
    const toast = page.getByRole('region', { name: en['toast.label'] }).locator('div').filter({ hasText: en['profile.saved'] }).first();
    await expect(toast).toBeVisible();
    const box = await boxOf(toast);
    expect((await boxOf(mainNav(page))).y - (box.y + box.height), `${name} toast gap`).toBeCloseTo(16, 0);
    if (insets !== iphone) continue;
    for (const [part, area] of [
      ['toast', box],
      ['display name field', await boxOf(field)],
    ] as const) {
      expect.soft(area.x, `${part} left`).toBeGreaterThanOrEqual(iphone.left);
      expect.soft(area.x + area.width, `${part} right`).toBeLessThanOrEqual(width - iphone.right);
    }
  }
});

const coloursOf = async (page: Page, clip: Box): Promise<string[]> => {
  const png = await page.screenshot({ clip, animations: 'disabled' });
  return page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
    if (context === null) throw new Error('no 2d context');
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    const colours = new Set<string>();
    for (let i = 0; i < data.length; i += 4) {
      colours.add(`#${Array.from(data.slice(i, i + 3), (value) => value.toString(16).padStart(2, '0')).join('')}`);
    }
    return [...colours];
  }, png.toString('base64'));
};

test('the top strip takes the band plate, or the page ground without a band', async ({ page }) => {
  const insets: Insets = { top: 62, bottom: 34, left: 0, right: 0 };
  const strip = { x: 0, y: 0, width, height: insets.top };
  await page.emulateMedia({ colorScheme: 'light' });
  await openRegistration(admin);
  await page.goto('/');
  await setInsets(page, insets);
  await page.reload();
  await expect(page.getByRole('button', { name: en['signIn.google'] })).toBeVisible();
  expect(await coloursOf(page, strip), 'strip without a band').toEqual([tokens.colors.light.bg]);

  await newLearner(page, admin, 'safe.area.ground@example.com');
  await openTranslationsCard(page);
  expect(await coloursOf(page, strip), 'strip under a translations band').toEqual([tokens.colors.light['line-translations-plate']]);
});
