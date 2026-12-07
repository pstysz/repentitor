import { afterEach, describe, expect, it, vi } from 'vitest';
import { remindersAvailable } from './reminders-available';

describe('remindersAvailable', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('is true when the VAPID key is set', () => {
    vi.stubEnv('VITE_FCM_VAPID_KEY', 'public-key');
    expect(remindersAvailable()).toBe(true);
  });

  it('is false when the VAPID key is empty', () => {
    vi.stubEnv('VITE_FCM_VAPID_KEY', '');
    expect(remindersAvailable()).toBe(false);
  });

  it('is false when the VAPID key is unset', () => {
    vi.stubEnv('VITE_FCM_VAPID_KEY', undefined);
    expect(remindersAvailable()).toBe(false);
  });
});
