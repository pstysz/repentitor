import type { FirebaseApp } from 'firebase/app';
import { CustomProvider, getToken, initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';

export const RECAPTCHA_ENTERPRISE_SCRIPT = 'https://www.google.com/recaptcha/enterprise.js?render=explicit';

const EMULATOR_TOKEN_LIFETIME_MS = 3_600_000;

const warmUps = new WeakMap<FirebaseApp, { promise: Promise<void>; settle: () => void }>();

function warmUpOf(app: FirebaseApp): { promise: Promise<void>; settle: () => void } {
  let warmUp = warmUps.get(app);
  if (warmUp === undefined) {
    const { promise, resolve } = Promise.withResolvers<void>();
    warmUp = { promise, settle: () => resolve() };
    warmUps.set(app, warmUp);
  }
  return warmUp;
}

export function appCheckWarm(app: FirebaseApp): Promise<void> {
  return warmUps.get(app)?.promise ?? Promise.resolve();
}

export function startEmulatorAppCheck(app: FirebaseApp): void {
  initializeAppCheck(app, {
    provider: new CustomProvider({
      getToken: async () => ({ token: 'emulator', expireTimeMillis: Date.now() + EMULATOR_TOKEN_LIFETIME_MS }),
    }),
    isTokenAutoRefreshEnabled: false,
  });
  warmUpOf(app).settle();
}

type RecaptchaWindow = Window & { grecaptcha?: { enterprise?: { ready: (callback: () => void) => void } } };

export function startAppCheck(app: FirebaseApp, siteKey: string, win: Window = window): void {
  const warmUp = warmUpOf(app);
  const script = win.document.createElement('script');
  script.src = RECAPTCHA_ENTERPRISE_SCRIPT;
  script.addEventListener(
    'load',
    () => {
      (win as RecaptchaWindow).grecaptcha?.enterprise?.ready(() => {
        const appCheck = initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(siteKey), isTokenAutoRefreshEnabled: true });
        getToken(appCheck).then(warmUp.settle, warmUp.settle);
      });
    },
    { once: true },
  );
  script.addEventListener(
    'error',
    () => {
      script.remove();
      warmUp.settle();
      win.addEventListener('online', () => startAppCheck(app, siteKey, win), { once: true });
    },
    { once: true },
  );
  win.document.head.append(script);
}
