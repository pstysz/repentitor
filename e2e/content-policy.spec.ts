import { expect, type Page, test } from '@playwright/test';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { answerTyped, newLearner, practiseExercises, projectId, wipeEmulators } from './support.ts';

const RESPONSE_HEADERS = {
  'content-security-policy': "frame-ancestors 'none'",
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
};

type PolicyWindow = { reportPolicyViolation: (line: string) => void; addedScriptRan?: boolean };

let admin: App;

test.beforeAll(() => {
  admin = initializeApp({ projectId }, 'e2e-content-policy');
});

test.afterAll(async () => {
  await deleteApp(admin);
});

test.beforeEach(async ({ request }) => {
  await wipeEmulators(request);
});

const collectViolations = async (page: Page): Promise<string[]> => {
  const violations: string[] = [];
  await page.exposeFunction('reportPolicyViolation', (line: string) => {
    violations.push(line);
  });
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      (window as unknown as PolicyWindow).reportPolicyViolation(`${event.effectiveDirective} ${event.blockedURI}`);
    });
  });
  return violations;
};

test('the site sends the response headers on the page, a legal page and the service worker', async ({ request }) => {
  for (const path of ['/', '/privacy/', '/sw.js']) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    expect(response.headers(), path).toMatchObject(RESPONSE_HEADERS);
  }
});

test('a sign-up and one session raise no policy violation', async ({ page }) => {
  const violations = await collectViolations(page);
  await newLearner(page, admin, 'policy.learner@example.com');
  await practiseExercises(page, 'H01');
  await answerTyped(page, 'at');
  await page.evaluate(() => undefined);
  expect(violations).toEqual([]);
});

test('the page refuses an inline script that the build did not write', async ({ page }) => {
  const violations = await collectViolations(page);
  await page.goto('/');
  const ran = await page.evaluate(() => {
    const script = document.createElement('script');
    script.textContent = 'window.addedScriptRan = true';
    document.head.append(script);
    return (window as unknown as PolicyWindow).addedScriptRan === true;
  });
  expect(ran).toBe(false);
  await expect.poll(() => violations).toEqual(['script-src-elem inline']);
});
