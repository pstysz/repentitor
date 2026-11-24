import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import { LanguageProvider } from '../i18n/LanguageProvider.tsx';
import type { ProfileData, ProfilePort } from '../profile/port.ts';
import { signedIn } from '../test-auth.ts';
import { fakeProfile, presentProfile } from '../test-profile.ts';

let port: ProfilePort;

beforeEach(() => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US']);
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US');
});

afterEach(() => {
  vi.restoreAllMocks();
});

function open(data: ProfileData = presentProfile): void {
  history.replaceState(null, '', '#/profile');
  port = fakeProfile({ status: 'present', data });
  render(
    <LanguageProvider>
      <App auth={signedIn} profile={port} />
    </LanguageProvider>,
  );
}

function save(): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>('button', { name: 'Save changes' });
}

function choose(label: string, value: string): void {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

test('the form shows the stored profile', () => {
  open();
  expect(screen.getByRole('heading', { name: 'Profile' })).toBeDefined();
  expect(screen.getByLabelText<HTMLInputElement>('Display name').value).toBe('Ada');
  expect(screen.getByLabelText<HTMLSelectElement>('Native language').value).toBe('pl');
  expect(screen.getByLabelText<HTMLSelectElement>('CEFR level').value).toBe('B1');
  expect(screen.getByLabelText<HTMLInputElement>('Interests').value).toBe('travel');
  expect(screen.getByLabelText<HTMLSelectElement>('UI language').value).toBe('en');
  expect(screen.queryByRole('checkbox')).toBeNull();
});

test('save sends only the changed fields', async () => {
  open();
  choose('CEFR level', 'B2');
  await act(async () => fireEvent.click(save()));
  expect(port.updateProfile).toHaveBeenCalledExactlyOnceWith('learner-1', { level: 'B2' });
  expect(port.setUiLanguage).not.toHaveBeenCalled();
});

test('a UI language other than the browser one is stored', async () => {
  open();
  choose('UI language', 'pl');
  await act(async () => fireEvent.click(save()));
  expect(port.setUiLanguage).toHaveBeenCalledExactlyOnceWith('learner-1', 'pl');
  expect(port.updateProfile).not.toHaveBeenCalled();
});

test('a UI language back to the browser one deletes the field', async () => {
  open({ ...presentProfile, uiLanguage: 'pl' });
  fireEvent.change(screen.getByLabelText('Język interfejsu'), { target: { value: 'en' } });
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Zapisz zmiany' })));
  expect(port.setUiLanguage).toHaveBeenCalledExactlyOnceWith('learner-1', null);
});

test('a stored native language outside the list stays selected', async () => {
  open({ ...presentProfile, nativeLanguage: 'gsw' });
  expect(screen.getByLabelText<HTMLSelectElement>('Native language').value).toBe('gsw');
  choose('CEFR level', 'B2');
  await act(async () => fireEvent.click(save()));
  expect(port.updateProfile).toHaveBeenCalledExactlyOnceWith('learner-1', { level: 'B2' });
});

test('Save stays disabled with no change or a blank name', () => {
  open();
  expect(save().disabled).toBe(true);
  choose('CEFR level', 'B2');
  expect(save().disabled).toBe(false);
  choose('Display name', '   ');
  expect(save().disabled).toBe(true);
});

test('a save shows the saved toast', async () => {
  open();
  choose('CEFR level', 'B2');
  await act(async () => fireEvent.click(save()));
  expect(await screen.findByText('Changes saved.')).toBeDefined();
});

test('a rejected save shows the error toast', async () => {
  open();
  vi.mocked(port.updateProfile).mockRejectedValue(new Error('denied'));
  choose('CEFR level', 'B2');
  await act(async () => fireEvent.click(save()));
  expect(await screen.findByText('Your changes were not saved. Try again.')).toBeDefined();
});

test('the native language names follow the page language', () => {
  open({ ...presentProfile, uiLanguage: 'pl' });
  const select = screen.getByLabelText<HTMLSelectElement>('Język ojczysty');
  expect(select.selectedOptions[0]?.text).toBe('polski');
});
