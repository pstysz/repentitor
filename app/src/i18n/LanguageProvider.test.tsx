import { fireEvent, render, screen } from '@testing-library/react';
import type { JSX } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';
import { LanguageProvider, useLanguage, useSetAccountLanguage, useT } from './LanguageProvider.tsx';

function SetterProbe({ language }: { language: string | undefined }): JSX.Element {
  const setAccountLanguage = useSetAccountLanguage();
  const t = useT();
  return (
    <button type="button" onClick={() => setAccountLanguage(language)}>
      {t('nav.training')}
    </button>
  );
}

function LanguageProbe(): JSX.Element {
  const setAccountLanguage = useSetAccountLanguage();
  return (
    <button type="button" onClick={() => setAccountLanguage('pl')}>
      {useLanguage()}
    </button>
  );
}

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
      <App
        learner={fakeLearner({ status: 'loading' })}
        auth={signedIn}
        profile={fakeProfile({ status: 'present', data: { ...presentData, uiLanguage: 'pl' } })}
      />
    </LanguageProvider>,
  );
  expect(screen.getByRole('link', { name: 'Trening' })).toBeDefined();
});

test('the setter switches the texts and the html lang', () => {
  stubBrowser(['en-US']);
  render(
    <LanguageProvider>
      <SetterProbe language="pl" />
    </LanguageProvider>,
  );
  fireEvent.click(screen.getByRole('button'));
  expect(screen.getByText('Trening')).toBeDefined();
  expect(document.documentElement.lang).toBe('pl');
});

test('clearing the account language returns to the browser language', () => {
  stubBrowser(['en-US']);
  render(
    <LanguageProvider>
      <SetterProbe language="pl" />
      <SetterProbe language={undefined} />
    </LanguageProvider>,
  );
  fireEvent.click(screen.getAllByRole('button')[0] as HTMLElement);
  expect(screen.getAllByText('Trening')).toHaveLength(2);
  fireEvent.click(screen.getAllByRole('button')[1] as HTMLElement);
  expect(screen.getAllByText('Training')).toHaveLength(2);
  expect(document.documentElement.lang).toBe('en');
});

test('useLanguage returns the picked language', () => {
  stubBrowser(['en-US']);
  render(
    <LanguageProvider>
      <LanguageProbe />
    </LanguageProvider>,
  );
  expect(screen.getByRole('button').textContent).toBe('en');
  fireEvent.click(screen.getByRole('button'));
  expect(screen.getByRole('button').textContent).toBe('pl');
});
