import { afterEach, describe, expect, test, vi } from 'vitest';
import { notificationPermission, requestNotificationPermission } from './permission.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('notificationPermission', () => {
  test('is unsupported without the Notification API', () => {
    vi.stubGlobal('Notification', undefined);
    expect(notificationPermission()).toBe('unsupported');
  });

  test.each(['granted', 'denied', 'default'] as const)('reads %s from the Notification API', (permission) => {
    vi.stubGlobal('Notification', { permission });
    expect(notificationPermission()).toBe(permission);
  });
});

describe('requestNotificationPermission', () => {
  test('is unsupported without the Notification API', async () => {
    vi.stubGlobal('Notification', undefined);
    await expect(requestNotificationPermission()).resolves.toBe('unsupported');
  });

  test.each(['granted', 'denied', 'default'] as const)('resolves the %s answer of the request', async (answer) => {
    const requestPermission = vi.fn(() => Promise.resolve(answer));
    vi.stubGlobal('Notification', { permission: 'default', requestPermission });
    await expect(requestNotificationPermission()).resolves.toBe(answer);
    expect(requestPermission).toHaveBeenCalledOnce();
  });

  test('a failed request resolves default', async () => {
    vi.stubGlobal('Notification', { permission: 'default', requestPermission: () => Promise.reject(new Error('blocked')) });
    await expect(requestNotificationPermission()).resolves.toBe('default');
  });
});
