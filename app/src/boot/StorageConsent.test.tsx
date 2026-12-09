import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { LanguageProvider } from '../i18n/LanguageProvider.tsx';
import { StorageConsent } from './StorageConsent.tsx';

afterEach(() => vi.restoreAllMocks());

function mount(onAccept = vi.fn(), language = 'en-US'): typeof onAccept {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue([language]);
  vi.spyOn(navigator, 'language', 'get').mockReturnValue(language);
  render(
    <LanguageProvider>
      <StorageConsent onAccept={onAccept} />
    </LanguageProvider>,
  );
  return onAccept;
}

test('the banner names the database and offers both answers', () => {
  mount();
  expect(screen.getByRole('heading', { level: 1, name: 'Allow the heartbeat database' })).toBeDefined();
  expect(screen.getByText(/Firebase keeps a heartbeat database on this device/)).toBeDefined();
  expect(screen.getByRole('button', { name: 'Accept and start' })).toBeDefined();
  expect(screen.getByRole('button', { name: 'Refuse' })).toBeDefined();
});

test('the banner is a region labelled by its title', () => {
  mount();
  expect(screen.getByRole('region', { name: 'Allow the heartbeat database' })).toBeDefined();
});

test('the banner has no dialog and no close control', () => {
  mount();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByRole('button', { name: /close/i })).toBeNull();
});

test('only the privacy policy link shows', () => {
  mount();
  const link = screen.getByRole('link', { name: /Privacy policy/ });
  expect(link.getAttribute('href')).toBe('/privacy/');
  expect(link.getAttribute('target')).toBe('_blank');
  expect(screen.queryByRole('link', { name: /Terms/ })).toBeNull();
});

test('the privacy link follows the language', () => {
  mount(vi.fn(), 'pl-PL');
  expect(screen.getByRole('link', { name: /Polityka prywatności/ }).getAttribute('href')).toBe('/privacy/pl/');
});

test('accept calls onAccept once', () => {
  const onAccept = mount();
  fireEvent.click(screen.getByRole('button', { name: 'Accept and start' }));
  expect(onAccept).toHaveBeenCalledOnce();
});

test('refuse shows the refusal state and starts nothing', () => {
  const onAccept = mount();
  fireEvent.click(screen.getByRole('button', { name: 'Refuse' }));
  expect(screen.getByRole('heading', { level: 1, name: 'RepENtitor cannot run without it' })).toBeDefined();
  expect(screen.getByText(/Without it the app stays closed\. Nothing has started\./)).toBeDefined();
  expect(screen.getByRole('link', { name: /Privacy policy/ })).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Accept and start' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Refuse' })).toBeNull();
  expect(onAccept).not.toHaveBeenCalled();
});

test('the way back shows the banner again', () => {
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Refuse' }));
  fireEvent.click(screen.getByRole('button', { name: 'Back to the choice' }));
  expect(screen.getByRole('heading', { level: 1, name: 'Allow the heartbeat database' })).toBeDefined();
  expect(screen.getByRole('button', { name: 'Accept and start' })).toBeDefined();
});

test('focus moves to the new title at each switch', () => {
  mount();
  expect(document.activeElement).toBe(document.body);
  fireEvent.click(screen.getByRole('button', { name: 'Refuse' }));
  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'RepENtitor cannot run without it' }));
  fireEvent.click(screen.getByRole('button', { name: 'Back to the choice' }));
  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Allow the heartbeat database' }));
});
