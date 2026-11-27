import { deleteApp, getApps } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import {
  CACHE_SIZE_UNLIMITED,
  connectFirestoreEmulator,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import { afterEach, expect, test, vi } from 'vitest';
import { boot, isEmulatorBuild } from './boot.ts';
import { BootError, parseFirebaseConfig } from './firebase-config.ts';

vi.mock('firebase/firestore', async (importOriginal) => {
  const original = await importOriginal<typeof import('firebase/firestore')>();
  return {
    ...original,
    connectFirestoreEmulator: vi.fn(),
    initializeFirestore: vi.fn(original.initializeFirestore),
    persistentLocalCache: vi.fn(original.persistentLocalCache),
  };
});

vi.mock('firebase/app-check', () => ({
  initializeAppCheck: vi.fn(),
  ReCaptchaEnterpriseProvider: vi.fn(function ReCaptchaEnterpriseProvider() {}),
}));

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  await Promise.all(getApps().map((app) => deleteApp(app)));
});

const fakeConfig = {
  apiKey: 'test-key',
  authDomain: 'test.example',
  projectId: 'test-project',
  appId: 'test-app',
  messagingSenderId: 'test-sender',
};

function without(key: keyof typeof fakeConfig): string {
  const { [key]: _dropped, ...rest } = fakeConfig;
  return JSON.stringify(rest);
}

test('a valid config parses', () => {
  expect(parseFirebaseConfig(JSON.stringify(fakeConfig))).toEqual(fakeConfig);
});

test('a missing variable throws BootError', () => {
  expect(() => parseFirebaseConfig(undefined)).toThrow(BootError);
  expect(() => boot({})).toThrow(BootError);
});

test('invalid JSON throws BootError', () => {
  expect(() => parseFirebaseConfig('{not json')).toThrow(BootError);
});

test('a config without apiKey throws BootError', () => {
  expect(() => parseFirebaseConfig(without('apiKey'))).toThrow(BootError);
});

test('a config without appId throws BootError', () => {
  expect(() => parseFirebaseConfig(without('appId'))).toThrow(BootError);
});

test('an empty field throws BootError', () => {
  expect(() => parseFirebaseConfig(JSON.stringify({ ...fakeConfig, projectId: '' }))).toThrow(BootError);
});

test('an emulator build needs no variable', () => {
  const app = boot({ VITE_EMULATORS: '1' });
  expect(app.options.projectId).toBe('demo-repentitor');
  expect(connectFirestoreEmulator).toHaveBeenCalledWith(expect.anything(), '127.0.0.1', 8080);
});

test('both builds turn on the persistent cache with the multi-tab manager', async () => {
  const persistent = expect.objectContaining({ localCache: expect.objectContaining({ kind: 'persistent' }) });
  const emulatorApp = boot({ VITE_EMULATORS: '1' });
  expect(initializeFirestore).toHaveBeenLastCalledWith(emulatorApp, persistent);
  await deleteApp(emulatorApp);
  const productionApp = boot({ VITE_FIREBASE_CONFIG: JSON.stringify(fakeConfig), VITE_RECAPTCHA_SITE_KEY: 'site-key' });
  expect(initializeFirestore).toHaveBeenLastCalledWith(productionApp, persistent);
});

test('a non-emulator boot starts App Check with the site key before Firestore', () => {
  const app = boot({ VITE_FIREBASE_CONFIG: JSON.stringify(fakeConfig), VITE_RECAPTCHA_SITE_KEY: 'site-key' });
  expect(ReCaptchaEnterpriseProvider).toHaveBeenCalledWith('site-key');
  const provider = vi.mocked(ReCaptchaEnterpriseProvider).mock.instances[0];
  expect(initializeAppCheck).toHaveBeenCalledWith(app, { provider, isTokenAutoRefreshEnabled: true });
  expect(vi.mocked(initializeAppCheck).mock.invocationCallOrder[0]).toBeLessThan(
    vi.mocked(initializeFirestore).mock.invocationCallOrder[0] as number,
  );
});

test('a non-emulator boot without a site key throws BootError', () => {
  expect(() => boot({ VITE_FIREBASE_CONFIG: JSON.stringify(fakeConfig) })).toThrow(BootError);
});

test('an emulator build skips App Check', () => {
  boot({ VITE_EMULATORS: '1' });
  expect(initializeAppCheck).not.toHaveBeenCalled();
});

test('a production build skips App Check', () => {
  vi.stubEnv('VITE_TARGET', 'production');
  boot({ VITE_FIREBASE_CONFIG: JSON.stringify(fakeConfig), VITE_RECAPTCHA_SITE_KEY: 'site-key' });
  expect(initializeAppCheck).not.toHaveBeenCalled();
});

test('the persistent cache is unlimited and uses the multi-tab manager', () => {
  boot({ VITE_EMULATORS: '1' });
  expect(persistentLocalCache).toHaveBeenLastCalledWith({
    cacheSizeBytes: CACHE_SIZE_UNLIMITED,
    tabManager: expect.objectContaining({ kind: persistentMultipleTabManager().kind }),
  });
});

test('a build without VITE_EMULATORS is not an emulator build', () => {
  expect(isEmulatorBuild).toBe(false);
});
