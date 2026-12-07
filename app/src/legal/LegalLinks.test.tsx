import { render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { LanguageProvider } from '../i18n/LanguageProvider.tsx';
import { LegalLinks } from './LegalLinks.tsx';

function stubBrowser(language: string): void {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue([language]);
  vi.spyOn(navigator, 'language', 'get').mockReturnValue(language);
}

function mount(language: string): void {
  stubBrowser(language);
  render(
    <LanguageProvider>
      <LegalLinks />
    </LanguageProvider>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.lang = '';
});

test('the terms link comes before the privacy link', () => {
  mount('en-US');
  const links = screen.getAllByRole('link');
  expect(links.map((link) => link.textContent)).toEqual([expect.stringMatching(/^Terms of service/), expect.stringMatching(/^Privacy policy/)]);
});

test('each link opens in a new tab without an opener', () => {
  mount('en-US');
  for (const link of screen.getAllByRole('link')) {
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
  }
});

test('an English browser links the English pages', () => {
  mount('en-US');
  expect(screen.getByRole('link', { name: /^Terms of service/ }).getAttribute('href')).toBe('/terms/');
  expect(screen.getByRole('link', { name: /^Privacy policy/ }).getAttribute('href')).toBe('/privacy/');
});

test('a Polish browser links the Polish pages', () => {
  mount('pl-PL');
  expect(screen.getByRole('link', { name: /^Regulamin/ }).getAttribute('href')).toBe('/terms/pl/');
  expect(screen.getByRole('link', { name: /^Polityka prywatności/ }).getAttribute('href')).toBe('/privacy/pl/');
});

test('the accessible name of each link says it opens a new tab', () => {
  mount('en-US');
  expect(screen.getByRole('link', { name: 'Terms of service (opens in a new tab)' })).toBeDefined();
  expect(screen.getByRole('link', { name: 'Privacy policy (opens in a new tab)' })).toBeDefined();
});
