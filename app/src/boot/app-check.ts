import type { FirebaseApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';

export const RECAPTCHA_ENTERPRISE_SCRIPT = 'https://www.google.com/recaptcha/enterprise.js?render=explicit';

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
