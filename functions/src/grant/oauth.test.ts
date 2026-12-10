import { describe, expect, test, vi } from 'vitest';
import { createOAuth, parseOAuthClient } from './oauth.ts';

const CLIENT = { clientId: 'client-id.apps.example.com', clientSecret: 'client-secret-value' };
const CODE = 'auth-code-secret';
const ORIGIN = 'https://app.example.com';
const REFRESH = 'refresh-token-secret';
const ACCESS = 'access-token-secret';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';

type Reply = { status: number; body?: unknown };

const stubFetch = (...replies: Reply[]) => {
  const queue = [...replies];
  return vi.fn<typeof fetch>(async () => {
    const reply = queue.shift() ?? { status: 500 };
    return new Response(JSON.stringify(reply.body ?? {}), { status: reply.status });
  });
};

const requestOf = (fetchImpl: ReturnType<typeof stubFetch>, index: number) => {
  const [input, init] = fetchImpl.mock.calls[index] ?? [];
  return { url: String(input), method: init?.method, form: new URLSearchParams(String(init?.body)), headers: new Headers(init?.headers) };
};

describe('parseOAuthClient', () => {
  test('reads the client id and secret of the downloaded JSON', () => {
    expect(parseOAuthClient(JSON.stringify({ web: { client_id: CLIENT.clientId, client_secret: CLIENT.clientSecret } }))).toStrictEqual(CLIENT);
  });

  test.each([
    ['not JSON', 'client-secret-value {'],
    ['no web key', JSON.stringify({ installed: { client_id: 'a', client_secret: 'b' } })],
    ['no client id', JSON.stringify({ web: { client_secret: 'b' } })],
    ['no client secret', JSON.stringify({ web: { client_id: 'a' } })],
    ['an empty client secret', JSON.stringify({ web: { client_id: 'a', client_secret: '' } })],
    ['a non-string client id', JSON.stringify({ web: { client_id: 1, client_secret: 'b' } })],
    ['null', 'null'],
  ])('refuses %s without echoing the content', (_name, json) => {
    expect(() => parseOAuthClient(json)).toThrow(/GOOGLE_OAUTH_CLIENT/);
    expect(() => parseOAuthClient(json)).not.toThrow(/client-secret-value/);
  });
});

describe('exchange', () => {
  test('posts the authorization code with the page origin as redirect_uri', async () => {
    const fetchImpl = stubFetch({ status: 200, body: { access_token: ACCESS, refresh_token: REFRESH, scope: SCOPE } });
    await expect(createOAuth(fetchImpl, CLIENT).exchange(CODE, ORIGIN)).resolves.toStrictEqual({
      accessToken: ACCESS,
      refreshToken: REFRESH,
      scope: SCOPE,
    });
    const request = requestOf(fetchImpl, 0);
    expect(request.url).toBe('https://oauth2.googleapis.com/token');
    expect(request.method).toBe('POST');
    expect(request.headers.get('Content-Type')).toBe('application/x-www-form-urlencoded');
    expect(Object.fromEntries(request.form)).toStrictEqual({
      client_id: CLIENT.clientId,
      client_secret: CLIENT.clientSecret,
      code: CODE,
      grant_type: 'authorization_code',
      redirect_uri: ORIGIN,
    });
  });

  test('leaves the refresh token out when Google sends none', async () => {
    const fetchImpl = stubFetch({ status: 200, body: { access_token: ACCESS, scope: SCOPE } });
    await expect(createOAuth(fetchImpl, CLIENT).exchange(CODE, ORIGIN)).resolves.toStrictEqual({ accessToken: ACCESS, scope: SCOPE });
  });

  test('returns an empty scope when Google sends none', async () => {
    const fetchImpl = stubFetch({ status: 200, body: { access_token: ACCESS } });
    await expect(createOAuth(fetchImpl, CLIENT).exchange(CODE, ORIGIN)).resolves.toStrictEqual({ accessToken: ACCESS, scope: '' });
  });

  test('returns refused for invalid_grant', async () => {
    const fetchImpl = stubFetch({ status: 400, body: { error: 'invalid_grant' } });
    await expect(createOAuth(fetchImpl, CLIENT).exchange(CODE, ORIGIN)).resolves.toBe('refused');
  });

  test.each([
    ['another HTTP 400 error', { status: 400, body: { error: 'invalid_client' } }],
    ['HTTP 500', { status: 500, body: { error: 'backend_error' } }],
    ['a body without an access token', { status: 200, body: { scope: SCOPE } }],
  ])('throws on %s without a secret in the message', async (_name, reply) => {
    const failure = createOAuth(stubFetch(reply), CLIENT).exchange(CODE, ORIGIN);
    await expect(failure).rejects.toThrow(/OAuth exchange failed/);
    for (const secret of [CODE, CLIENT.clientSecret, ACCESS, REFRESH]) {
      await expect(failure).rejects.not.toThrow(secret);
    }
  });
});

describe('refresh', () => {
  test('posts the refresh token and returns the access token', async () => {
    const fetchImpl = stubFetch({ status: 200, body: { access_token: ACCESS, expires_in: 3599 } });
    await expect(createOAuth(fetchImpl, CLIENT).refresh(REFRESH)).resolves.toBe(ACCESS);
    const request = requestOf(fetchImpl, 0);
    expect(request.url).toBe('https://oauth2.googleapis.com/token');
    expect(Object.fromEntries(request.form)).toStrictEqual({
      client_id: CLIENT.clientId,
      client_secret: CLIENT.clientSecret,
      refresh_token: REFRESH,
      grant_type: 'refresh_token',
    });
  });

  test('returns refused for invalid_grant', async () => {
    const fetchImpl = stubFetch({ status: 400, body: { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' } });
    await expect(createOAuth(fetchImpl, CLIENT).refresh(REFRESH)).resolves.toBe('refused');
  });

  test.each([
    ['another HTTP 400 error', { status: 400, body: { error: 'invalid_client' } }],
    ['HTTP 503', { status: 503 }],
    ['a body without an access token', { status: 200, body: {} }],
  ])('throws on %s without a secret in the message', async (_name, reply) => {
    const failure = createOAuth(stubFetch(reply), CLIENT).refresh(REFRESH);
    await expect(failure).rejects.toThrow(/OAuth refresh failed/);
    for (const secret of [REFRESH, CLIENT.clientSecret]) {
      await expect(failure).rejects.not.toThrow(secret);
    }
  });
});

describe('revoke', () => {
  test('posts the token to the revoke endpoint', async () => {
    const fetchImpl = stubFetch({ status: 200 });
    await expect(createOAuth(fetchImpl, CLIENT).revoke(ACCESS)).resolves.toBeUndefined();
    const request = requestOf(fetchImpl, 0);
    expect(request.url).toBe('https://oauth2.googleapis.com/revoke');
    expect(request.method).toBe('POST');
    expect(request.headers.get('Content-Type')).toBe('application/x-www-form-urlencoded');
    expect(Object.fromEntries(request.form)).toStrictEqual({ token: ACCESS });
  });

  test('throws on a failure without the token in the message', async () => {
    const failure = createOAuth(stubFetch({ status: 500 }), CLIENT).revoke(ACCESS);
    await expect(failure).rejects.toThrow(/OAuth revoke failed/);
    await expect(failure).rejects.not.toThrow(ACCESS);
  });
});
