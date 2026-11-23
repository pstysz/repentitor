import { connectFirestoreEmulator } from 'firebase/firestore';
import { expect, test, vi } from 'vitest';
import { boot, isEmulatorBuild } from './boot.ts';
import { BootError, parseFirebaseConfig } from './firebase-config.ts';

vi.mock('firebase/firestore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/firestore')>()),
  connectFirestoreEmulator: vi.fn(),
}));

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

test('a build without VITE_EMULATORS is not an emulator build', () => {
  expect(isEmulatorBuild).toBe(false);
});
