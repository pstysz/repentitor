import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { signInErrorKey } from './sign-in-error.ts';
import { guardStandaloneSignIn, opensStandaloneWindow, SIGN_IN_CLOSE_GRACE_MS, SIGN_IN_START_LIMIT_MS } from './standalone-guard.ts';

const iPhone =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const iPadOnMac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const desktopSafari = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15';
const android = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, 'visibilityState');
});

function setVisibility(state: DocumentVisibilityState): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
}

function env(standalone: boolean): Parameters<typeof guardStandaloneSignIn>[1] {
  return {
    doc: document,
    standalone,
    setTimeout: (handler, ms) => window.setTimeout(handler, ms),
    clearTimeout: (handle) => window.clearTimeout(handle),
  };
}

function outcome(promise: Promise<void>): { settled: () => 'pending' | 'resolved' | 'rejected'; error: () => unknown } {
  let state: 'pending' | 'resolved' | 'rejected' = 'pending';
  let error: unknown;
  promise.then(
    () => {
      state = 'resolved';
    },
    (failure: unknown) => {
      state = 'rejected';
      error = failure;
    },
  );
  return { settled: () => state, error: () => error };
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

test('a page that is not standalone passes the result through and leaves no listener or timer', async () => {
  const add = vi.spyOn(document, 'addEventListener');
  const { promise, resolve } = Promise.withResolvers<void>();
  const result = guardStandaloneSignIn(() => promise, env(false));
  expect(add).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
  resolve();
  await expect(result).resolves.toBeUndefined();
});

test('a page that is not standalone passes a rejection through', async () => {
  const failure = { code: 'auth/popup-blocked' };
  await expect(guardStandaloneSignIn(() => Promise.reject(failure), env(false))).rejects.toBe(failure);
});

test('a sheet that never opens rejects after the start limit with the generic error', async () => {
  const { promise } = Promise.withResolvers<void>();
  const result = outcome(guardStandaloneSignIn(() => promise, env(true)));
  await vi.advanceTimersByTimeAsync(SIGN_IN_START_LIMIT_MS - 1);
  expect(result.settled()).toBe('pending');
  await vi.advanceTimersByTimeAsync(1);
  expect(result.settled()).toBe('rejected');
  expect(result.error()).toMatchObject({ code: 'auth/popup-not-opened' });
  expect(signInErrorKey(result.error())).toBe('signIn.error.generic');
  expect(vi.getTimerCount()).toBe(0);
});

test('a sheet that opens within the start limit stops the start timer', async () => {
  const { promise } = Promise.withResolvers<void>();
  const result = outcome(guardStandaloneSignIn(() => promise, env(true)));
  await vi.advanceTimersByTimeAsync(SIGN_IN_START_LIMIT_MS - 1);
  setVisibility('hidden');
  await vi.advanceTimersByTimeAsync(SIGN_IN_START_LIMIT_MS);
  expect(result.settled()).toBe('pending');
});

test('a sheet closed without a result rejects after the close grace with no message', async () => {
  const { promise } = Promise.withResolvers<void>();
  const result = outcome(guardStandaloneSignIn(() => promise, env(true)));
  setVisibility('hidden');
  setVisibility('visible');
  await vi.advanceTimersByTimeAsync(SIGN_IN_CLOSE_GRACE_MS - 1);
  expect(result.settled()).toBe('pending');
  await vi.advanceTimersByTimeAsync(1);
  expect(result.settled()).toBe('rejected');
  expect(result.error()).toMatchObject({ code: 'auth/popup-closed-by-user' });
  expect(signInErrorKey(result.error())).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});

test('a page hidden again during the close grace restarts the grace on the next return', async () => {
  const { promise } = Promise.withResolvers<void>();
  const result = outcome(guardStandaloneSignIn(() => promise, env(true)));
  setVisibility('hidden');
  setVisibility('visible');
  await vi.advanceTimersByTimeAsync(SIGN_IN_CLOSE_GRACE_MS - 1);
  setVisibility('hidden');
  await vi.advanceTimersByTimeAsync(SIGN_IN_CLOSE_GRACE_MS);
  expect(result.settled()).toBe('pending');
  setVisibility('visible');
  await vi.advanceTimersByTimeAsync(SIGN_IN_CLOSE_GRACE_MS);
  expect(result.settled()).toBe('rejected');
});

test('a result that arrives after the sheet closes resolves before the grace ends and clears the timers', async () => {
  const remove = vi.spyOn(document, 'removeEventListener');
  const { promise, resolve } = Promise.withResolvers<void>();
  const result = outcome(guardStandaloneSignIn(() => promise, env(true)));
  setVisibility('hidden');
  setVisibility('visible');
  await vi.advanceTimersByTimeAsync(SIGN_IN_CLOSE_GRACE_MS - 1);
  resolve();
  await flush();
  expect(result.settled()).toBe('resolved');
  expect(vi.getTimerCount()).toBe(0);
  expect(remove).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
});

test('an SDK rejection before any limit passes through unchanged and clears the timers', async () => {
  const failure = { code: 'auth/internal-error', message: 'closed' };
  const { promise, reject } = Promise.withResolvers<void>();
  const result = outcome(guardStandaloneSignIn(() => promise, env(true)));
  reject(failure);
  await flush();
  expect(result.settled()).toBe('rejected');
  expect(result.error()).toBe(failure);
  expect(vi.getTimerCount()).toBe(0);
});

test('an SDK rejection after the guard fired is handled', async () => {
  const { promise, reject } = Promise.withResolvers<void>();
  const attach = vi.spyOn(promise, 'then');
  const result = outcome(guardStandaloneSignIn(() => promise, env(true)));
  await vi.advanceTimersByTimeAsync(SIGN_IN_START_LIMIT_MS);
  expect(result.settled()).toBe('rejected');
  expect(attach).toHaveBeenCalledWith(expect.any(Function), expect.any(Function));
  reject(new Error('late'));
  await flush();
  expect(result.error()).toMatchObject({ code: 'auth/popup-not-opened' });
});

test.each([
  ['an iPhone in a Home Screen app', iPhone, true, true],
  ['an iPhone in a Safari tab', iPhone, false, false],
  ['an iPad that reports as a Mac, in a Home Screen app', iPadOnMac, true, true],
  ['desktop Safari with the standalone flag', desktopSafari, true, false],
  ['Android with the standalone flag', android, true, false],
  ['an iPhone where the standalone flag is missing', iPhone, undefined, false],
])('the standalone window check for %s', (_name, userAgent, standalone, expected) => {
  expect(opensStandaloneWindow(standalone === undefined ? { userAgent } : { userAgent, standalone })).toBe(expected);
});
