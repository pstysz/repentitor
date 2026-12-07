// @vitest-environment node
import { beforeAll, expect, test, vi } from 'vitest';

const workbox = vi.hoisted(() => ({
  precacheAndRoute: vi.fn(),
  cleanupOutdatedCaches: vi.fn(),
  createHandlerBoundToURL: vi.fn((url: string) => ({ boundTo: url })),
  registerRoute: vi.fn(),
  NavigationRoute: vi.fn(function (this: Record<string, unknown>, handler: unknown, options: unknown) {
    this.handler = handler;
    this.options = options;
  }),
}));

vi.mock('workbox-precaching', () => ({
  precacheAndRoute: workbox.precacheAndRoute,
  cleanupOutdatedCaches: workbox.cleanupOutdatedCaches,
  createHandlerBoundToURL: workbox.createHandlerBoundToURL,
}));

vi.mock('workbox-routing', () => ({
  registerRoute: workbox.registerRoute,
  NavigationRoute: workbox.NavigationRoute,
}));

type Listener = (event: unknown) => void;

const manifest = [{ url: 'index.html', revision: 'abc' }];
const listeners = new Map<string, Listener>();
const fakeSelf = {
  __WB_MANIFEST: manifest,
  addEventListener: vi.fn((type: string, listener: Listener) => listeners.set(type, listener)),
  skipWaiting: vi.fn(() => Promise.resolve()),
  registration: { showNotification: vi.fn(() => Promise.resolve()) },
  clients: { openWindow: vi.fn(() => Promise.resolve(null)) },
};

let startup: { precached: unknown[][]; cleanups: number; boundUrls: unknown[][]; routes: unknown[][] };

beforeAll(async () => {
  vi.stubGlobal('self', fakeSelf);
  await import('./sw.ts');
  startup = {
    precached: workbox.precacheAndRoute.mock.calls.slice(),
    cleanups: workbox.cleanupOutdatedCaches.mock.calls.length,
    boundUrls: workbox.createHandlerBoundToURL.mock.calls.slice(),
    routes: workbox.registerRoute.mock.calls.slice(),
  };
});

function dispatch(type: string, event: Record<string, unknown>): Promise<unknown> {
  let waited: Promise<unknown> = Promise.resolve();
  const listener = listeners.get(type);
  if (listener === undefined) throw new Error(`no ${type} listener`);
  listener({
    ...event,
    waitUntil: (promise: Promise<unknown>) => {
      waited = promise;
    },
  });
  return waited;
}

function pushData(json: () => unknown): { json: () => unknown } {
  return { json };
}

test('the worker precaches the manifest and cleans up outdated caches', () => {
  expect(startup.precached).toEqual([[manifest]]);
  expect(startup.cleanups).toBe(1);
});

test('navigations get index.html except the legal pages and the auth handler', () => {
  expect(startup.boundUrls).toEqual([['index.html']]);
  expect(startup.routes).toHaveLength(1);
  const route = startup.routes[0]?.[0] as { handler: unknown; options: unknown };
  expect(route).toBeInstanceOf(workbox.NavigationRoute);
  expect(route.handler).toEqual({ boundTo: 'index.html' });
  expect(route.options).toEqual({ denylist: [/^\/privacy/, /^\/terms/, /^\/__\//] });
});

test('a SKIP_WAITING message activates the waiting worker', () => {
  listeners.get('message')?.({ data: { type: 'SKIP_WAITING' } });
  expect(fakeSelf.skipWaiting).toHaveBeenCalledOnce();
});

test('another message does not activate the waiting worker', () => {
  listeners.get('message')?.({ data: { type: 'OTHER' } });
  listeners.get('message')?.({ data: null });
  expect(fakeSelf.skipWaiting).not.toHaveBeenCalled();
});

test('a push shows the title and body of its notification', async () => {
  await dispatch('push', { data: pushData(() => ({ notification: { title: 'Time to train', body: '5 cards due' } })) });
  expect(fakeSelf.registration.showNotification).toHaveBeenCalledExactlyOnceWith('Time to train', { body: '5 cards due' });
});

test('a push with no data still shows a notification', async () => {
  await dispatch('push', { data: null });
  expect(fakeSelf.registration.showNotification).toHaveBeenCalledExactlyOnceWith('RepENtitor', {});
});

test('a push with bad JSON still shows a notification', async () => {
  await dispatch('push', {
    data: pushData(() => {
      throw new SyntaxError('bad JSON');
    }),
  });
  expect(fakeSelf.registration.showNotification).toHaveBeenCalledExactlyOnceWith('RepENtitor', {});
});

test('a push with no notification still shows a notification', async () => {
  await dispatch('push', { data: pushData(() => ({ data: { kind: 'reminder' } })) });
  expect(fakeSelf.registration.showNotification).toHaveBeenCalledExactlyOnceWith('RepENtitor', {});
});

test('a notification click closes the notification and opens the training view', async () => {
  const close = vi.fn();
  await dispatch('notificationclick', { notification: { close } });
  expect(close).toHaveBeenCalledOnce();
  expect(fakeSelf.clients.openWindow).toHaveBeenCalledExactlyOnceWith('/#/training');
});
