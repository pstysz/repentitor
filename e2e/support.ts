import { execFileSync } from 'node:child_process';
import AxeBuilder from '@axe-core/playwright';
import { type APIRequestContext, expect, type Locator, type Page } from '@playwright/test';
import { platformConfigPath } from '@repentitor/core/store/paths';
import type { App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import en from '../app/src/i18n/en.json' with { type: 'json' };

export const projectId = 'demo-repentitor';

export const wipeEmulators = async (request: APIRequestContext): Promise<void> => {
  const accounts = await request.delete(`http://127.0.0.1:9099/emulator/v1/projects/${projectId}/accounts`);
  expect(accounts.ok()).toBe(true);
  const documents = await request.delete(`http://127.0.0.1:8080/emulator/v1/projects/${projectId}/databases/(default)/documents`);
  expect(documents.ok()).toBe(true);
};

export const openGooglePopup = async (page: Page): Promise<Page> => {
  const opened = page.waitForEvent('popup');
  await page.getByRole('button', { name: en['signIn.google'] }).click();
  const popup = await opened;
  await popup.waitForLoadState('domcontentloaded');
  return popup;
};

export const pluralOne = (key: 'offline.unsynced' | 'signOut.dialog.text'): string => {
  const branch = /one \{([^}]*)\}/.exec(en[key]);
  if (branch?.[1] === undefined) throw new Error(`no one branch in ${key}`);
  return branch[1].replace('#', '1');
};

export type Insets = { top: number; bottom: number; left: number; right: number };

export const setInsets = async (page: Page, insets: Insets): Promise<void> => {
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setSafeAreaInsetsOverride', { insets });
};

export const fakeKeyboard = (visible: number): void => {
  const native = Object.getOwnPropertyDescriptor(VisualViewport.prototype, 'height')?.get;
  if (native === undefined) throw new Error('no visualViewport height');
  Object.defineProperty(VisualViewport.prototype, 'height', {
    configurable: true,
    get() {
      const open = (window as unknown as { __keyboard?: boolean }).__keyboard === true;
      return open ? visible : native.call(this);
    },
  });
};

export const mainNav = (page: Page) => page.getByRole('navigation', { name: en['nav.label'] });

export const expectAccessible = async (page: Page): Promise<void> => {
  const lines: string[] = [];
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    for (const violation of violations) {
      lines.push(`${colorScheme} ${violation.id}: ${violation.nodes.flatMap((node) => node.target).join(', ')}`);
    }
  }
  await page.emulateMedia({ colorScheme: null });
  expect(lines, 'axe violations').toEqual([]);
};

export const acceptOnboardingBoxes = async (page: Page): Promise<void> => {
  const [before = '', after = ''] = en['onboarding.age'].split('{age}').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  await page.getByRole('checkbox', { name: new RegExp(`^${before}\\d+${after}$`) }).check();
  await page.getByRole('checkbox', { name: en['consent.terms'] }).check();
};

export const openRegistration = async (admin: App): Promise<void> => {
  await getFirestore(admin)
    .doc(platformConfigPath())
    .set({ switches: { registration: 'open' } }, { merge: true });
  execFileSync(process.execPath, ['tools/platform-config.ts', '--project', projectId]);
};

export const signUp = async (page: Page, email: string): Promise<void> => {
  const popup = await openGooglePopup(page);
  await popup.locator('#add-account-button').click();
  await popup.locator('#email-input').fill(email);
  await popup.locator('#sign-in').click();
  await expect(page.getByRole('heading', { name: en['onboarding.title'] })).toBeVisible();
};

export const newLearner = async (page: Page, admin: App, email: string): Promise<string> => {
  await openRegistration(admin);
  await page.goto('/');
  await signUp(page, email);
  await page.getByLabel(en['profile.displayName']).fill('New Learner');
  await acceptOnboardingBoxes(page);
  await page.getByLabel(en['profile.nativeLanguage']).selectOption('pl');
  await page.getByLabel(en['profile.level']).selectOption('B1');
  await page.getByRole('button', { name: en['onboarding.submit'] }).click();
  await expect(mainNav(page)).toBeVisible();
  const { uid } = await getAuth(admin).getUserByEmail(email);
  expect(execFileSync(process.execPath, ['tools/seed-content.ts', '--uid', uid], { encoding: 'utf8' })).toContain('seeded: L01, H01');
  await page.reload();
  await expect(mainNav(page)).toBeVisible();
  return uid;
};

export const practiseExercises = async (page: Page, lessonId: string): Promise<void> => {
  await page.goto(`/#/lesson/${lessonId}`);
  await page.getByRole('tab', { name: en['lesson.tab.exercises'] }).click();
  await page.getByRole('button', { name: en['lesson.practise.exercises'] }).click();
};

const verdict = (page: Page, text: string) => page.getByRole('status').filter({ hasText: new RegExp(`^${text}$`) });

export const answerTyped = async (page: Page, answer: string): Promise<void> => {
  const field = page.getByLabel(en['session.answer']);
  await field.fill(answer);
  await field.press('Enter');
  await expect(verdict(page, en['session.verdict.correct'])).toHaveCount(1);
};

export const answerChoice = async (page: Page, option: string): Promise<void> => {
  await page.getByRole('button', { name: option, exact: true }).click();
  await expect(verdict(page, en['session.verdict.correct'])).toHaveCount(1);
};

export const nextCard = async (page: Page): Promise<void> => {
  await page.getByRole('button', { name: en['session.next'] }).click();
};

export const openTranslationsCard = async (page: Page): Promise<Locator> => {
  await practiseExercises(page, 'H01');
  await answerTyped(page, 'at');
  await nextCard(page);
  await answerChoice(page, 'in');
  await nextCard(page);
  await answerTyped(page, 'See you on Friday.');
  await nextCard(page);
  const band = page.locator('header[data-line="translations"]');
  await expect(band).toBeVisible();
  return band;
};

export const reviewKeys = async (admin: App, uid: string): Promise<string[]> => {
  const days = await getFirestore(admin).collection(`learners/${uid}/reviewLog`).get();
  return days.docs.flatMap((day) => Object.values(day.get('r') as Record<string, { k: string }>).map((record) => record.k)).sort();
};

export const progressOf = async (admin: App, uid: string, lessonId: string): Promise<{ items: string[]; exercises: string[] } | null> => {
  const doc = await getFirestore(admin).doc(`learners/${uid}/progress/${lessonId}`).get();
  if (!doc.exists) return null;
  return { items: Object.keys(doc.get('items') ?? {}).sort(), exercises: Object.keys(doc.get('exercises') ?? {}).sort() };
};
