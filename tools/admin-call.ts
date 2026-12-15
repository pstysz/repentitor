import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { ADMIN_ACTIONS } from '@repentitor/core/platform/admin-actions';
import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getAppCheck } from 'firebase-admin/app-check';
import { getAuth } from 'firebase-admin/auth';

const USAGE = 'usage: node tools/admin-call.ts --project <id> --app <appId> --uid <uid> <action> [<json input>]';

type Step = 'customToken' | 'config' | 'signIn' | 'appCheck' | 'call';

interface Deps {
  customToken(project: string, uid: string): Promise<string>;
  appCheckToken(project: string, appId: string): Promise<string>;
  accessToken(): Promise<string>;
  fetch: typeof fetch;
  log(line: string): void;
}

class StepFailure extends Error {
  readonly step: Step;
  readonly detail: string;

  constructor(step: Step, detail: string) {
    super(`${step} ${detail}`);
    this.step = step;
    this.detail = detail;
  }
}

function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : 'unknown';
}

async function step<T>(name: Step, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw error instanceof StepFailure ? error : new StepFailure(name, errorCode(error));
  }
}

async function bodyOf(response: Response): Promise<Record<string, unknown> | undefined> {
  try {
    const body: unknown = await response.json();
    return typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

async function field(name: Step, response: Response, key: string): Promise<string> {
  if (!response.ok) throw new StepFailure(name, String(response.status));
  const value = (await bodyOf(response))?.[key];
  if (typeof value !== 'string' || value === '') throw new StepFailure(name, 'invalid-response');
  return value;
}

function parse(argv: string[]) {
  try {
    return parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: { project: { type: 'string' }, app: { type: 'string' }, uid: { type: 'string' } },
    });
  } catch {
    return undefined;
  }
}

function inputOf(text: string | undefined): { data: unknown } | undefined {
  if (text === undefined) return { data: {} };
  try {
    return { data: JSON.parse(text) };
  } catch {
    return undefined;
  }
}

export async function main(argv: string[], deps: Deps): Promise<number> {
  const parsed = parse(argv);
  const { project, app, uid } = parsed?.values ?? {};
  const [action, text, ...rest] = parsed?.positionals ?? [];
  const input = inputOf(text);
  if (
    typeof project !== 'string' ||
    project === '' ||
    typeof app !== 'string' ||
    app === '' ||
    typeof uid !== 'string' ||
    uid === '' ||
    !(ADMIN_ACTIONS as readonly (string | undefined)[]).includes(action) ||
    input === undefined ||
    rest.length > 0
  ) {
    deps.log(USAGE);
    return 2;
  }
  try {
    const customToken = await step('customToken', () => deps.customToken(project, uid));
    const apiKey = await step('config', async () => {
      const url = `https://firebase.googleapis.com/v1beta1/projects/${project}/webApps/${app}/config`;
      return field('config', await deps.fetch(url, { headers: { Authorization: `Bearer ${await deps.accessToken()}` } }), 'apiKey');
    });
    const idToken = await step('signIn', async () => {
      const url = `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${apiKey}`;
      const response = await deps.fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: customToken, returnSecureToken: true }),
      });
      return field('signIn', response, 'idToken');
    });
    const appCheckToken = await step('appCheck', () => deps.appCheckToken(project, app));
    const answer = await step('call', async () => {
      const response = await deps.fetch(`https://${FUNCTIONS_REGION}-${project}.cloudfunctions.net/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}`, 'X-Firebase-AppCheck': appCheckToken },
        body: JSON.stringify(input),
      });
      const body = await bodyOf(response);
      if (body === undefined || !('result' in body || 'error' in body)) throw new StepFailure('call', String(response.status));
      return body;
    });
    if ('result' in answer) {
      deps.log(JSON.stringify(answer.result));
      return 0;
    }
    const { status, message } = (answer.error ?? {}) as { status?: unknown; message?: unknown };
    deps.log(`error: ${String(status)} ${String(message)}`);
    return 1;
  } catch (error) {
    const { step: name, detail } = error as StepFailure;
    deps.log(`failed: ${name} ${detail}`);
    return 3;
  }
}

function liveApp(project: string) {
  return getApps()[0] ?? initializeApp({ projectId: project, serviceAccountId: `admin-tools@${project}.iam.gserviceaccount.com` });
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2), {
    customToken: (project, uid) => getAuth(liveApp(project)).createCustomToken(uid),
    appCheckToken: async (project, appId) => (await getAppCheck(liveApp(project)).createToken(appId)).token,
    accessToken: async () => (await applicationDefault().getAccessToken()).access_token,
    fetch: globalThis.fetch,
    log: console.log,
  });
}
