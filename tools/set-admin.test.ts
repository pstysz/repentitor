import type { Auth } from 'firebase-admin/auth';
import { describe, expect, test, vi } from 'vitest';
import { main } from './set-admin.ts';

const USAGE = 'usage: node tools/set-admin.ts --email <email> --project <id> [--check]';
const EMAIL = 'a@example.com';
const NEVER = { lastRefreshTime: null };

function setup(getUserByEmail: ReturnType<typeof vi.fn>) {
  const setCustomUserClaims = vi.fn();
  const auth = vi.fn().mockReturnValue({ getUserByEmail, setCustomUserClaims } as unknown as Auth);
  const log = vi.fn();
  return { auth, log, setCustomUserClaims };
}

function logged(log: ReturnType<typeof vi.fn>): string {
  return log.mock.calls.map((call) => String(call[0])).join('\n');
}

describe('set-admin main', () => {
  test.each([
    [[]],
    [['--project', 'p']],
    [['--email', EMAIL]],
    [['--email', '', '--project', 'p']],
    [['--email', EMAIL, '--project', '']],
    [['x', '--email', EMAIL, '--project', 'p']],
    [['--email', EMAIL, '--project', 'p', '--chek']],
    [['--email', EMAIL, '--project', 'p', '--check=true']],
  ])('returns 2 and prints the usage for %j', async (argv) => {
    const { auth, log } = setup(vi.fn());
    expect(await main(argv, { auth, log })).toBe(2);
    expect(log).toHaveBeenCalledWith(USAGE);
    expect(auth).not.toHaveBeenCalled();
    expect(logged(log)).not.toContain(EMAIL);
  });

  test('sets the claim on an account without claims', async () => {
    const { auth, log, setCustomUserClaims } = setup(vi.fn().mockResolvedValue({ uid: 'u1', customClaims: undefined, metadata: NEVER }));
    expect(await main(['--email', EMAIL, '--project', 'p'], { auth, log })).toBe(0);
    expect(auth).toHaveBeenCalledWith('p');
    expect(setCustomUserClaims).toHaveBeenCalledWith('u1', { admin: true });
    expect(log).toHaveBeenCalledWith('uid: u1');
    expect(log).toHaveBeenCalledWith('claims: {"admin":true}');
    expect(logged(log)).not.toContain(EMAIL);
  });

  test('keeps the existing claims', async () => {
    const { auth, log, setCustomUserClaims } = setup(vi.fn().mockResolvedValue({ uid: 'u1', customClaims: { tier: 'x' }, metadata: NEVER }));
    expect(await main(['--email', EMAIL, '--project', 'p'], { auth, log })).toBe(0);
    expect(setCustomUserClaims).toHaveBeenCalledWith('u1', { tier: 'x', admin: true });
    expect(logged(log)).not.toContain(EMAIL);
  });

  test('writes nothing when the claim is already set', async () => {
    const { auth, log, setCustomUserClaims } = setup(vi.fn().mockResolvedValue({ uid: 'u1', customClaims: { admin: true }, metadata: NEVER }));
    expect(await main(['--email', EMAIL, '--project', 'p'], { auth, log })).toBe(0);
    expect(setCustomUserClaims).not.toHaveBeenCalled();
    expect(logged(log)).not.toContain(EMAIL);
  });

  test('check never writes', async () => {
    const { auth, log, setCustomUserClaims } = setup(vi.fn().mockResolvedValue({ uid: 'u1', customClaims: { tier: 'x' }, metadata: NEVER }));
    expect(await main(['--email', EMAIL, '--project', 'p', '--check'], { auth, log })).toBe(0);
    expect(setCustomUserClaims).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith('claims: {"tier":"x"}');
    expect(logged(log)).not.toContain(EMAIL);
  });

  test('logs the last refresh time of the account', async () => {
    const metadata = { lastRefreshTime: 'Thu, 10 Dec 2026 09:00:00 GMT' };
    const { auth, log } = setup(vi.fn().mockResolvedValue({ uid: 'u1', customClaims: {}, metadata }));
    expect(await main(['--email', EMAIL, '--project', 'p'], { auth, log })).toBe(0);
    expect(log).toHaveBeenCalledWith('lastRefreshTime: Thu, 10 Dec 2026 09:00:00 GMT');
    expect(logged(log)).not.toContain(EMAIL);
  });

  test('logs none for an account that never refreshed', async () => {
    const { auth, log } = setup(vi.fn().mockResolvedValue({ uid: 'u1', customClaims: {}, metadata: NEVER }));
    expect(await main(['--email', EMAIL, '--project', 'p'], { auth, log })).toBe(0);
    expect(log).toHaveBeenCalledWith('lastRefreshTime: none');
  });

  test('check logs the last refresh time and never writes', async () => {
    const metadata = { lastRefreshTime: 'Thu, 10 Dec 2026 09:00:00 GMT' };
    const { auth, log, setCustomUserClaims } = setup(vi.fn().mockResolvedValue({ uid: 'u1', customClaims: {}, metadata }));
    expect(await main(['--email', EMAIL, '--project', 'p', '--check'], { auth, log })).toBe(0);
    expect(log).toHaveBeenCalledWith('lastRefreshTime: Thu, 10 Dec 2026 09:00:00 GMT');
    expect(setCustomUserClaims).not.toHaveBeenCalled();
  });

  test('returns 1 for an unknown email', async () => {
    const error = Object.assign(new Error(`x ${EMAIL}`), { code: 'auth/user-not-found' });
    const { auth, log } = setup(vi.fn().mockRejectedValue(error));
    expect(await main(['--email', EMAIL, '--project', 'p'], { auth, log })).toBe(1);
    expect(log).toHaveBeenCalledWith('no account for this email');
    expect(logged(log)).not.toContain(EMAIL);
  });

  test('returns 3 without the email on any other error', async () => {
    const error = Object.assign(new Error(`denied ${EMAIL}`), { code: 'auth/insufficient-permission' });
    const { auth, log } = setup(vi.fn().mockRejectedValue(error));
    expect(await main(['--email', EMAIL, '--project', 'p'], { auth, log })).toBe(3);
    expect(log).toHaveBeenCalledWith('failed: auth/insufficient-permission');
    expect(logged(log)).not.toContain(EMAIL);
  });
});
