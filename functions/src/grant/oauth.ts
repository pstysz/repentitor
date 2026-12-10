import { defineSecret } from 'firebase-functions/params';

export const OAUTH_CLIENT = defineSecret('GOOGLE_OAUTH_CLIENT');

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';

export type OAuthClient = { clientId: string; clientSecret: string };
export type CodeExchange = { accessToken: string; refreshToken?: string; scope: string };
export type OAuth = {
  exchange(code: string, origin: string): Promise<CodeExchange | 'refused'>;
  refresh(refreshToken: string): Promise<string | 'refused'>;
  revoke(token: string): Promise<void>;
};

type TokenBody = { access_token?: unknown; refresh_token?: unknown; scope?: unknown; error?: unknown };

export const parseOAuthClient = (json: string): OAuthClient => {
  const invalid = (): Error => new Error('GOOGLE_OAUTH_CLIENT does not hold web.client_id and web.client_secret');
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw invalid();
  }
  const web = (parsed as { web?: { client_id?: unknown; client_secret?: unknown } } | null)?.web;
  const { client_id: clientId, client_secret: clientSecret } = web ?? {};
  if (typeof clientId !== 'string' || clientId === '' || typeof clientSecret !== 'string' || clientSecret === '') throw invalid();
  return { clientId, clientSecret };
};

export const createOAuth = (fetchImpl: typeof fetch, { clientId, clientSecret }: OAuthClient): OAuth => {
  const post = (url: string, form: Record<string, string>): Promise<Response> =>
    fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form).toString(),
    });
  const tokens = async (what: string, form: Record<string, string>): Promise<TokenBody | 'refused'> => {
    const response = await post(TOKEN_URL, { client_id: clientId, client_secret: clientSecret, ...form });
    const body = (await response.json().catch(() => ({}))) as TokenBody;
    if (response.status === 400 && body.error === 'invalid_grant') return 'refused';
    if (!response.ok || typeof body.access_token !== 'string') throw new Error(`OAuth ${what} failed with HTTP ${response.status}`);
    return body;
  };
  return {
    async exchange(code, origin) {
      const body = await tokens('exchange', { code, grant_type: 'authorization_code', redirect_uri: origin });
      if (body === 'refused') return body;
      const { access_token: accessToken, refresh_token: refreshToken, scope } = body as { access_token: string } & TokenBody;
      return {
        accessToken,
        ...(typeof refreshToken === 'string' && { refreshToken }),
        scope: typeof scope === 'string' ? scope : '',
      };
    },
    async refresh(refreshToken) {
      const body = await tokens('refresh', { refresh_token: refreshToken, grant_type: 'refresh_token' });
      return body === 'refused' ? body : (body.access_token as string);
    },
    async revoke(token) {
      const response = await post(REVOKE_URL, { token });
      if (!response.ok) throw new Error(`OAuth revoke failed with HTTP ${response.status}`);
    },
  };
};
