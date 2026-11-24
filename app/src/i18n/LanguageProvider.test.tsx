import { render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import { signedIn } from '../test-auth.ts';
import { LanguageProvider, useT } from './LanguageProvider.tsx';

function Probe(): string {
  return useT()('nav.training');
}

function stubBrowser(languages: string[], language = 'en'): void {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(languages);
  vi.spyOn(navigator, 'language', 'get').mockReturnValue(language);
}

afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.lang = '';
});

test('the account language sets the texts and the html lang', () => {
  stubBrowser(['en-US']);
  render(
    <LanguageProvider accountLanguage="pl">
      <Probe />
    </LanguageProvider>,
  );
  expect(screen.getByText('Trening')).toBeDefined();
  expect(document.documentElement.lang).toBe('pl');
});

test('a later account language re-renders', () => {
  stubBrowser(['en-US']);
  const { rerender } = render(
    <LanguageProvider>
      <Probe />
    </LanguageProvider>,
  );
  expect(screen.getByText('Training')).toBeDefined();
  rerender(
    <LanguageProvider accountLanguage="pl">
      <Probe />
    </LanguageProvider>,
  );
  expect(screen.getByText('Trening')).toBeDefined();
  expect(document.documentElement.lang).toBe('pl');
});

test('the browser language applies without an account language', () => {
  stubBrowser(['pl-PL']);
  render(
    <LanguageProvider>
      <Probe />
    </LanguageProvider>,
  );
  expect(screen.getByText('Trening')).toBeDefined();
});

test('an empty browser list uses navigator.language', () => {
  stubBrowser([], 'pl');
  render(
    <LanguageProvider>
      <Probe />
    </LanguageProvider>,
  );
  expect(screen.getByText('Trening')).toBeDefined();
});

test('without a provider the texts are en', () => {
  render(<Probe />);
  expect(screen.getByText('Training')).toBeDefined();
});

test('the app renders in Polish', () => {
  history.replaceState(null, '', '#/training');
  render(
    <LanguageProvider accountLanguage="pl">
      <App auth={signedIn} />
    </LanguageProvider>,
  );
  expect(screen.getByRole('link', { name: 'Trening' })).toBeDefined();
});
