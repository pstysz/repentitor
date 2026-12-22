import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import type { AuthPort } from '../auth/auth.tsx';
import { LanguageProvider } from '../i18n/LanguageProvider.tsx';
import type { LearnerPort } from '../learner/port.ts';
import type { Push } from '../push/register.ts';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';
import { reloadTab } from './sign-out.ts';
import { UNSYNCED_KEY } from './unsynced.ts';

vi.mock('./sign-out.ts', async (original) => ({
  ...(await original<typeof import('./sign-out.ts')>()),
  reloadTab: vi.fn(),
}));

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

function mount(push?: Push): void {
  history.replaceState(null, '', '#/profile');
  render(
    <LanguageProvider>
      <App learner={learner} auth={auth} push={push} profile={fakeProfile({ status: 'present', data: { ...presentData, uiLanguage: 'en' } })} />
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
  expect(signOutButton().getAttribute('aria-disabled')).toBeNull();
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

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve = (): void => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test('the sign-out goes on when uploads finish under the warning', async () => {
  const pending = deferred();
  vi.mocked(learner.pendingWrites).mockReturnValue(pending.promise);
  localStorage.setItem(UNSYNCED_KEY, '3');
  mount();
  await clickAndWait();
  await screen.findByRole('alertdialog');
  expect(auth.signOut).not.toHaveBeenCalled();
  await act(async () => pending.resolve());
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(learner.close).toHaveBeenCalledOnce();
  expect(auth.signOut).toHaveBeenCalledOnce();
});

test('a resolve after Stay does nothing', async () => {
  const pending = deferred();
  vi.mocked(learner.pendingWrites).mockReturnValue(pending.promise);
  localStorage.setItem(UNSYNCED_KEY, '3');
  mount();
  await clickAndWait();
  await screen.findByRole('alertdialog');
  fireEvent.click(screen.getByRole('button', { name: 'Stay' }));
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  await act(async () => pending.resolve());
  expect(auth.signOut).not.toHaveBeenCalled();
  expect(learner.close).not.toHaveBeenCalled();
});

test('a resolve during Sign out anyway signs out once', async () => {
  const pending = deferred();
  const closing = deferred();
  vi.mocked(learner.pendingWrites).mockReturnValue(pending.promise);
  vi.mocked(learner.close).mockReturnValue(closing.promise);
  localStorage.setItem(UNSYNCED_KEY, '3');
  mount();
  await clickAndWait();
  await screen.findByRole('alertdialog');
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Sign out anyway' })));
  await act(async () => pending.resolve());
  await act(async () => closing.resolve());
  await vi.waitFor(() => expect(auth.signOut).toHaveBeenCalledOnce());
  expect(learner.close).toHaveBeenCalledOnce();
});

function goToTraining(): void {
  history.replaceState(null, '', '#/training');
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

test('leaving Profile with the warning open cancels the sign-out', async () => {
  const pending = deferred();
  vi.mocked(learner.pendingWrites).mockReturnValue(pending.promise);
  localStorage.setItem(UNSYNCED_KEY, '3');
  mount();
  await clickAndWait();
  await screen.findByRole('alertdialog');
  await act(async () => goToTraining());
  expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
  await act(async () => pending.resolve());
  expect(learner.close).not.toHaveBeenCalled();
  expect(auth.signOut).not.toHaveBeenCalled();
});

test('leaving Profile during the wait cancels the sign-out', async () => {
  const pending = deferred();
  vi.mocked(learner.pendingWrites).mockReturnValue(pending.promise);
  localStorage.setItem(UNSYNCED_KEY, '3');
  mount();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  await act(async () => fireEvent.click(signOutButton()));
  await act(async () => goToTraining());
  expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
  await act(async () => pending.resolve());
  expect(learner.close).not.toHaveBeenCalled();
  expect(auth.signOut).not.toHaveBeenCalled();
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
  expect(signOutButton().getAttribute('aria-disabled')).toBe('true');
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
});

test('Sign out keeps focus and ignores presses while it waits, and keeps focus after Stay', async () => {
  pendWrites('3');
  mount();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const button = signOutButton() as HTMLButtonElement;
  button.focus();
  const before = vi.mocked(learner.pendingWrites).mock.calls.length;
  await act(async () => fireEvent.click(button));
  expect(button.disabled).toBe(false);
  expect(button.getAttribute('aria-disabled')).toBe('true');
  expect(document.activeElement).toBe(button);
  await act(async () => fireEvent.click(button));
  expect(vi.mocked(learner.pendingWrites).mock.calls.length - before).toBe(1);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
  vi.useRealTimers();
  fireEvent.click(await screen.findByRole('button', { name: 'Stay' }));
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  await vi.waitFor(() => expect(document.activeElement).toBe(button));
  expect(button.getAttribute('aria-disabled')).toBeNull();
});

test('Escape acts as Stay', async () => {
  pendWrites('3');
  mount();
  await clickAndWait();
  await screen.findByRole('alertdialog');
  fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(auth.signOut).not.toHaveBeenCalled();
  expect(signOutButton().getAttribute('aria-disabled')).toBeNull();
});

test('a failed sign-out reloads the tab', async () => {
  vi.mocked(auth.signOut).mockRejectedValue(new Error('network'));
  mount();
  await act(async () => fireEvent.click(signOutButton()));
  expect(reloadTab).toHaveBeenCalledOnce();
});

function fakePush(forget: () => Promise<void> = async () => undefined): Push {
  return { enable: vi.fn(async () => undefined), forget: vi.fn(forget), restore: vi.fn(), release: vi.fn(async () => undefined) };
}

test('Stay restores the push id', async () => {
  pendWrites('3');
  const push = fakePush();
  mount(push);
  await clickAndWait();
  await screen.findByRole('alertdialog');
  fireEvent.click(screen.getByRole('button', { name: 'Stay' }));
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  cleanup();
  expect(push.restore).toHaveBeenCalledExactlyOnceWith('learner-1');
});

test('Escape restores the push id', async () => {
  pendWrites('3');
  const push = fakePush();
  mount(push);
  await clickAndWait();
  await screen.findByRole('alertdialog');
  fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  cleanup();
  expect(push.restore).toHaveBeenCalledExactlyOnceWith('learner-1');
});

test('leaving Profile during the wait restores the push id once', async () => {
  const pending = deferred();
  vi.mocked(learner.pendingWrites).mockReturnValue(pending.promise);
  const push = fakePush();
  mount(push);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  await act(async () => fireEvent.click(signOutButton()));
  await act(async () => goToTraining());
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
  await act(async () => pending.resolve());
  expect(push.restore).toHaveBeenCalledExactlyOnceWith('learner-1');
});

test('leaving Profile with the warning open restores the push id once', async () => {
  const pending = deferred();
  vi.mocked(learner.pendingWrites).mockReturnValue(pending.promise);
  const push = fakePush();
  mount(push);
  await clickAndWait();
  await screen.findByRole('alertdialog');
  await act(async () => goToTraining());
  await act(async () => pending.resolve());
  expect(push.restore).toHaveBeenCalledExactlyOnceWith('learner-1');
});

test('Sign out anyway does not restore the push id', async () => {
  pendWrites('3');
  const push = fakePush();
  mount(push);
  await clickAndWait();
  await screen.findByRole('alertdialog');
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Sign out anyway' })));
  expect(auth.signOut).toHaveBeenCalledOnce();
  cleanup();
  expect(push.restore).not.toHaveBeenCalled();
});

test('a settled sign-out does not restore the push id', async () => {
  const push = fakePush();
  mount(push);
  await act(async () => fireEvent.click(signOutButton()));
  expect(auth.signOut).toHaveBeenCalledOnce();
  cleanup();
  expect(push.restore).not.toHaveBeenCalled();
});

test('sign-out forgets the push id before the pending-writes wait', async () => {
  pendWrites('3');
  const push = fakePush();
  mount(push);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  await act(async () => fireEvent.click(signOutButton()));
  expect(push.forget).toHaveBeenCalledExactlyOnceWith('learner-1');
  const forgotAt = vi.mocked(push.forget).mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY;
  expect(forgotAt).toBeLessThan(vi.mocked(learner.pendingWrites).mock.invocationCallOrder.at(-1) ?? 0);
  expect(auth.signOut).not.toHaveBeenCalled();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
});

test('sign-out releases the push registration', async () => {
  const push = fakePush();
  mount(push);
  await act(async () => fireEvent.click(signOutButton()));
  expect(push.release).toHaveBeenCalledOnce();
  expect(auth.signOut).toHaveBeenCalledOnce();
});

test('a failed forget still signs out', async () => {
  const push = fakePush(() => Promise.reject(new Error('offline')));
  mount(push);
  await act(async () => fireEvent.click(signOutButton()));
  expect(push.forget).toHaveBeenCalledOnce();
  expect(auth.signOut).toHaveBeenCalledOnce();
});

test('the sync note sits above Sign out', () => {
  pendWrites('3');
  mount();
  const note = screen.getByText('3 answers not uploaded yet');
  expect(note.compareDocumentPosition(signOutButton()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});
