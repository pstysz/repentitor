import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  DRIVE_FILE_SCOPE,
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

const env = {
  VITE_PICKER_API_KEY: 'key',
  VITE_GOOGLE_CLIENT_ID: 'client',
  VITE_PICKER_APP_ID: '123',
};

const config: PickerConfig = { apiKey: 'key', clientId: 'client', appId: '123' };

test('pickerConfig reads the Picker values', () => {
  expect(pickerConfig(env)).toEqual(config);
});

test.each(['VITE_PICKER_API_KEY', 'VITE_GOOGLE_CLIENT_ID', 'VITE_PICKER_APP_ID'] as const)('pickerConfig is null without %s', (key) => {
  expect(pickerConfig({ ...env, [key]: undefined })).toBeNull();
  expect(pickerConfig({ ...env, [key]: '' })).toBeNull();
});

test('pickerConfig is null in emulator mode', () => {
  expect(pickerConfig({ ...env, VITE_EMULATORS: '1' })).toBeNull();
});

type CodeOutcome = { code: string } | { error: string } | Record<string, never> | 'popup-closed' | 'popup-failed';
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

function fakeGoogle(outcome: CodeOutcome, events: PickerData[]) {
  const codeConfigs: Record<string, unknown>[] = [];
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
      initCodeClient: vi.fn(
        (options: { callback: (response: { code?: string; error?: string }) => void; error_callback: (error: { type: string }) => void }) => {
          codeConfigs.push(options);
          return {
            requestCode: () => {
              if (outcome === 'popup-closed') options.error_callback({ type: 'popup_closed' });
              else if (outcome === 'popup-failed') options.error_callback({ type: 'popup_failed_to_open' });
              else options.callback(outcome);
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

  return { load, codeConfigs, builder, views, gapiLoads };
}

const exchange = vi.fn(async (_code: string) => 'token-1');

beforeEach(() => {
  exchange.mockClear();
});

test('pickDoc asks for a code in popup mode, exchanges it and resolves the picked Doc with the token', async () => {
  const fake = fakeGoogle({ code: 'code-1' }, [{ action: constants.Action.LOADED }, picked('doc-1')]);

  await expect(pickDoc(config, exchange, fake.load)).resolves.toEqual({ docId: 'doc-1', token: 'token-1' });

  expect(fake.codeConfigs).toEqual([expect.objectContaining({ client_id: 'client', scope: DRIVE_FILE_SCOPE, ux_mode: 'popup' })]);
  expect(exchange).toHaveBeenCalledExactlyOnceWith('code-1');
  expect(DRIVE_FILE_SCOPE).toBe('https://www.googleapis.com/auth/drive.file');
  expect(fake.gapiLoads).toEqual(['picker']);
  expect(fake.views).toEqual(['documents']);
  expect(fake.builder.setOAuthToken).toEqual(['token-1']);
  expect(fake.builder.setDeveloperKey).toEqual(['key']);
  expect(fake.builder.setAppId).toEqual(['123']);
});

test('pickDoc resolves null on cancel', async () => {
  const fake = fakeGoogle({ code: 'code-1' }, [{ action: constants.Action.LOADED }, { action: constants.Action.CANCEL }]);

  await expect(pickDoc(config, exchange, fake.load)).resolves.toBeNull();
});

test.each([
  ['an error response', { error: 'access_denied' }],
  ['a response without a code', {}],
] as const)('pickDoc resolves null on %s and exchanges nothing', async (_name, outcome) => {
  const fake = fakeGoogle(outcome, [picked('doc-1')]);

  await expect(pickDoc(config, exchange, fake.load)).resolves.toBeNull();
  expect(exchange).not.toHaveBeenCalled();
  expect(fake.builder.setOAuthToken).toBeUndefined();
});

test('pickDoc resolves null when the code popup closes', async () => {
  const fake = fakeGoogle('popup-closed', [picked('doc-1')]);

  await expect(pickDoc(config, exchange, fake.load)).resolves.toBeNull();
  expect(exchange).not.toHaveBeenCalled();
  expect(fake.builder.setOAuthToken).toBeUndefined();
});

test('pickDoc rejects when the code popup fails to open and opens no Picker', async () => {
  const fake = fakeGoogle('popup-failed', [picked('doc-1')]);

  await expect(pickDoc(config, exchange, fake.load)).rejects.toThrow('popup_failed_to_open');
  expect(exchange).not.toHaveBeenCalled();
  expect(fake.builder.setOAuthToken).toBeUndefined();
});

test('pickDoc rejects with the exchange error and opens no Picker', async () => {
  const fake = fakeGoogle({ code: 'code-1' }, [picked('doc-1')]);
  exchange.mockRejectedValueOnce(new Error('NO_GRANT'));

  await expect(pickDoc(config, exchange, fake.load)).rejects.toThrow('NO_GRANT');
  expect(fake.builder.setOAuthToken).toBeUndefined();
  expect(fake.views).toEqual([]);
});

test('pickDoc loads each script once for two picks', async () => {
  const fake = fakeGoogle({ code: 'code-1' }, [picked('doc-1')]);

  await pickDoc(config, exchange, fake.load);
  await pickDoc(config, exchange, fake.load);

  expect(fake.load.mock.calls.map(([src]) => src).sort()).toEqual([GOOGLE_API_SCRIPT, GOOGLE_IDENTITY_SCRIPT].sort());
  expect(fake.gapiLoads).toEqual(['picker']);
});

test('pickDoc loads the scripts again after a failed load', async () => {
  const fake = fakeGoogle({ code: 'code-1' }, [picked('doc-1')]);
  const real = fake.load.getMockImplementation();
  fake.load.mockRejectedValueOnce(new Error('offline'));

  await expect(pickDoc(config, exchange, fake.load)).rejects.toThrow('offline');
  fake.load.mockImplementation(async (src: string) => real?.(src));
  await expect(pickDoc(config, exchange, fake.load)).resolves.toEqual({ docId: 'doc-1', token: 'token-1' });
});

test('preloadPicker loads the scripts and the picker library that pickDoc then reuses', async () => {
  const fake = fakeGoogle({ code: 'code-1' }, [picked('doc-1')]);

  await preloadPicker(fake.load);
  expect(fake.load.mock.calls.map(([src]) => src).sort()).toEqual([GOOGLE_API_SCRIPT, GOOGLE_IDENTITY_SCRIPT].sort());
  expect(fake.gapiLoads).toEqual(['picker']);
  expect(fake.codeConfigs).toEqual([]);

  await expect(pickDoc(config, exchange, fake.load)).resolves.toEqual({ docId: 'doc-1', token: 'token-1' });
  expect(fake.load).toHaveBeenCalledTimes(2);
  expect(fake.gapiLoads).toEqual(['picker']);
});

test('pickDoc loads the scripts again after a failed preload', async () => {
  const fake = fakeGoogle({ code: 'code-1' }, [picked('doc-1')]);
  const real = fake.load.getMockImplementation();
  fake.load.mockRejectedValueOnce(new Error('offline'));

  await expect(preloadPicker(fake.load)).rejects.toThrow('offline');
  fake.load.mockImplementation(async (src: string) => real?.(src));
  await expect(pickDoc(config, exchange, fake.load)).resolves.toEqual({ docId: 'doc-1', token: 'token-1' });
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
