import type { FirebaseApp } from 'firebase/app';
import { CustomProvider, getToken, initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { appCheckWarm, RECAPTCHA_ENTERPRISE_SCRIPT, startAppCheck, startEmulatorAppCheck } from './app-check.ts';

vi.mock('firebase/app-check', () => ({
  initializeAppCheck: vi.fn(() => ({ fake: 'app-check' })),
  getToken: vi.fn(async () => ({ token: 'token' })),
  ReCaptchaEnterpriseProvider: vi.fn(function ReCaptchaEnterpriseProvider() {}),
  CustomProvider: vi.fn(function CustomProvider(this: { options: unknown }, options: unknown) {
    this.options = options;
  }),
}));

afterEach(() => {
  vi.clearAllMocks();
  Reflect.deleteProperty(window, 'grecaptcha');
  for (const script of document.head.querySelectorAll('script')) script.remove();
});

let app: FirebaseApp;

beforeEach(() => {
  app = { name: 'test-app' } as FirebaseApp;
});

function provideRecaptcha(): (() => void)[] {
  const queued: (() => void)[] = [];
  Object.assign(window, { grecaptcha: { enterprise: { ready: (callback: () => void) => queued.push(callback) } } });
  return queued;
}

function runAll(callbacks: (() => void)[]): void {
  for (const callback of callbacks) callback();
}

function recaptchaScripts(): HTMLScriptElement[] {
  return [...document.head.querySelectorAll('script')].filter((script) => script.src === RECAPTCHA_ENTERPRISE_SCRIPT);
}

function onlyScript(): HTMLScriptElement {
  const scripts = recaptchaScripts();
  expect(scripts).toHaveLength(1);
  return scripts[0] as HTMLScriptElement;
}

test('appends the reCAPTCHA Enterprise script and starts nothing before it loads', () => {
  startAppCheck(app, 'site-key');
  expect(RECAPTCHA_ENTERPRISE_SCRIPT).toBe('https://www.google.com/recaptcha/enterprise.js?render=explicit');
  expect(document.head.querySelectorAll('script')).toHaveLength(1);
  onlyScript();
  expect(initializeAppCheck).not.toHaveBeenCalled();
});

test('starts App Check with the site key and auto-refresh after the script loads', () => {
  startAppCheck(app, 'site-key');
  const queued = provideRecaptcha();
  onlyScript().dispatchEvent(new Event('load'));
  expect(initializeAppCheck).not.toHaveBeenCalled();
  runAll(queued);
  expect(ReCaptchaEnterpriseProvider).toHaveBeenCalledWith('site-key');
  const provider = vi.mocked(ReCaptchaEnterpriseProvider).mock.instances[0];
  expect(initializeAppCheck).toHaveBeenCalledOnce();
  expect(initializeAppCheck).toHaveBeenCalledWith(app, { provider, isTokenAutoRefreshEnabled: true });
});

test('a failed load removes the script and retries on the next online event', () => {
  startAppCheck(app, 'site-key');
  onlyScript().dispatchEvent(new Event('error'));
  expect(document.head.querySelectorAll('script')).toHaveLength(0);
  expect(initializeAppCheck).not.toHaveBeenCalled();
  window.dispatchEvent(new Event('online'));
  const queued = provideRecaptcha();
  onlyScript().dispatchEvent(new Event('load'));
  runAll(queued);
  expect(initializeAppCheck).toHaveBeenCalledOnce();
});

test('a second failure waits for another online event', () => {
  startAppCheck(app, 'site-key');
  onlyScript().dispatchEvent(new Event('error'));
  window.dispatchEvent(new Event('online'));
  onlyScript().dispatchEvent(new Event('error'));
  expect(document.head.querySelectorAll('script')).toHaveLength(0);
  window.dispatchEvent(new Event('online'));
  onlyScript();
  expect(initializeAppCheck).not.toHaveBeenCalled();
});

test('a loaded script without grecaptcha.enterprise starts nothing', () => {
  startAppCheck(app, 'site-key');
  onlyScript().dispatchEvent(new Event('load'));
  expect(initializeAppCheck).not.toHaveBeenCalled();
  expect(recaptchaScripts()).toHaveLength(1);
});

test('a loaded loader whose ready never fires starts nothing', () => {
  startAppCheck(app, 'site-key');
  provideRecaptcha();
  onlyScript().dispatchEvent(new Event('load'));
  expect(initializeAppCheck).not.toHaveBeenCalled();
});

test('the emulator build starts App Check once with a custom provider and no auto-refresh', () => {
  startEmulatorAppCheck(app);
  expect(CustomProvider).toHaveBeenCalledOnce();
  const provider = vi.mocked(CustomProvider).mock.instances[0];
  expect(initializeAppCheck).toHaveBeenCalledOnce();
  expect(initializeAppCheck).toHaveBeenCalledWith(app, { provider, isTokenAutoRefreshEnabled: false });
  expect(recaptchaScripts()).toHaveLength(0);
});

test('the emulator provider resolves a non-empty token that expires in the future', async () => {
  startEmulatorAppCheck(app);
  const [options] = vi.mocked(CustomProvider).mock.calls[0] as [{ getToken: () => Promise<{ token: string; expireTimeMillis: number }> }];
  const result = await options.getToken();
  expect(result.token).not.toBe('');
  expect(result.expireTimeMillis).toBeGreaterThan(Date.now());
});

async function isSettled(promise: Promise<void>): Promise<boolean> {
  const pending = Symbol('pending');
  return (await Promise.race([promise, Promise.resolve(pending)])) !== pending;
}

async function loadAndReady(): Promise<void> {
  const queued = provideRecaptcha();
  onlyScript().dispatchEvent(new Event('load'));
  runAll(queued);
  await Promise.resolve();
}

test('the warm-up is not settled before the script loads', async () => {
  startAppCheck(app, 'site-key');
  expect(await isSettled(appCheckWarm(app))).toBe(false);
});

test('the warm-up settles after ready runs and the first token arrives', async () => {
  const token = Promise.withResolvers<{ token: string }>();
  vi.mocked(getToken).mockReturnValueOnce(token.promise);
  startAppCheck(app, 'site-key');
  await loadAndReady();
  expect(getToken).toHaveBeenCalledOnce();
  expect(getToken).toHaveBeenCalledWith(vi.mocked(initializeAppCheck).mock.results[0]?.value);
  expect(await isSettled(appCheckWarm(app))).toBe(false);
  token.resolve({ token: 'token' });
  await token.promise;
  expect(await isSettled(appCheckWarm(app))).toBe(true);
});

test('the warm-up settles when the first token fails', async () => {
  vi.mocked(getToken).mockRejectedValueOnce(new Error('exchange failed'));
  startAppCheck(app, 'site-key');
  await loadAndReady();
  await Promise.resolve();
  expect(await isSettled(appCheckWarm(app))).toBe(true);
});

test('the warm-up settles when the script fails to load', async () => {
  startAppCheck(app, 'site-key');
  onlyScript().dispatchEvent(new Event('error'));
  expect(await isSettled(appCheckWarm(app))).toBe(true);
});

test('a retry after a failed load reuses the same warm-up', async () => {
  startAppCheck(app, 'site-key');
  const first = appCheckWarm(app);
  onlyScript().dispatchEvent(new Event('error'));
  window.dispatchEvent(new Event('online'));
  expect(appCheckWarm(app)).toBe(first);
});

test('the emulator start is settled at once', async () => {
  startEmulatorAppCheck(app);
  expect(await isSettled(appCheckWarm(app))).toBe(true);
});

test('an app that was never started is settled at once', async () => {
  expect(await isSettled(appCheckWarm({ name: 'other' } as FirebaseApp))).toBe(true);
});
