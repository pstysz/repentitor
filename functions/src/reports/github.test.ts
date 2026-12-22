import { createPublicKey, createVerify, generateKeyPairSync } from 'node:crypto';
import { describe, expect, test, vi } from 'vitest';
import { createGithub, parseIssuesApp } from './github.ts';

const NOW = Date.parse('2026-12-21T10:00:00+01:00');
const REPOSITORY = 'https://github.com/example/widgets';
const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
const SECRET = JSON.stringify({ clientId: 'Iv1.client', privateKey });

const json = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown; signal: AbortSignal | null | undefined };

const stub = (answers: Record<string, () => Response>) => {
  const calls: Call[] = [];
  const fetchStub = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({
      url: String(url),
      method,
      headers: init?.headers as Record<string, string>,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      signal: init?.signal,
    });
    const answer = answers[`${method} ${new URL(String(url)).pathname}`];
    if (answer === undefined) throw new Error(`unexpected ${method} ${String(url)}`);
    return answer();
  });
  return { calls, fetch: fetchStub as unknown as typeof fetch };
};

const expiresAt = (at: number) => new Date(at).toISOString();

const happy = (clock: { at: number }) =>
  stub({
    'GET /repos/example/widgets/installation': () => json(200, { id: 77 }),
    'POST /app/installations/77/access_tokens': () => json(201, { token: 'ghs_token', expires_at: expiresAt(clock.at + 3_600_000) }),
    'POST /repos/example/widgets/issues': () => json(201, { number: 12 }),
    'GET /repos/example/widgets/issues/12': () => json(200, { state: 'closed', state_reason: 'completed', closed_at: '2026-12-19T10:00:00Z' }),
    'GET /repos/example/widgets/issues/13': () => json(200, { state: 'open', state_reason: null, closed_at: null }),
    'GET /repos/example/widgets/issues/14': () => json(404),
    'GET /repos/example/widgets/issues/15': () => json(301),
    'GET /repos/example/widgets/issues/16': () => json(410),
    'GET /repos/example/widgets/issues/17': () => json(500, { message: 'boom' }),
  });

const decode = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

