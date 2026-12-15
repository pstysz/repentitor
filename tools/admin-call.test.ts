import { describe, expect, test, vi } from 'vitest';
import { main } from './admin-call.ts';

const USAGE = 'usage: node tools/admin-call.ts --project <id> --app <appId> --uid <uid> <action> [<json input>]';
const SECRETS = ['custom-secret', 'id-secret', 'appcheck-secret', 'access-secret', 'key-secret'];
const CONFIG_URL = 'https://firebase.googleapis.com/v1beta1/projects/p/webApps/1:2:web:3/config';
const SIGN_IN_URL = 'https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=key-secret';
const CALL_URL = 'https://europe-west4-p.cloudfunctions.net/setServiceState';
const ARGV = ['--project', 'p', '--app', '1:2:web:3', '--uid', 'u1', 'setServiceState', '{"state":"maintenance"}'];

type Step = 'config' | 'signIn' | 'call';
type Answer = () => Response | Promise<Response>;

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });

function setup(answers: Partial<Record<Step, Answer>> = {}, deps: Partial<Parameters<typeof main>[1]> = {}) {
  const defaults: Record<Step, Answer> = {
    config: () => json({ apiKey: 'key-secret' }),
    signIn: () => json({ idToken: 'id-secret' }),
    call: () => json({ result: { state: 'maintenance' } }),
  };
  const fetch = vi.fn(async (url: string, _init?: RequestInit) => {
    const step: Step = url.startsWith('https://firebase.googleapis.com/') ? 'config' : url.startsWith('https://identitytoolkit') ? 'signIn' : 'call';
    return (answers[step] ?? defaults[step])();
  });
  const customToken = vi.fn().mockResolvedValue('custom-secret');
  const appCheckToken = vi.fn().mockResolvedValue('appcheck-secret');
  const accessToken = vi.fn().mockResolvedValue('access-secret');
  const log = vi.fn();
  const all = { customToken, appCheckToken, accessToken, fetch, log, ...deps } as Parameters<typeof main>[1];
  return { all, fetch, customToken, appCheckToken, accessToken, log };
}

function logged(log: ReturnType<typeof vi.fn>): string {
  return log.mock.calls.map((call) => String(call[0])).join('\n');
}

function expectNoSecret(log: ReturnType<typeof vi.fn>): void {
  for (const secret of SECRETS) expect(logged(log)).not.toContain(secret);
}

describe('admin-call usage', () => {
  test.each([
    [['--app', 'a', '--uid', 'u', 'setServiceState']],
    [['--project', 'p', '--uid', 'u', 'setServiceState']],
    [['--project', 'p', '--app', 'a', 'setServiceState']],
    [['--project', '', '--app', 'a', '--uid', 'u', 'setServiceState']],
    [['--project', 'p', '--app', 'a', '--uid', 'u']],
    [['--project', 'p', '--app', 'a', '--uid', 'u', 'dropEverything']],
    [['--project', 'p', '--app', 'a', '--uid', 'u', 'setServiceState', '{}', 'extra']],
    [['--project', 'p', '--app', 'a', '--uid', 'u', 'setServiceState', 'not json']],
    [['--project', 'p', '--app', 'a', '--uid', 'u', 'setServiceState', '{}', '--other']],
  ])('returns 2 and prints the usage for %j', async (argv) => {
    const { all, log, fetch, customToken } = setup();
    expect(await main(argv, all)).toBe(2);
    expect(log).toHaveBeenCalledWith(USAGE);
    expect(customToken).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('admin-call main', () => {
  test('reads the key, signs in and calls the function', async () => {
    const { all, fetch, customToken, appCheckToken, log } = setup();
    expect(await main(ARGV, all)).toBe(0);
    expect(customToken).toHaveBeenCalledWith('p', 'u1');
    expect(appCheckToken).toHaveBeenCalledWith('p', '1:2:web:3');
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(fetch).toHaveBeenNthCalledWith(1, CONFIG_URL, { headers: { Authorization: 'Bearer access-secret' } });
    expect(fetch).toHaveBeenNthCalledWith(2, SIGN_IN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'custom-secret', returnSecureToken: true }),
    });
    expect(fetch).toHaveBeenNthCalledWith(3, CALL_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer id-secret', 'X-Firebase-AppCheck': 'appcheck-secret' },
      body: JSON.stringify({ data: { state: 'maintenance' } }),
    });
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith('{"state":"maintenance"}');
    expectNoSecret(log);
  });

  test('sends an empty object when the input is absent', async () => {
    const { all, fetch } = setup();
    expect(await main(['--project', 'p', '--app', '1:2:web:3', '--uid', 'u1', 'setServiceState'], all)).toBe(0);
    expect(fetch.mock.calls[2]?.[1]).toMatchObject({ body: JSON.stringify({ data: {} }) });
  });

  test('prints the status and message of an error answer and returns 1', async () => {
    const { all, log } = setup({ call: () => json({ error: { status: 'PERMISSION_DENIED', message: 'admin only' } }, 403) });
    expect(await main(ARGV, all)).toBe(1);
    expect(log).toHaveBeenCalledWith('error: PERMISSION_DENIED admin only');
    expectNoSecret(log);
  });

  test.each([
    [
      'customToken',
      { customToken: vi.fn().mockRejectedValue(Object.assign(new Error('id-secret custom-secret'), { code: 'auth/invalid-credential' })) },
      {},
      'auth/invalid-credential',
    ],
    ['config', {}, { config: () => json({ error: { message: 'key-secret' } }, 403) }, '403'],
    ['config', { accessToken: vi.fn().mockRejectedValue(Object.assign(new Error('access-secret'), { code: 'ECONNRESET' })) }, {}, 'ECONNRESET'],
    ['config', {}, { config: () => json({}) }, 'invalid-response'],
    ['signIn', {}, { signIn: () => json({ error: { message: 'custom-secret' } }, 400) }, '400'],
    ['signIn', {}, { signIn: () => json({}) }, 'invalid-response'],
    [
      'appCheck',
      { appCheckToken: vi.fn().mockRejectedValue(Object.assign(new Error('appcheck-secret'), { code: 'app-check/invalid-argument' })) },
      {},
      'app-check/invalid-argument',
    ],
    ['call', {}, { call: () => new Response('<html>key-secret</html>', { status: 502 }) }, '502'],
    ['call', {}, { call: () => json({ unexpected: true }) }, '200'],
    ['call', {}, { call: () => Promise.reject(new Error('id-secret')) }, 'unknown'],
  ] as const)('prints the failed %s step and returns 3 (%#)', async (step, deps, answers, detail) => {
    const { all, log } = setup(answers, deps);
    expect(await main(ARGV, all)).toBe(3);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(`failed: ${step} ${detail}`);
    expectNoSecret(log);
  });

  test('stops at the first failed step', async () => {
    const { all, fetch, appCheckToken } = setup({ config: () => json({}, 403) });
    expect(await main(ARGV, all)).toBe(3);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(appCheckToken).not.toHaveBeenCalled();
  });
});
