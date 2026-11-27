import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import { type FirebaseApp, initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import {
  CACHE_SIZE_UNLIMITED,
  connectFirestoreEmulator,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions } from 'firebase/functions';
import { BootError, parseFirebaseConfig } from './firebase-config.ts';

type BootEnv = { VITE_FIREBASE_CONFIG?: string; VITE_EMULATORS?: string; VITE_RECAPTCHA_SITE_KEY?: string };

function usesEmulators(env: BootEnv): boolean {
  return env.VITE_EMULATORS === '1';
}

export const isEmulatorBuild: boolean = usesEmulators(import.meta.env);

function persistentCache() {
  return { localCache: persistentLocalCache({ cacheSizeBytes: CACHE_SIZE_UNLIMITED, tabManager: persistentMultipleTabManager() }) };
}

export function boot(env: BootEnv): FirebaseApp {
  if (!usesEmulators(env)) {
    const app = initializeApp(parseFirebaseConfig(env.VITE_FIREBASE_CONFIG));
    if (import.meta.env.VITE_TARGET !== 'production') {
      if (!env.VITE_RECAPTCHA_SITE_KEY) throw new BootError('VITE_RECAPTCHA_SITE_KEY is missing');
      initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(env.VITE_RECAPTCHA_SITE_KEY), isTokenAutoRefreshEnabled: true });
    }
    initializeFirestore(app, persistentCache());
    return app;
  }
  const app = initializeApp({ projectId: 'demo-repentitor', apiKey: 'demo-key', appId: 'demo-app', authDomain: '127.0.0.1' });
  connectFirestoreEmulator(initializeFirestore(app, persistentCache()), '127.0.0.1', 8080);
  connectAuthEmulator(getAuth(app), 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFunctionsEmulator(getFunctions(app, FUNCTIONS_REGION), '127.0.0.1', 5001);
  return app;
}