describe('Automatic issue: the GitHub client', () => {
  test('parseIssuesApp reads the client id and the key and names no value in its error', () => {
    expect(parseIssuesApp(SECRET)).toStrictEqual({ clientId: 'Iv1.client', privateKey });
    for (const bad of ['', 'not json', '{}', JSON.stringify({ clientId: 'secret-id', privateKey: '' }), JSON.stringify({ clientId: 3 })]) {
      expect(() => parseIssuesApp(bad)).toThrow(new Error('GITHUB_ISSUES_APP does not hold clientId and privateKey'));
    }
  });

  test('building the client with an unparsable secret does not throw and the first call does', async () => {
    const { fetch } = stub({});
    const github = createGithub({ fetch, now: () => NOW, secret: () => 'not json', repository: REPOSITORY });
    await expect(github.createIssue({ title: 't', body: 'b' })).rejects.toThrow('GITHUB_ISSUES_APP does not hold');
    await expect(github.getIssue(1)).rejects.toThrow('GITHUB_ISSUES_APP does not hold');
  });

  test('the JWT is RS256 signed with the key and holds the client id, iat 60 s back and exp 9 minutes ahead', async () => {
    const clock = { at: NOW };
    const { calls, fetch } = happy(clock);
    await createGithub({ fetch, now: () => clock.at, secret: () => SECRET, repository: REPOSITORY }).createIssue({ title: 't', body: 'b' });

    const [header, payload, signature] = (calls[0]?.headers.Authorization ?? '').replace('Bearer ', '').split('.') as [string, string, string];
    expect(decode(header)).toStrictEqual({ alg: 'RS256', typ: 'JWT' });
    expect(decode(payload)).toStrictEqual({ iat: NOW / 1000 - 60, exp: NOW / 1000 + 9 * 60, iss: 'Iv1.client' });
    const verified = createVerify('RSA-SHA256')
      .update(`${header}.${payload}`)
      .verify(createPublicKey(publicKey), Buffer.from(signature, 'base64url'));
    expect(verified).toBe(true);
  });

  test('createIssue finds the installation, gets a token, posts the title, body and label bug and returns the number', async () => {
    const clock = { at: NOW };
    const { calls, fetch } = happy(clock);
    const github = createGithub({ fetch, now: () => clock.at, secret: () => SECRET, repository: REPOSITORY });
    expect(await github.createIssue({ title: 'Report on L01 e1: accept', body: 'Body' })).toBe(12);
    expect(calls.map(({ method, url }) => `${method} ${url}`)).toStrictEqual([
      'GET https://api.github.com/repos/example/widgets/installation',
      'POST https://api.github.com/app/installations/77/access_tokens',
      'POST https://api.github.com/repos/example/widgets/issues',
    ]);
    expect(calls[2]?.headers.Authorization).toBe('Bearer ghs_token');
    expect(calls[2]?.body).toStrictEqual({ title: 'Report on L01 e1: accept', body: 'Body', labels: ['bug'] });
  });

  test('getIssue returns the state and converts closed_at to epoch ms, and answers gone for 301, 404 and 410', async () => {
    const clock = { at: NOW };
    const { fetch } = happy(clock);
    const github = createGithub({ fetch, now: () => clock.at, secret: () => SECRET, repository: REPOSITORY });
    expect(await github.getIssue(12)).toStrictEqual({ state: 'closed', stateReason: 'completed', closedAt: Date.parse('2026-12-19T10:00:00Z') });
    expect(await github.getIssue(13)).toStrictEqual({ state: 'open', stateReason: null, closedAt: null });
    expect(await github.getIssue(14)).toBe('gone');
    expect(await github.getIssue(15)).toBe('gone');
    expect(await github.getIssue(16)).toBe('gone');
  });

  test('the token is reused until 5 minutes before it expires and then fetched again', async () => {
    const clock = { at: NOW };
    const { calls, fetch } = happy(clock);
    const github = createGithub({ fetch, now: () => clock.at, secret: () => SECRET, repository: REPOSITORY });
    const tokens = () => calls.filter(({ url }) => url.endsWith('/access_tokens')).length;

    await github.getIssue(13);
    clock.at = NOW + 54 * 60_000;
    await github.getIssue(13);
    expect(tokens()).toBe(1);

    clock.at = NOW + 55 * 60_000;
    await github.getIssue(13);
    expect(tokens()).toBe(2);
  });

  test('a non-2xx answer throws an error with the status and no secret', async () => {
    const clock = { at: NOW };
    const { fetch } = happy(clock);
    const github = createGithub({ fetch, now: () => clock.at, secret: () => SECRET, repository: REPOSITORY });
    const error = await github.getIssue(17).catch((caught: Error) => caught);
    expect(error).toBeInstanceOf(Error);
    const { message } = error as Error;
    expect(message).toContain('500');
    expect(message).not.toContain('ghs_token');
    expect(message).not.toContain('Iv1.client');
    expect(message).not.toContain('PRIVATE KEY');
  });

  test('a failed installation lookup throws with the status', async () => {
    const { fetch } = stub({ 'GET /repos/example/widgets/installation': () => json(404) });
    const github = createGithub({ fetch, now: () => NOW, secret: () => SECRET, repository: REPOSITORY });
    await expect(github.createIssue({ title: 't', body: 'b' })).rejects.toThrow('404');
  });

  test('every call carries its own timeout signal of 30 s', async () => {
    const signals: AbortSignal[] = [];
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => {
      const { signal } = new AbortController();
      signals.push(signal);
      return signal;
    });
    const clock = { at: NOW };
    const { calls, fetch } = happy(clock);
    const github = createGithub({ fetch, now: () => clock.at, secret: () => SECRET, repository: REPOSITORY });
    await github.createIssue({ title: 't', body: 'b' });
    await github.getIssue(13);
    const limits = [...timeout.mock.calls];
    timeout.mockRestore();

    expect(calls).toHaveLength(4);
    expect(limits).toStrictEqual([[30_000], [30_000], [30_000], [30_000]]);
    calls.forEach(({ signal }, index) => {
      expect(signal).toBe(signals[index]);
    });
  });

  test('a fetch that times out makes createIssue reject', async () => {
    const fetch = vi.fn(async () => {
      throw new DOMException('timed out', 'TimeoutError');
    });
    const github = createGithub({ fetch: fetch as unknown as typeof globalThis.fetch, now: () => NOW, secret: () => SECRET, repository: REPOSITORY });
    await expect(github.createIssue({ title: 't', body: 'b' })).rejects.toMatchObject({ name: 'TimeoutError' });
  });
});
