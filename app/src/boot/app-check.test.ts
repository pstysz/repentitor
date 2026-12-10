import type { FirebaseApp } from 'firebase/app';
import { CustomProvider, initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { afterEach, expect, test, vi } from 'vitest';
import { RECAPTCHA_ENTERPRISE_SCRIPT, startAppCheck, startEmulatorAppCheck } from './app-check.ts';

vi.mock('firebase/app-check', () => ({
  initializeAppCheck: vi.fn(),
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

const app = { name: 'test-app' } as FirebaseApp;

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
