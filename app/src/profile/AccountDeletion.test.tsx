import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { FunctionsError } from 'firebase/functions';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import type { AuthPort } from '../auth/auth.tsx';
import { LanguageProvider } from '../i18n/LanguageProvider.tsx';
import type { LearnerPort } from '../learner/port.ts';
import type { ModelPort } from '../model/ModelCalls.tsx';
import { reloadTab } from '../offline/sign-out.ts';
import type { Push } from '../push/register.ts';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { liveProfile, presentData } from '../test-profile.ts';
import type { ProfileState } from './port.ts';

vi.mock('../offline/sign-out.ts', async (original) => ({
  ...(await original<typeof import('../offline/sign-out.ts')>()),
  reloadTab: vi.fn(),
}));

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void; reject: (error: unknown) => void };

function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

let auth: AuthPort;
let learner: LearnerPort;
let request: ReturnType<typeof vi.fn<(data: unknown) => Promise<{ data: unknown }>>>;
let model: ModelPort;
let emit: (next: ProfileState) => void;

beforeEach(() => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US']);
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US');
  auth = { ...signedIn, reauthenticate: vi.fn(async () => undefined), signOut: vi.fn(async () => undefined) };
  learner = fakeLearner({ status: 'loading' });
  request = vi.fn(async () => ({ data: {} }));
  model = { callable: vi.fn(() => request) };
  vi.mocked(reloadTab).mockReset();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

function mount(push?: Push): void {
  history.replaceState(null, '', '#/profile');
  const profile = liveProfile({ status: 'present', data: { ...presentData, uiLanguage: 'en' } });
  emit = profile.emit;
  render(
    <LanguageProvider>
      <App learner={learner} auth={auth} push={push} model={model} profile={profile.port} />
    </LanguageProvider>,
  );
}

function openDialog(): HTMLElement {
  fireEvent.click(screen.getByRole('button', { name: /^Delete account/ }));
  return screen.getByRole('alertdialog', { name: 'Delete your account?' });
}

const button = (name: string): HTMLButtonElement => screen.getByRole<HTMLButtonElement>('button', { name });

async function confirm(): Promise<void> {
  fireEvent.click(button('Delete account'));
  await act(async () => fireEvent.click(button('Confirm')));
}

const title = (): HTMLElement => within(screen.getByRole('alertdialog')).getByRole('heading');

test('the dialog shows the text, the export link and Keep my account above Delete account', async () => {
  mount();
  const dialog = openDialog();
  expect(dialog.textContent).toContain('This removes your account, lessons, progress, own words and reports. Your Google Docs are not changed.');
  expect(dialog.textContent).toContain('This cannot be undone. Export your data first if you want a copy.');
  expect(within(dialog).getByRole('button', { name: 'Export my data' }).querySelector('svg')).not.toBeNull();
  const keep = button('Keep my account');
  const remove = within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Delete account' });
  expect(keep.compareDocumentPosition(remove) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(remove.disabled).toBe(false);
  await vi.waitFor(() => expect(document.activeElement).toBe(title()));
});

test('Keep my account closes the dialog and calls nothing', async () => {
  mount();
  openDialog();
  fireEvent.click(button('Keep my account'));
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(auth.reauthenticate).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
});

test('Export my data closes the dialog and opens the export view', async () => {
  mount();
  openDialog();
  await act(async () => fireEvent.click(button('Export my data')));
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(location.hash).toBe('#/export');
  expect(screen.getByRole('heading', { level: 1 }).textContent).not.toBe('Profile');
});

test('Delete turns into Confirm in place with the meta line', async () => {
  mount();
  const dialog = openDialog();
  const remove = within(dialog).getByRole('button', { name: 'Delete account' });
  remove.focus();
  fireEvent.click(remove);
  expect(within(dialog).queryByRole('button', { name: 'Delete account' })).toBeNull();
  expect(button('Confirm')).toBe(remove);
  expect(document.activeElement).toBe(remove);
  expect(dialog.textContent).toContain(
    'Google asks you to sign in once more. Deleting removes your account and all its data. Keep my account leaves this step.',
  );
  expect(auth.reauthenticate).not.toHaveBeenCalled();
});

test('Confirm runs the sign-in step before the callable', async () => {
  const signIn = deferred<void>();
  vi.mocked(auth.reauthenticate).mockReturnValue(signIn.promise);
  mount();
  openDialog();
  await confirm();
  expect(auth.reauthenticate).toHaveBeenCalledOnce();
  expect(request).not.toHaveBeenCalled();
  await act(async () => signIn.resolve());
  expect(model.callable).toHaveBeenCalledWith('deleteAccount', 70_000);
  expect(request).toHaveBeenCalledExactlyOnceWith({});
  const signedInAt = vi.mocked(auth.reauthenticate).mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY;
  expect(signedInAt).toBeLessThan(request.mock.invocationCallOrder[0] ?? 0);
});

test('the sign-in step waits for Google with a plain Cancel', async () => {
  vi.mocked(auth.reauthenticate).mockReturnValue(new Promise(() => undefined));
  mount();
  openDialog();
  await confirm();
  const dialog = screen.getByRole('alertdialog', { name: 'Sign in to confirm' });
  expect(dialog.textContent).toContain('Waiting for Google…');
  expect(dialog.textContent).toContain('Finish signing in with Google in the window that opened. Nothing is deleted until you do.');
  expect(
    within(dialog)
      .getAllByRole('button')
      .map((action) => action.textContent),
  ).toEqual(['Cancel']);
  await vi.waitFor(() => expect(document.activeElement).toBe(title()));
});

test('Cancel during the sign-in step closes the dialog and a late sign-in deletes nothing', async () => {
  const signIn = deferred<void>();
  vi.mocked(auth.reauthenticate).mockReturnValue(signIn.promise);
  mount();
  openDialog();
  await confirm();
  fireEvent.click(button('Cancel'));
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  await act(async () => signIn.resolve());
  expect(request).not.toHaveBeenCalled();
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

test('offline disables Delete with the reason and keeps Keep my account', () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  mount();
  const dialog = openDialog();
  const line = within(dialog).getByText('Deleting needs a connection.');
  const remove = within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Delete account' });
  expect(remove.disabled).toBe(true);
  expect(remove.getAttribute('aria-describedby')).toBe(line.id);
  expect(button('Keep my account').disabled).toBe(false);
  fireEvent.click(remove);
  expect(within(dialog).queryByRole('button', { name: 'Confirm' })).toBeNull();
});

test('going offline at Confirm disables Confirm with the reason', async () => {
  mount();
  const dialog = openDialog();
  fireEvent.click(button('Delete account'));
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await act(async () => window.dispatchEvent(new Event('offline')));
  expect(within(dialog).getByText('Deleting needs a connection.')).toBeTruthy();
  expect(button('Confirm').disabled).toBe(true);
});

test('without a callable port Delete stays disabled', () => {
  history.replaceState(null, '', '#/profile');
  const profile = liveProfile({ status: 'present', data: { ...presentData, uiLanguage: 'en' } });
  render(
    <LanguageProvider>
      <App learner={learner} auth={auth} profile={profile.port} />
    </LanguageProvider>,
  );
  const dialog = openDialog();
  expect(within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Delete account' }).disabled).toBe(true);
});

test('a failed sign-in returns to the first step with the failed line', async () => {
  vi.mocked(auth.reauthenticate).mockRejectedValue(new Error('auth/popup-closed-by-user'));
  mount();
  openDialog();
  await confirm();
  const dialog = screen.getByRole('alertdialog', { name: 'Delete your account?' });
  expect(within(dialog).getByRole('alert').textContent).toBe('Sign-in did not finish. Nothing was deleted.');
  expect(within(dialog).getByRole('button', { name: 'Delete account' })).toBeTruthy();
  expect(request).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(document.activeElement).toBe(title()));
});

test('a refusal for an old sign-in returns to the first step with the failed line', async () => {
  request.mockRejectedValue(new FunctionsError('failed-precondition', 'RECENT_SIGN_IN'));
  mount();
  openDialog();
  await confirm();
  const dialog = screen.getByRole('alertdialog', { name: 'Delete your account?' });
  expect(within(dialog).getByRole('alert').textContent).toBe('Sign-in did not finish. Nothing was deleted.');
  expect(auth.signOut).not.toHaveBeenCalled();
});

test.each(['unauthenticated', 'invalid-argument', 'permission-denied'] as const)(
  'a %s refusal returns to the first step with the failed line',
  async (code) => {
    request.mockRejectedValue(new FunctionsError(code, code));
    mount();
    openDialog();
    await confirm();
    const dialog = screen.getByRole('alertdialog', { name: 'Delete your account?' });
    expect(within(dialog).getByRole('alert').textContent).toBe('Sign-in did not finish. Nothing was deleted.');
    expect(screen.queryByRole('alertdialog', { name: 'Delete did not finish' })).toBeNull();
  },
);

test('the dialog description holds the text and the warning', () => {
  mount();
  const dialog = openDialog();
  const ids = (dialog.getAttribute('aria-describedby') ?? '').split(' ');
  const description = ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
  expect(description).toContain('This removes your account, lessons, progress, own words and reports.');
  expect(description).toContain('This cannot be undone. Export your data first if you want a copy.');
});

test('the Confirm button is described by the confirm note', () => {
  mount();
  const dialog = openDialog();
  fireEvent.click(button('Delete account'));
  const note = within(dialog).getByText(/^Google asks you to sign in once more/);
  expect(note.id).not.toBe('');
  expect(button('Confirm').getAttribute('aria-describedby')).toBe(note.id);
});

test('offline Confirm is described by the confirm note and the offline reason', async () => {
  mount();
  const dialog = openDialog();
  fireEvent.click(button('Delete account'));
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await act(async () => window.dispatchEvent(new Event('offline')));
  const note = within(dialog).getByText(/^Google asks you to sign in once more/);
  const line = within(dialog).getByText('Deleting needs a connection.');
  expect(button('Confirm').getAttribute('aria-describedby')?.split(' ')).toEqual([note.id, line.id]);
});

test('the call shows the deleting step with no actions', async () => {
  request.mockReturnValue(new Promise(() => undefined));
  mount();
  openDialog();
  await confirm();
  const dialog = screen.getByRole('alertdialog', { name: 'Deleting your account' });
  expect(dialog.textContent).toContain('Deleting your data…');
  expect(dialog.textContent).toContain('This takes a few seconds. You will be signed out when it ends.');
  expect(within(dialog).queryAllByRole('button')).toEqual([]);
  await vi.waitFor(() => expect(document.activeElement).toBe(title()));
});

test('Escape does nothing while deleting', async () => {
  request.mockReturnValue(new Promise(() => undefined));
  mount();
  openDialog();
  await confirm();
  fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
  await act(async () => undefined);
  expect(screen.getByRole('alertdialog', { name: 'Deleting your account' })).toBeTruthy();
});

test('the deleting step stays when the profile turns absent during the call', async () => {
  const call = deferred<{ data: unknown }>();
  request.mockReturnValue(call.promise);
  mount();
  openDialog();
  await confirm();
  await act(async () => emit({ status: 'absent' }));
  expect(screen.queryByRole('heading', { name: 'Profile' })).toBeNull();
  expect(screen.getByRole('alertdialog', { name: 'Deleting your account' })).toBeTruthy();
  await act(async () => call.resolve({ data: {} }));
  expect(auth.signOut).toHaveBeenCalledOnce();
});

test('another error shows Delete did not finish with only Sign out', async () => {
  request.mockRejectedValue(new FunctionsError('internal', 'internal'));
  mount();
  openDialog();
  await confirm();
  const dialog = screen.getByRole('alertdialog', { name: 'Delete did not finish' });
  expect(dialog.textContent).toContain('Deleting did not finish. Your account is locked. We were told and will finish it.');
  expect(
    within(dialog)
      .getAllByRole('button')
      .map((action) => action.textContent),
  ).toEqual(['Sign out']);
  await vi.waitFor(() => expect(document.activeElement).toBe(title()));
  fireEvent.keyDown(dialog, { key: 'Escape' });
  await act(async () => undefined);
  expect(screen.getByRole('alertdialog', { name: 'Delete did not finish' })).toBeTruthy();
  expect(auth.signOut).not.toHaveBeenCalled();
});

test('Sign out after a failed delete leaves the account', async () => {
  request.mockRejectedValue(new FunctionsError('internal', 'internal'));
  mount();
  openDialog();
  await confirm();
  await act(async () => fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Sign out' })));
  expect(learner.close).toHaveBeenCalledOnce();
  expect(auth.signOut).toHaveBeenCalledOnce();
});

function fakePush(): Push {
  return { enable: vi.fn(async () => undefined), forget: vi.fn(async () => undefined), restore: vi.fn(), release: vi.fn(async () => undefined) };
}

test('a successful delete signs out without the pending writes dialog', async () => {
  vi.mocked(learner.pendingWrites).mockReturnValue(new Promise(() => undefined));
  const push = fakePush();
  mount(push);
  openDialog();
  const pendingBefore = vi.mocked(learner.pendingWrites).mock.calls.length;
  await confirm();
  expect(request).toHaveBeenCalledOnce();
  expect(learner.close).toHaveBeenCalledOnce();
  expect(push.release).toHaveBeenCalledOnce();
  expect(auth.signOut).toHaveBeenCalledOnce();
  expect(vi.mocked(learner.pendingWrites).mock.calls.length).toBe(pendingBefore);
  expect(screen.queryByRole('alertdialog', { name: 'Answers not uploaded' })).toBeNull();
  const closedAt = vi.mocked(learner.close).mock.invocationCallOrder[0] ?? 0;
  expect(closedAt).toBeGreaterThan(request.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY);
});

test('a failed sign-out after the delete reloads the tab', async () => {
  vi.mocked(auth.signOut).mockRejectedValue(new Error('network'));
  mount();
  openDialog();
  await confirm();
  expect(reloadTab).toHaveBeenCalledOnce();
});
