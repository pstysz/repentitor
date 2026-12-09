import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { LanguageProvider } from '../i18n/LanguageProvider.tsx';
import { STORAGE_CONSENT_KEY } from './storage-consent.ts';
import { WithdrawConsent } from './WithdrawConsent.tsx';

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

function mount(variant: 'settings' | 'signIn', reload: () => void): void {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US']);
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US');
  render(
    <LanguageProvider>
      <WithdrawConsent variant={variant} storage={localStorage} reload={reload} />
    </LanguageProvider>,
  );
}

test('the settings control shows its help and the Secondary button', () => {
  mount('settings', vi.fn());
  expect(screen.getByText(/Firebase keeps a heartbeat database on this device because you accepted it\./)).toBeDefined();
  expect(screen.getByRole('button', { name: 'Withdraw consent' })).toBeDefined();
});

test('the sign-in control is one text button', () => {
  mount('signIn', vi.fn());
  expect(screen.getByRole('button', { name: 'Withdraw heartbeat database consent' })).toBeDefined();
  expect(screen.queryByText(/Firebase keeps a heartbeat database/)).toBeNull();
});

test('a click removes the answer, then reloads once', () => {
  localStorage.setItem(STORAGE_CONSENT_KEY, '{"heartbeat":true}');
  const stored: (string | null)[] = [];
  const reload = vi.fn(() => stored.push(localStorage.getItem(STORAGE_CONSENT_KEY)));
  mount('settings', reload);
  fireEvent.click(screen.getByRole('button', { name: 'Withdraw consent' }));
  expect(reload).toHaveBeenCalledOnce();
  expect(stored).toEqual([null]);
});

test('the sign-in button withdraws too', () => {
  localStorage.setItem(STORAGE_CONSENT_KEY, '{"heartbeat":true}');
  const reload = vi.fn();
  mount('signIn', reload);
  fireEvent.click(screen.getByRole('button', { name: 'Withdraw heartbeat database consent' }));
  expect(localStorage.getItem(STORAGE_CONSENT_KEY)).toBeNull();
  expect(reload).toHaveBeenCalledOnce();
});
