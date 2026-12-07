import { BootError, parseFirebaseConfig } from '../boot/firebase-config.ts';

export const GOOGLE_API_SCRIPT = 'https://apis.google.com/js/api.js';
export const GOOGLE_IDENTITY_SCRIPT = 'https://accounts.google.com/gsi/client';
export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

export type PickerConfig = { apiKey: string; clientId: string; appId: string; projectId: string };
export type PickedDoc = { docId: string; token: string };
export type ScriptLoader = (src: string) => Promise<void>;

type PickerEnv = {
  VITE_EMULATORS?: string;
  VITE_FIREBASE_CONFIG?: string;
  VITE_PICKER_API_KEY?: string;
  VITE_GOOGLE_CLIENT_ID?: string;
  VITE_PICKER_APP_ID?: string;
};

type TokenResponse = { access_token?: string; error?: string };
type TokenClient = { requestAccessToken: () => void };
type PickerData = Record<string, unknown>;
type PickerBuilder = {
  addView: (view: unknown) => PickerBuilder;
  setOAuthToken: (token: string) => PickerBuilder;
  setDeveloperKey: (key: string) => PickerBuilder;
  setAppId: (appId: string) => PickerBuilder;
  setCallback: (callback: (data: PickerData) => void) => PickerBuilder;
  build: () => { setVisible: (visible: boolean) => void };
};
type PickerNamespace = {
  Action: { PICKED: string; CANCEL: string };
  Response: { ACTION: string; DOCUMENTS: string };
  Document: { ID: string };
  ViewId: { DOCUMENTS: string };
  View: new (viewId: string) => unknown;
  PickerBuilder: new () => PickerBuilder;
};
type GoogleWindow = Window & {
  gapi: { load: (name: string, handlers: { callback: () => void; onerror: () => void }) => void };
  google: {
    accounts: {
      oauth2: {
        initTokenClient: (options: {
          client_id: string;
          scope: string;
          callback: (response: TokenResponse) => void;
          error_callback: (error: { type?: string }) => void;
        }) => TokenClient;
      };
    };
    picker: PickerNamespace;
  };
};

export function pickerConfig(env: PickerEnv): PickerConfig | null {
  if (env.VITE_EMULATORS === '1') return null;
  const apiKey = env.VITE_PICKER_API_KEY;
  const clientId = env.VITE_GOOGLE_CLIENT_ID;
  const appId = env.VITE_PICKER_APP_ID;
  if (!apiKey || !clientId || !appId) return null;
  try {
    const { projectId } = parseFirebaseConfig(env.VITE_FIREBASE_CONFIG);
    return projectId ? { apiKey, clientId, appId, projectId } : null;
  } catch (error) {
    if (error instanceof BootError) return null;
    throw error;
  }
}

export function docSyncAddress(projectId: string): string {
  return `doc-sync@${projectId}.iam.gserviceaccount.com`;
}

export function loadScript(src: string, doc: Document = document): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = doc.createElement('script');
    script.src = src;
    script.addEventListener('load', () => resolve(), { once: true });
    script.addEventListener(
      'error',
      () => {
        script.remove();
        reject(new Error(`Failed to load ${src}`));
      },
      { once: true },
    );
    doc.head.append(script);
  });
}

const loads = new WeakMap<ScriptLoader, Promise<void>>();

async function loadPickerScripts(load: ScriptLoader, win: GoogleWindow): Promise<void> {
  await Promise.all([
    load(GOOGLE_IDENTITY_SCRIPT),
    load(GOOGLE_API_SCRIPT).then(() => new Promise<void>((resolve, reject) => win.gapi.load('picker', { callback: resolve, onerror: reject }))),
  ]);
}

function loadOnce(load: ScriptLoader, win: GoogleWindow): Promise<void> {
  const known = loads.get(load);
  if (known) return known;
  const loading = loadPickerScripts(load, win).catch((error: unknown) => {
    loads.delete(load);
    throw error;
  });
  loads.set(load, loading);
  return loading;
}

function requestToken(config: PickerConfig, win: GoogleWindow): Promise<string | null> {
  return new Promise((resolve, reject) => {
    win.google.accounts.oauth2
      .initTokenClient({
        client_id: config.clientId,
        scope: DRIVE_FILE_SCOPE,
        callback: (response) => resolve(response.error || !response.access_token ? null : response.access_token),
        error_callback: ({ type }) => (type === 'popup_closed' ? resolve(null) : reject(new Error(`Token request failed: ${type}`))),
      })
      .requestAccessToken();
  });
}

function showPicker(config: PickerConfig, token: string, win: GoogleWindow): Promise<string | null> {
  const picker = win.google.picker;
  return new Promise((resolve) => {
    new picker.PickerBuilder()
      .addView(new picker.View(picker.ViewId.DOCUMENTS))
      .setOAuthToken(token)
      .setDeveloperKey(config.apiKey)
      .setAppId(config.appId)
      .setCallback((data) => {
        const action = data[picker.Response.ACTION];
        if (action === picker.Action.CANCEL) resolve(null);
        if (action !== picker.Action.PICKED) return;
        const docs = data[picker.Response.DOCUMENTS] as Record<string, unknown>[] | undefined;
        const docId = docs?.[0]?.[picker.Document.ID];
        resolve(typeof docId === 'string' ? docId : null);
      })
      .build()
      .setVisible(true);
  });
}

export function preloadPicker(load: ScriptLoader = loadScript, win: Window = window): Promise<void> {
  return loadOnce(load, win as GoogleWindow);
}

export async function pickDoc(config: PickerConfig, load: ScriptLoader = loadScript, win: Window = window): Promise<PickedDoc | null> {
  const googleWindow = win as GoogleWindow;
  await loadOnce(load, googleWindow);
  const token = await requestToken(config, googleWindow);
  if (!token) return null;
  const docId = await showPicker(config, token, googleWindow);
  return docId ? { docId, token } : null;
}
