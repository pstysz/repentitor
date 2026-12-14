export const SIGN_IN_START_LIMIT_MS = 3_000;
export const SIGN_IN_CLOSE_GRACE_MS = 8_000;

// Mirrors _isIOSStandalone of @firebase/auth: the guard must act in exactly the case where the SDK cannot see the sheet close.
export function opensStandaloneWindow(nav: { userAgent: string; standalone?: boolean | undefined }): boolean {
  const ios = /iphone|ipad|ipod/i.test(nav.userAgent) || (/macintosh/i.test(nav.userAgent) && /mobile/i.test(nav.userAgent));
  return ios && !!nav.standalone;
}

export type GuardEnv = {
  doc: Document;
  standalone: boolean;
  setTimeout: (handler: () => void, ms: number) => number;
  clearTimeout: (handle: number) => void;
};

function codedError(code: string): Error & { code: string } {
  return Object.assign(new Error(`Firebase: Error (${code}).`), { code });
}

export function guardStandaloneSignIn(start: () => Promise<void>, env: GuardEnv): Promise<void> {
  if (!env.standalone) return start();
  return new Promise<void>((resolve, reject) => {
    let startTimer: number | undefined;
    let graceTimer: number | undefined;
    let wasHidden = false;

    const finish = (): void => {
      if (startTimer !== undefined) env.clearTimeout(startTimer);
      if (graceTimer !== undefined) env.clearTimeout(graceTimer);
      env.doc.removeEventListener('visibilitychange', onVisibility);
    };
    const fail = (code: string): void => {
      finish();
      reject(codedError(code));
    };
    function onVisibility(): void {
      if (env.doc.visibilityState === 'hidden') {
        wasHidden = true;
        if (startTimer !== undefined) env.clearTimeout(startTimer);
        startTimer = undefined;
        if (graceTimer !== undefined) env.clearTimeout(graceTimer);
        graceTimer = undefined;
      } else if (wasHidden && graceTimer === undefined) {
        graceTimer = env.setTimeout(() => fail('auth/popup-closed-by-user'), SIGN_IN_CLOSE_GRACE_MS);
      }
    }

    env.doc.addEventListener('visibilitychange', onVisibility);
    startTimer = env.setTimeout(() => fail('auth/popup-not-opened'), SIGN_IN_START_LIMIT_MS);
    start().then(
      () => {
        finish();
        resolve();
      },
      (failure: unknown) => {
        finish();
        reject(failure);
      },
    );
  });
}
