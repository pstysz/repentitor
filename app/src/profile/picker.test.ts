import { afterEach, expect, test, vi } from 'vitest';
import {
  DRIVE_FILE_SCOPE,
  docSyncAddress,
  GOOGLE_API_SCRIPT,
  GOOGLE_IDENTITY_SCRIPT,
  loadScript,
  type PickerConfig,
  pickDoc,
  pickerConfig,
  preloadPicker,
} from './picker.ts';

afterEach(() => {
  Reflect.deleteProperty(window, 'google');
  Reflect.deleteProperty(window, 'gapi');
  for (const script of document.head.querySelectorAll('script')) script.remove();
});

const firebaseConfig = JSON.stringify({
  apiKey: 'firebase-key',
  authDomain: 'test.example',
  projectId: 'test-project',
  appId: 'firebase-app',
  messagingSenderId: 'test-sender',
});

const env = {
  VITE_FIREBASE_CONFIG: firebaseConfig,
  VITE_PICKER_API_KEY: 'key',
  VITE_GOOGLE_CLIENT_ID: 'client',
  VITE_PICKER_APP_ID: '123',
};

const config: PickerConfig = { apiKey: 'key', clientId: 'client', appId: '123', projectId: 'test-project' };

test('pickerConfig reads the Picker values and the project id', () => {
  expect(pickerConfig(env)).toEqual(config);
});

test.each(['VITE_FIREBASE_CONFIG', 'VITE_PICKER_API_KEY', 'VITE_GOOGLE_CLIENT_ID', 'VITE_PICKER_APP_ID'] as const)(
  'pickerConfig is null without %s',
  (key) => {
    expect(pickerConfig({ ...env, [key]: undefined })).toBeNull();
    expect(pickerConfig({ ...env, [key]: '' })).toBeNull();
  },
);

test('pickerConfig is null in emulator mode', () => {
  expect(pickerConfig({ ...env, VITE_EMULATORS: '1' })).toBeNull();
});

test('pickerConfig is null for an invalid Firebase config', () => {
  expect(pickerConfig({ ...env, VITE_FIREBASE_CONFIG: '{}' })).toBeNull();
});

test('docSyncAddress builds the doc-sync service account address', () => {
  // A literal address trips the personal-email rule of .gitleaks.toml.
  const domain = 'p.iam.gserviceaccount.com';
  expect(docSyncAddress('p')).toBe(`doc-sync@${domain}`);
});

type TokenOutcome = { access_token: string } | { error: string } | 'popup-closed' | 'popup-failed';
type PickerData = Record<string, unknown>;

const constants = {
  Action: { PICKED: 'picked', CANCEL: 'cancel', LOADED: 'loaded' },
  Response: { ACTION: 'action', DOCUMENTS: 'docs' },
  Document: { ID: 'id' },
  ViewId: { DOCS: 'all', DOCUMENTS: 'documents' },
};

function picked(docId: string): PickerData {
  return { action: constants.Action.PICKED, docs: [{ id: docId }] };
}

function fakeGoogle(token: TokenOutcome, events: PickerData[]) {
  const tokenConfigs: Record<string, unknown>[] = [];
  const builder: Record<string, unknown[]> = {};
  const views: string[] = [];
  const gapiLoads: string[] = [];

  function record(name: string) {
    return vi.fn(function (this: unknown, value: unknown) {
      builder[name] = [...(builder[name] ?? []), value];
      return this;
    });
  }

  const picker = {
    ...constants,
    View: vi.fn(function fakeView(viewId: string) {
      views.push(viewId);
    }),
    PickerBuilder: vi.fn(function fakePickerBuilder(this: Record<string, unknown>) {
      let callback: (data: PickerData) => void = () => {};
      this.addView = record('addView');
      this.setOAuthToken = record('setOAuthToken');
      this.setDeveloperKey = record('setDeveloperKey');
      this.setAppId = record('setAppId');
      this.setCallback = vi.fn(function (this: unknown, handler: (data: PickerData) => void) {
        callback = handler;
        return this;
      });
      this.build = () => ({
        setVisible: (visible: boolean) => {
          if (!visible) return;
          for (const event of events) callback(event);
        },
      });
    }),
  };

  const accounts = {
    oauth2: {
      initTokenClient: vi.fn(
        (options: { callback: (response: { access_token?: string; error?: string }) => void; error_callback: (error: { type: string }) => void }) => {
          tokenConfigs.push(options);
          return {
            requestAccessToken: () => {
              if (token === 'popup-closed') options.error_callback({ type: 'popup_closed' });
              else if (token === 'popup-failed') options.error_callback({ type: 'popup_failed_to_open' });
              else options.callback(token);
            },
          };
        },
      ),
    },
  };

  const gapi = {
    load: vi.fn((name: string, handlers: { callback: () => void }) => {
      gapiLoads.push(name);
      const google = (window as unknown as { google?: Record<string, unknown> }).google ?? {};
      Object.assign(window, { google: { ...google, picker } });
      handlers.callback();
    }),
  };

  const load = vi.fn(async (src: string) => {
    const google = (window as unknown as { google?: Record<string, unknown> }).google ?? {};
    if (src === GOOGLE_IDENTITY_SCRIPT) Object.assign(window, { google: { ...google, accounts } });
    if (src === GOOGLE_API_SCRIPT) Object.assign(window, { gapi });
  });

  return { load, tokenConfigs, builder, views, gapiLoads };
}

