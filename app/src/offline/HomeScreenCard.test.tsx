import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { LanguageProvider } from '../i18n/LanguageProvider.tsx';
import { HomeScreenCard } from './HomeScreenCard.tsx';
import { HOME_SCREEN_KEY } from './home-screen.ts';

const iPhone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1';

beforeEach(() => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US']);
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US');
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(iPhone);
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, 'matchMedia');
  vi.restoreAllMocks();
  localStorage.clear();
});

const mount = () =>
  render(
    <LanguageProvider>
      <HomeScreenCard />
    </LanguageProvider>,
  );

test('shows on iOS Safari', () => {
  mount();
  expect(screen.getByText('Add RepENtitor to your Home Screen')).toBeDefined();
  expect(screen.getAllByRole('listitem')).toHaveLength(3);
  expect(screen.getByText('Tap “Add to Home Screen”.')).toBeDefined();
  expect(screen.getByRole('button', { name: 'Not now' })).toBeDefined();
});

test('does not show outside iOS', () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (X11; Linux x86_64) Chrome/130.0');
  mount();
  expect(screen.queryByText('Add RepENtitor to your Home Screen')).toBeNull();
});

test('does not show in the standalone display', () => {
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: () => ({ matches: true }) });
  mount();
  expect(screen.queryByText('Add RepENtitor to your Home Screen')).toBeNull();
});

test('Not now hides it and stores the dismissal', () => {
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
  expect(screen.queryByText('Add RepENtitor to your Home Screen')).toBeNull();
  expect(localStorage.getItem(HOME_SCREEN_KEY)).toBe('dismissed');
});

test('a stored dismissal hides it', () => {
  localStorage.setItem(HOME_SCREEN_KEY, 'dismissed');
  mount();
  expect(screen.queryByText('Add RepENtitor to your Home Screen')).toBeNull();
});

test('throwing storage still shows and hides it', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  mount();
  expect(screen.getByText('Add RepENtitor to your Home Screen')).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
  expect(screen.queryByText('Add RepENtitor to your Home Screen')).toBeNull();
});
