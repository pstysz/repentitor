import type { FirebaseApp } from 'firebase/app';
import { CustomProvider, initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';

export const RECAPTCHA_ENTERPRISE_SCRIPT = 'https://www.google.com/recaptcha/enterprise.js?render=explicit';

const EMULATOR_TOKEN_LIFETIME_MS = 3_600_000;

export function startEmulatorAppCheck(app: FirebaseApp): void {
  initializeAppCheck(app, {
    provider: new CustomProvider({
      getToken: async () => ({ token: 'emulator', expireTimeMillis: Date.now() + EMULATOR_TOKEN_LIFETIME_MS }),
    }),
    isTokenAutoRefreshEnabled: false,
  });
}

type RecaptchaWindow = Window & { grecaptcha?: { enterprise?: { ready: (callback: () => void) => void } } };

export function startAppCheck(app: FirebaseApp, siteKey: string, win: Window = window): void {
  const script = win.document.createElement('script');
  script.src = RECAPTCHA_ENTERPRISE_SCRIPT;
  script.addEventListener(
    'load',
    () => {
      (win as RecaptchaWindow).grecaptcha?.enterprise?.ready(() => {
        initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(siteKey), isTokenAutoRefreshEnabled: true });
      });
    },
    { once: true },
  );
  script.addEventListener(
    'error',
    () => {
      script.remove();
      win.addEventListener('online', () => startAppCheck(app, siteKey, win), { once: true });
    },
    { once: true },
  );
  win.document.head.append(script);
}