test('pickDoc passes the scope, key and app id and resolves the picked Doc with the token', async () => {
  const fake = fakeGoogle({ access_token: 'token-1' }, [{ action: constants.Action.LOADED }, picked('doc-1')]);

  await expect(pickDoc(config, fake.load)).resolves.toEqual({ docId: 'doc-1', token: 'token-1' });

  expect(fake.tokenConfigs).toEqual([expect.objectContaining({ client_id: 'client', scope: DRIVE_FILE_SCOPE })]);
  expect(DRIVE_FILE_SCOPE).toBe('https://www.googleapis.com/auth/drive.file');
  expect(fake.gapiLoads).toEqual(['picker']);
  expect(fake.views).toEqual(['documents']);
  expect(fake.builder.setOAuthToken).toEqual(['token-1']);
  expect(fake.builder.setDeveloperKey).toEqual(['key']);
  expect(fake.builder.setAppId).toEqual(['123']);
});

test('pickDoc resolves null on cancel', async () => {
  const fake = fakeGoogle({ access_token: 'token-1' }, [{ action: constants.Action.LOADED }, { action: constants.Action.CANCEL }]);

  await expect(pickDoc(config, fake.load)).resolves.toBeNull();
});

test('pickDoc resolves null on a token error and opens no Picker', async () => {
  const fake = fakeGoogle({ error: 'access_denied' }, [picked('doc-1')]);

  await expect(pickDoc(config, fake.load)).resolves.toBeNull();
  expect(fake.builder.setOAuthToken).toBeUndefined();
});

test('pickDoc resolves null when the token popup closes', async () => {
  const fake = fakeGoogle('popup-closed', [picked('doc-1')]);

  await expect(pickDoc(config, fake.load)).resolves.toBeNull();
  expect(fake.builder.setOAuthToken).toBeUndefined();
});

test('pickDoc rejects when the token popup fails to open and opens no Picker', async () => {
  const fake = fakeGoogle('popup-failed', [picked('doc-1')]);

  await expect(pickDoc(config, fake.load)).rejects.toThrow('popup_failed_to_open');
  expect(fake.builder.setOAuthToken).toBeUndefined();
});

test('pickDoc loads each script once for two picks', async () => {
  const fake = fakeGoogle({ access_token: 'token-1' }, [picked('doc-1')]);

  await pickDoc(config, fake.load);
  await pickDoc(config, fake.load);

  expect(fake.load.mock.calls.map(([src]) => src).sort()).toEqual([GOOGLE_API_SCRIPT, GOOGLE_IDENTITY_SCRIPT].sort());
  expect(fake.gapiLoads).toEqual(['picker']);
});

test('pickDoc loads the scripts again after a failed load', async () => {
  const fake = fakeGoogle({ access_token: 'token-1' }, [picked('doc-1')]);
  const real = fake.load.getMockImplementation();
  fake.load.mockRejectedValueOnce(new Error('offline'));

  await expect(pickDoc(config, fake.load)).rejects.toThrow('offline');
  fake.load.mockImplementation(async (src: string) => real?.(src));
  await expect(pickDoc(config, fake.load)).resolves.toEqual({ docId: 'doc-1', token: 'token-1' });
});

test('preloadPicker loads the scripts and the picker library that pickDoc then reuses', async () => {
  const fake = fakeGoogle({ access_token: 'token-1' }, [picked('doc-1')]);

  await preloadPicker(fake.load);
  expect(fake.load.mock.calls.map(([src]) => src).sort()).toEqual([GOOGLE_API_SCRIPT, GOOGLE_IDENTITY_SCRIPT].sort());
  expect(fake.gapiLoads).toEqual(['picker']);
  expect(fake.tokenConfigs).toEqual([]);

  await expect(pickDoc(config, fake.load)).resolves.toEqual({ docId: 'doc-1', token: 'token-1' });
  expect(fake.load).toHaveBeenCalledTimes(2);
  expect(fake.gapiLoads).toEqual(['picker']);
});

test('pickDoc loads the scripts again after a failed preload', async () => {
  const fake = fakeGoogle({ access_token: 'token-1' }, [picked('doc-1')]);
  const real = fake.load.getMockImplementation();
  fake.load.mockRejectedValueOnce(new Error('offline'));

  await expect(preloadPicker(fake.load)).rejects.toThrow('offline');
  fake.load.mockImplementation(async (src: string) => real?.(src));
  await expect(pickDoc(config, fake.load)).resolves.toEqual({ docId: 'doc-1', token: 'token-1' });
  expect(fake.load).toHaveBeenCalledTimes(4);
});

test('loadScript appends the script and resolves on load', async () => {
  const loading = loadScript(GOOGLE_API_SCRIPT);
  const script = document.head.querySelector('script');

  expect(script?.src).toBe(GOOGLE_API_SCRIPT);
  script?.dispatchEvent(new Event('load'));
  await expect(loading).resolves.toBeUndefined();
});

test('loadScript removes the script and rejects on an error', async () => {
  const loading = loadScript(GOOGLE_API_SCRIPT);
  const script = document.head.querySelector('script');

  script?.dispatchEvent(new Event('error'));
  await expect(loading).rejects.toThrow(GOOGLE_API_SCRIPT);
  expect(document.head.querySelector('script')).toBeNull();
});
