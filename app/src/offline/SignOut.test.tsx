import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import type { AuthPort } from '../auth/auth.tsx';
import { LanguageProvider } from '../i18n/LanguageProvider.tsx';
import type { LearnerPort } from '../learner/port.ts';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';
import { UNSYNCED_KEY } from './unsynced.ts';

let auth: AuthPort;
let learner: LearnerPort;

beforeEach(() => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US']);
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US');
  auth = { ...signedIn, signOut: vi.fn(async () => undefined) };
  learner = fakeLearner({ status: 'loading' });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
});

function mount(): void {
  history.replaceState(null, '', '#/profile');
  render(
    <LanguageProvider>
      <App learner={learner} auth={auth} profile={fakeProfile({ status: 'present', data: { ...presentData, uiLanguage: 'en' } })} />
    </LanguageProvider>,
  );
}

function pendWrites(count: string | null): void {
  vi.mocked(learner.pendingWrites).mockReturnValue(new Promise(() => undefined));
  if (count !== null) localStorage.setItem(UNSYNCED_KEY, count);
}

function signOutButton(): HTMLElement {
  return screen.getByRole('button', { name: 'Sign out' });
}

async function clickAndWait(): Promise<void> {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  fireEvent.click(signOutButton());
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
  vi.useRealTimers();
}

test('signs out at once when writes settle', async () => {
  mount();
  await act(async () => fireEvent.click(signOutButton()));
  expect(learner.close).toHaveBeenCalledOnce();
  expect(auth.signOut).toHaveBeenCalledOnce();
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

test('opens the warning after 2 s with pending writes', async () => {
  pendWrites('3');
  mount();
  await clickAndWait();
  const dialog = await screen.findByRole('alertdialog', { name: 'Answers not uploaded' });
  expect(dialog.textContent).toContain('3 answers are not uploaded yet. Signing out now deletes them.');
  await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Stay' })));
  expect(auth.signOut).not.toHaveBeenCalled();
});

test('Stay closes the dialog and signs nothing out', async () => {
  pendWrites('3');
  mount();
  await clickAndWait();
  await screen.findByRole('alertdialog');
  fireEvent.click(screen.getByRole('button', { name: 'Stay' }));
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(auth.signOut).not.toHaveBeenCalled();
  expect(learner.close).not.toHaveBeenCalled();
  expect((signOutButton() as HTMLButtonElement).disabled).toBe(false);
});

test('Sign out anyway signs out', async () => {
  pendWrites('3');
  mount();
  await clickAndWait();
  await screen.findByRole('alertdialog');
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Sign out anyway' })));
  expect(learner.close).toHaveBeenCalledOnce();
  expect(auth.signOut).toHaveBeenCalledOnce();
});

test('a zero count shows the generic text', async () => {
  pendWrites(null);
  mount();
  await clickAndWait();
  const dialog = await screen.findByRole('alertdialog');
  expect(dialog.textContent).toContain('Some changes are not uploaded yet. Signing out now deletes them.');
});

test('a second click does nothing while busy', async () => {
  pendWrites('3');
  mount();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const before = vi.mocked(learner.pendingWrites).mock.calls.length;
  await act(async () => fireEvent.click(signOutButton()));
  await act(async () => fireEvent.click(signOutButton()));
  expect(vi.mocked(learner.pendingWrites).mock.calls.length - before).toBe(1);
  expect((signOutButton() as HTMLButtonElement).disabled).toBe(true);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
});

test('Escape acts as Stay', async () => {
  pendWrites('3');
  mount();
  await clickAndWait();
  await screen.findByRole('alertdialog');
  fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(auth.signOut).not.toHaveBeenCalled();
  expect((signOutButton() as HTMLButtonElement).disabled).toBe(false);
});

test('a retry after a failed sign-out opens the warning', async () => {
  vi.mocked(auth.signOut).mockRejectedValue(new Error('network'));
  mount();
  await act(async () => fireEvent.click(signOutButton()));
  await screen.findByText('Sign-out failed. Try again.');
  vi.mocked(learner.pendingWrites).mockImplementation(() => {
    throw new Error('The client has already been terminated.');
  });
  await act(async () => fireEvent.click(signOutButton()));
  expect(await screen.findByRole('alertdialog', { name: 'Answers not uploaded' })).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'Stay' }));
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect((signOutButton() as HTMLButtonElement).disabled).toBe(false);
});

test('a failed sign-out shows the error toast', async () => {
  vi.mocked(auth.signOut).mockRejectedValue(new Error('network'));
  mount();
  await act(async () => fireEvent.click(signOutButton()));
  expect(await screen.findByText('Sign-out failed. Try again.')).toBeDefined();
  expect((signOutButton() as HTMLButtonElement).disabled).toBe(false);
});

test('the sync note sits above Sign out', () => {
  pendWrites('3');
  mount();
  const note = screen.getByText('3 answers not uploaded yet');
  expect(note.compareDocumentPosition(signOutButton()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});
