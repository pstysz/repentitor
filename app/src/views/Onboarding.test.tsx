import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import type { ProfilePort } from '../profile/port.ts';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile } from '../test-profile.ts';

let port: ProfilePort;

beforeEach(() => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US']);
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US');
  const resolved = Intl.DateTimeFormat().resolvedOptions();
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ ...resolved, timeZone: 'Europe/Berlin' });
  port = fakeProfile({ status: 'absent' });
  render(<App learner={fakeLearner({ status: 'loading' })} auth={signedIn} profile={port} />);
});

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, 'storage');
});

function start(): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>('button', { name: 'Start' });
}

function choose(label: string, value: string): void {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function fillForm(): void {
  choose('CEFR level', 'B1');
  fireEvent.change(screen.getByLabelText('Interests'), { target: { value: 'travel, music' } });
  fireEvent.click(screen.getByRole('checkbox', { name: 'I am 16 or older.' }));
}

test('the age box is required', () => {
  expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'I am 16 or older.' }).required).toBe(true);
});

test('Start stays disabled until the age box is checked', () => {
  choose('CEFR level', 'B1');
  expect(start().disabled).toBe(true);
  fireEvent.click(screen.getByRole('checkbox', { name: 'I am 16 or older.' }));
  expect(start().disabled).toBe(false);
});

test('Start stays disabled without a level or a name', () => {
  fireEvent.click(screen.getByRole('checkbox', { name: 'I am 16 or older.' }));
  expect(start().disabled).toBe(true);
  choose('CEFR level', 'B1');
  choose('Display name', '   ');
  expect(start().disabled).toBe(true);
});

test('the display name starts as the first word of the Google name', () => {
  expect(screen.getByLabelText<HTMLInputElement>('Display name').value).toBe('Ada');
});

test('the native language starts as the browser language', () => {
  expect(screen.getByLabelText<HTMLSelectElement>('Native language').value).toBe('en');
});

test('the UI language lists each catalog language in its own language', () => {
  const select = screen.getByLabelText<HTMLSelectElement>('UI language');
  expect([...select.options].map((option) => option.text)).toEqual(['English', 'Polski']);
  expect(select.value).toBe('en');
});

test('submit sends the onboarding batch', async () => {
  fillForm();
  choose('UI language', 'en');
  await act(async () => fireEvent.click(start()));
  expect(port.onboard).toHaveBeenCalledOnce();
  const [uid, account, learner] = vi.mocked(port.onboard).mock.calls[0] ?? [];
  expect(uid).toBe('learner-1');
  expect(account).not.toHaveProperty('uiLanguage');
  expect(account?.timezone).toBe('Europe/Berlin');
  expect(learner).toEqual({ displayName: 'Ada', nativeLanguage: 'en', level: 'B1', interests: ['travel', 'music'], openReports: 0, reportSeq: 0 });
});

test('a UI language other than the browser one is stored', async () => {
  fillForm();
  choose('UI language', 'pl');
  await act(async () => fireEvent.click(start()));
  expect(vi.mocked(port.onboard).mock.calls[0]?.[1].uiLanguage).toBe('pl');
});

test('a second click while saving sends nothing', () => {
  vi.mocked(port.onboard).mockReturnValue(new Promise(() => undefined));
  fillForm();
  fireEvent.click(start());
  fireEvent.click(start());
  expect(port.onboard).toHaveBeenCalledOnce();
  expect(start().disabled).toBe(true);
  expect(start().getAttribute('aria-busy')).toBe('true');
  expect(start().contains(screen.getByTestId('spinner'))).toBe(true);
});

test('a rejected save shows the error and enables Start again', async () => {
  vi.mocked(port.onboard).mockRejectedValue(new Error('denied'));
  fillForm();
  await act(async () => fireEvent.click(start()));
  expect(screen.getByRole('alert').textContent).toBe('Your profile was not saved. Try again.');
  expect(start().disabled).toBe(false);
});

function stubStorage(): ReturnType<typeof vi.fn> {
  const persist = vi.fn(() => Promise.resolve(true));
  Object.defineProperty(navigator, 'storage', {
    value: { persisted: vi.fn(() => Promise.resolve(false)), persist },
    configurable: true,
  });
  return persist;
}

test('a successful onboard requests persistent storage once', async () => {
  const persist = stubStorage();
  fillForm();
  await act(async () => fireEvent.click(start()));
  await waitFor(() => expect(persist).toHaveBeenCalledOnce());
});

test('a failed onboard does not request it', async () => {
  const persist = stubStorage();
  vi.mocked(port.onboard).mockRejectedValue(new Error('denied'));
  fillForm();
  await act(async () => fireEvent.click(start()));
  expect(persist).not.toHaveBeenCalled();
});
