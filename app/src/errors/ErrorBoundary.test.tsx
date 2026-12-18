import { act, render, screen } from '@testing-library/react';
import type { JSX } from 'react';
import { afterEach, beforeEach, expect, type MockInstance, test, vi } from 'vitest';
import { AuthGate } from '../auth/auth.tsx';
import { insetColumn } from '../frame/frame.css.ts';
import { LanguageProvider } from '../i18n/LanguageProvider.tsx';
import { LearnerDataProvider } from '../learner/LearnerData.tsx';
import { ProfileGate } from '../profile/ProfileGate.tsx';
import { AppRoutes } from '../routes.tsx';
import { SessionProvider } from '../session.tsx';
import { SourcesProvider } from '../sync/SourcesContext.tsx';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';
import { ErrorBoundary, ErrorNotice } from './ErrorBoundary.tsx';
import { ReportProvider } from './ReportContext.tsx';

vi.mock('../views/Review.tsx', () => ({
  Review: () => {
    throw new Error('view failed');
  },
}));

let quiet: MockInstance;

beforeEach(() => {
  quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  quiet.mockRestore();
});

function Boom(): JSX.Element {
  throw new Error('boom');
}

const state = { broken: true };

function Flaky(): JSX.Element {
  if (state.broken) throw new Error('boom');
  return <p>recovered</p>;
}

function openViews(report = vi.fn()): ReturnType<typeof vi.fn> {
  history.replaceState(null, '', '#/review');
  render(
    <LanguageProvider>
      <SessionProvider>
        <ReportProvider report={report}>
          <AuthGate auth={signedIn}>
            <ProfileGate profile={fakeProfile({ status: 'present', data: presentData })}>
              <LearnerDataProvider port={fakeLearner({ status: 'loading' })}>
                <SourcesProvider>
                  <AppRoutes />
                </SourcesProvider>
              </LearnerDataProvider>
            </ProfileGate>
          </AuthGate>
        </ReportProvider>
      </SessionProvider>
    </LanguageProvider>,
  );
  return report;
}

test('ErrorBoundary shows the fallback and reports the error', () => {
  const onError = vi.fn();
  render(
    <ErrorBoundary fallback={<p>fallback</p>} onError={onError}>
      <Boom />
    </ErrorBoundary>,
  );
  expect(screen.getByText('fallback')).toBeDefined();
  expect(onError).toHaveBeenCalledTimes(1);
  expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(Error);
});

test('ErrorBoundary resets when resetKey changes', () => {
  state.broken = true;
  const tree = (key: string) => (
    <ErrorBoundary fallback={<p>fallback</p>} onError={() => undefined} resetKey={key}>
      <Flaky />
    </ErrorBoundary>
  );
  const { rerender } = render(tree('/a'));
  expect(screen.getByText('fallback')).toBeDefined();
  state.broken = false;
  rerender(tree('/a'));
  expect(screen.getByText('fallback')).toBeDefined();
  rerender(tree('/b'));
  expect(screen.getByText('recovered')).toBeDefined();
});

test('a view error keeps the navigation', () => {
  const report = openViews();
  expect(screen.getByRole('heading', { level: 1, name: 'Error' })).toBeDefined();
  expect(screen.getByText('This view could not be shown.')).toBeDefined();
  expect(screen.getByRole('button', { name: 'Reload' })).toBeDefined();
  expect(screen.getByRole('navigation', { name: 'Main' })).toBeDefined();
  expect(report).toHaveBeenCalledTimes(1);
});

test('a route change clears the view notice', async () => {
  openViews();
  act(() => {
    location.hash = '#/sync';
  });
  expect(await screen.findByRole('heading', { level: 1, name: 'Linked Docs' })).toBeDefined();
  expect(screen.queryByText('This view could not be shown.')).toBeNull();
});

test('an error outside the views shows the app notice', () => {
  render(
    <LanguageProvider>
      <ErrorBoundary fallback={<ErrorNotice kind="app" />} onError={() => undefined}>
        <Boom />
      </ErrorBoundary>
    </LanguageProvider>,
  );
  expect(screen.getByText('Something went wrong.')).toBeDefined();
  expect(screen.getByRole('alert').className).toBe(insetColumn);
  expect(screen.getByRole('button', { name: 'Reload' })).toBeDefined();
});
