import { type FirebaseApp, initializeApp } from 'firebase/app';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';
import { parseFirebaseConfig } from './firebase-config.ts';

type BootEnv = { VITE_FIREBASE_CONFIG?: string; VITE_EMULATORS?: string };

function usesEmulators(env: BootEnv): boolean {
  return env.VITE_EMULATORS === '1';
}

export const isEmulatorBuild: boolean = usesEmulators(import.meta.env);

export function boot(env: BootEnv): FirebaseApp {
  if (!usesEmulators(env)) return initializeApp(parseFirebaseConfig(env.VITE_FIREBASE_CONFIG));
  const app = initializeApp({ projectId: 'demo-repentitor', apiKey: 'demo-key', appId: 'demo-app' });
  connectFirestoreEmulator(getFirestore(app), '127.0.0.1', 8080);
  return app;
}
