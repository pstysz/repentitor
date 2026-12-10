import { expect, test } from '@playwright/test';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { newLearner, projectId, wipeEmulators } from './support.ts';

const VERSIONS = { policyVersion: '2026-12-07', termsVersion: '2026-12-01' };
const RECORD_CONSENT_URL = `http://127.0.0.1:5001/${projectId}/europe-west4/recordConsent`;

let admin: App;

test.beforeAll(() => {
  admin = initializeApp({ projectId }, 'e2e');
});

test.afterAll(async () => {
  await deleteApp(admin);
});

test.beforeEach(async ({ request }) => {
  await wipeEmulators(request);
});

test('a callable succeeds with an App Check token and is refused without it', async ({ page, request }) => {
  // newLearner reloads the page after onboarding, so a cold function start would abort the call in flight.
  await request.post(RECORD_CONSENT_URL, { data: { data: VERSIONS } });
  const sent: Record<string, string>[] = [];
  page.on('request', (call) => {
    if (call.url() === RECORD_CONSENT_URL && call.method() === 'POST') sent.push(call.headers());
  });
  await getFirestore(admin).doc('platform/config').set(VERSIONS, { merge: true });
  const uid = await newLearner(page, admin, 'app.check.learner@example.com');
  await expect.poll(async () => Object.keys((await getFirestore(admin).doc(`accounts/${uid}`).get()).get('consents') ?? {})).toHaveLength(1);
  const headers = sent.at(-1);
  expect(headers?.['x-firebase-appcheck']).toBeTruthy();
  const refused = await request.post(RECORD_CONSENT_URL, {
    headers: { authorization: headers?.authorization ?? '', 'content-type': 'application/json' },
    data: { data: VERSIONS },
  });
  expect(refused.status()).toBe(401);
});
