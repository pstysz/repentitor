import { createSign } from 'node:crypto';
import { defineSecret } from 'firebase-functions/params';

export const ISSUES_APP = defineSecret('GITHUB_ISSUES_APP');

const API = 'https://api.github.com';
const JWT_BACK_S = 60;
const JWT_AHEAD_S = 9 * 60;
const TOKEN_MARGIN_MS = 5 * 60_000;
const CALL_TIMEOUT_MS = 30_000;
const GONE = [301, 404, 410];

export type IssuesApp = { clientId: string; privateKey: string };
export type GithubIssue = { state: string; stateReason: string | null; closedAt: number | null };
export type Github = {
  createIssue(issue: { title: string; body: string }): Promise<number>;
  getIssue(number: number): Promise<GithubIssue | 'gone'>;
};

export const parseIssuesApp = (json: string): IssuesApp => {
  const invalid = (): Error => new Error('GITHUB_ISSUES_APP does not hold clientId and privateKey');
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw invalid();
  }
  const { clientId, privateKey } = (parsed ?? {}) as { clientId?: unknown; privateKey?: unknown };
  if (typeof clientId !== 'string' || clientId === '' || typeof privateKey !== 'string' || privateKey === '') throw invalid();
  return { clientId, privateKey };
};

const base64url = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64url');

const signedJwt = ({ clientId, privateKey }: IssuesApp, at: number): string => {
  const seconds = Math.floor(at / 1000);
  const unsigned = `${base64url({ alg: 'RS256', typ: 'JWT' })}.${base64url({ iat: seconds - JWT_BACK_S, exp: seconds + JWT_AHEAD_S, iss: clientId })}`;
  return `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(privateKey, 'base64url')}`;
};

export const createGithub = ({
  fetch: fetchImpl,
  now,
  secret,
  repository,
}: {
  fetch: typeof fetch;
  now: () => number;
  secret: () => string;
  repository: string;
}): Github => {
  const slug = new URL(repository).pathname.slice(1);
  let app: IssuesApp | undefined;
  let installation: number | undefined;
  let token: { value: string; expiresAt: number } | undefined;

  const send = (path: string, auth: string, method: 'GET' | 'POST', body?: object): Promise<Response> =>
    fetchImpl(`${API}${path}`, {
      method,
      redirect: 'manual',
      signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${auth}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'repentitor-reports',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  const failure = (what: string, response: Response): Error => new Error(`GitHub ${what} failed with HTTP ${response.status}`);

  const accessToken = async (): Promise<string> => {
    if (token !== undefined && now() < token.expiresAt - TOKEN_MARGIN_MS) return token.value;
    app ??= parseIssuesApp(secret());
    const jwt = signedJwt(app, now());
    if (installation === undefined) {
      const found = await send(`/repos/${slug}/installation`, jwt, 'GET');
      if (!found.ok) throw failure('installation lookup', found);
      installation = ((await found.json()) as { id: number }).id;
    }
    const created = await send(`/app/installations/${installation}/access_tokens`, jwt, 'POST');
    if (!created.ok) throw failure('token request', created);
    const body = (await created.json()) as { token: string; expires_at: string };
    token = { value: body.token, expiresAt: Date.parse(body.expires_at) };
    return token.value;
  };

  return {
    async createIssue({ title, body }) {
      const response = await send(`/repos/${slug}/issues`, await accessToken(), 'POST', { title, body, labels: ['bug'] });
      if (response.status !== 201) throw failure('issue creation', response);
      return ((await response.json()) as { number: number }).number;
    },
    async getIssue(number) {
      const response = await send(`/repos/${slug}/issues/${number}`, await accessToken(), 'GET');
      if (GONE.includes(response.status)) return 'gone';
      if (!response.ok) throw failure('issue lookup', response);
      const issue = (await response.json()) as { state: string; state_reason?: string | null; closed_at?: string | null };
      return {
        state: issue.state,
        stateReason: issue.state_reason ?? null,
        closedAt: typeof issue.closed_at === 'string' ? Date.parse(issue.closed_at) : null,
      };
    },
  };
};
