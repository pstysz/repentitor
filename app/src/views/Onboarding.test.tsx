import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import { RECORD_CONSENT_TIMEOUT_MS } from '../consent/record-consent.ts';
import { LanguageProvider } from '../i18n/LanguageProvider.tsx';
import type { ModelPort } from '../model/ModelCalls.tsx';
import type { ProfilePort } from '../profile/port.ts';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, liveProfile, presentData } from '../test-profile.ts';

let port: ProfilePort;

beforeEach(() => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US']);
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US');
  const resolved = Intl.DateTimeFormat().resolvedOptions();
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ ...resolved, timeZone: 'Europe/Berlin' });
  port = fakeProfile({ status: 'absent' });
  render(<App learner={fakeLearner({ status: 'loading' })} auth={signedIn} profile={port} />);
});

const versions = { policyVersion: '2026-12-07', termsVersion: '2026-12-07' };

function remount(profile: ProfilePort, model?: ModelPort): void {
  cleanup();
  port = profile;
  render(
    <LanguageProvider>
      <App learner={fakeLearner({ status: 'loading' })} auth={signedIn} profile={profile} model={model} />
    </LanguageProvider>,
  );
}

function fakeModel(record: (data: unknown) => Promise<{ data: unknown }>): ModelPort {
  return { callable: vi.fn(() => record) };
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve = (): void => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

afterEach(() => {
  vi.restoreAllMocks();
});

function start(): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>('button', { name: 'Start' });
}

function off(): boolean {
  return start().getAttribute('aria-disabled') === 'true';
}

function choose(label: string, value: string): void {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function fillForm(): void {
  choose('CEFR level', 'B1');
  fireEvent.change(screen.getByLabelText('Interests'), { target: { value: 'travel, music' } });
  fireEvent.click(screen.getByRole('checkbox', { name: 'I am 16 or older.' }));
  fireEvent.click(consentBox());
}

function consentBox(): HTMLInputElement {
  return screen.getByRole<HTMLInputElement>('checkbox', { name: 'I accept the terms of service and I have read the privacy policy.' });
}

test('the age box is required', () => {
  expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'I am 16 or older.' }).required).toBe(true);
});

test('Start stays disabled until the age box is checked', () => {
  choose('CEFR level', 'B1');
  fireEvent.click(consentBox());
  expect(off()).toBe(true);
  fireEvent.click(screen.getByRole('checkbox', { name: 'I am 16 or older.' }));
  expect(off()).toBe(false);
});

test('Start stays disabled without a level or a name', () => {
  fireEvent.click(screen.getByRole('checkbox', { name: 'I am 16 or older.' }));
  fireEvent.click(consentBox());
  expect(off()).toBe(true);
  choose('CEFR level', 'B1');
  choose('Display name', '   ');
  expect(off()).toBe(true);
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

test('more interests than the cap show the field error and disable Start', async () => {
  fillForm();
  fireEvent.change(screen.getByLabelText('Interests'), { target: { value: Array.from({ length: 21 }, (_, index) => `item ${index}`).join(', ') } });
  expect(screen.getByText('Enter at most 20 interests.')).toBeDefined();
  expect(screen.getByLabelText('Interests').getAttribute('aria-invalid')).toBe('true');
  expect(off()).toBe(true);
  await act(async () => fireEvent.submit(start().closest('form') as HTMLFormElement));
  expect(port.onboard).not.toHaveBeenCalled();
});

test('an interest over the length cap shows the field error and disables Start', () => {
  fillForm();
  fireEvent.change(screen.getByLabelText('Interests'), { target: { value: 'x'.repeat(51) } });
  expect(screen.getByText('Each interest can have at most 50 characters.')).toBeDefined();
  expect(off()).toBe(true);
});

test('a UI language other than the browser one is stored', async () => {
  fillForm();
  choose('UI language', 'pl');
  await act(async () => fireEvent.click(start()));
  expect(vi.mocked(port.onboard).mock.calls[0]?.[1].uiLanguage).toBe('pl');
});

test('a second click while saving sends nothing and Start keeps the focus up to a rejected save', async () => {
  let fail: (reason: Error) => void = () => undefined;
  vi.mocked(port.onboard).mockReturnValue(new Promise((_resolve, reject) => (fail = reject)));
  fillForm();
  start().focus();
  fireEvent.click(start());
  fireEvent.click(start());
  expect(port.onboard).toHaveBeenCalledOnce();
  expect(start().disabled).toBe(false);
  expect(off()).toBe(true);
  expect(document.activeElement).toBe(start());
  expect(start().getAttribute('aria-busy')).toBe('true');
  expect(start().contains(screen.getByTestId('spinner'))).toBe(true);
  await act(async () => fail(new Error('denied')));
  expect(off()).toBe(false);
  expect(document.activeElement).toBe(start());
});

test('a rejected save shows the error and enables Start again', async () => {
  vi.mocked(port.onboard).mockRejectedValue(new Error('denied'));
  fillForm();
  await act(async () => fireEvent.click(start()));
  expect(screen.getByRole('alert').textContent).toBe('Your profile was not saved. Try again.');
  expect(off()).toBe(false);
});

test('a click on Start with a missing field saves nothing', () => {
  fillForm();
  choose('Display name', '   ');
  expect(start().disabled).toBe(false);
  expect(off()).toBe(true);
  expect(fireEvent.click(start())).toBe(false);
  expect(port.onboard).not.toHaveBeenCalled();
});

test('a held Enter does not press Start again', () => {
  expect(fireEvent.keyDown(start(), { key: 'Enter', repeat: true })).toBe(false);
  expect(fireEvent.keyDown(start(), { key: 'Tab', repeat: true })).toBe(true);
});

const blankName = 'A display name cannot be only spaces.';
const incomplete = 'To start, enter a display name, choose your native language and CEFR level, and select both checkboxes.';

function description(control: HTMLElement): string[] {
  const ids = control.getAttribute('aria-describedby')?.split(' ') ?? [];
  return ids.map((id) => document.getElementById(id)?.textContent ?? `no element ${id}`);
}

test('a name of only spaces shows an error on the field that also describes Start', () => {
  fillForm();
  choose('Display name', '   ');
  const input = screen.getByLabelText('Display name');
  expect(screen.getByText(blankName)).toBeDefined();
  expect(input.getAttribute('aria-invalid')).toBe('true');
  expect(description(input)).toEqual([blankName]);
  expect(description(start())).toEqual([blankName]);
  choose('Display name', 'Ada');
  expect(screen.queryByText(blankName)).toBeNull();
  expect(input.getAttribute('aria-invalid')).toBeNull();
  expect(input.getAttribute('aria-describedby')).toBeNull();
  expect(off()).toBe(false);
  expect(start().getAttribute('aria-describedby')).toBeNull();
});

test('an empty name shows no field error and Start says what is missing', () => {
  fillForm();
  choose('Display name', '');
  expect(screen.queryByText(blankName)).toBeNull();
  expect(screen.getByLabelText('Display name').getAttribute('aria-invalid')).toBeNull();
  expect(description(start())).toEqual([incomplete]);
});

test('Start says what is missing until the form is complete', () => {
  expect(description(start())).toEqual([incomplete]);
  choose('CEFR level', 'B1');
  fireEvent.click(consentBox());
  expect(description(start())).toEqual([incomplete]);
  fireEvent.click(screen.getByRole('checkbox', { name: 'I am 16 or older.' }));
  expect(off()).toBe(false);
  expect(start().getAttribute('aria-describedby')).toBeNull();
});

test('an interests error describes Start until it is fixed', () => {
  fillForm();
  fireEvent.change(screen.getByLabelText('Interests'), { target: { value: 'x'.repeat(51) } });
  expect(description(start())).toEqual(['Each interest can have at most 50 characters.']);
  fireEvent.change(screen.getByLabelText('Interests'), { target: { value: 'travel' } });
  expect(off()).toBe(false);
  expect(start().getAttribute('aria-describedby')).toBeNull();
});

test('a field error and a missing box both describe Start', () => {
  fillForm();
  fireEvent.change(screen.getByLabelText('Interests'), { target: { value: 'x'.repeat(51) } });
  fireEvent.click(consentBox());
  expect(description(start())).toEqual(['Each interest can have at most 50 characters.', incomplete]);
});

test('Start names every reason it is off', () => {
  choose('Display name', '   ');
  fireEvent.change(screen.getByLabelText('Interests'), { target: { value: 'x'.repeat(51) } });
  expect(description(start())).toEqual([blankName, 'Each interest can have at most 50 characters.', incomplete]);
});

test('the consent box is required', () => {
  expect(consentBox().required).toBe(true);
});

test('Start stays disabled until the consent box is checked', () => {
  choose('CEFR level', 'B1');
  fireEvent.click(screen.getByRole('checkbox', { name: 'I am 16 or older.' }));
  expect(off()).toBe(true);
  fireEvent.click(consentBox());
  expect(off()).toBe(false);
});

function consentLinks(box: HTMLElement): { text: string | null; href: string | null }[] {
  const label = box.closest('label');
  if (label === null) throw new Error('the consent box has no label');
  return within(label)
    .getAllByRole('link')
    .map((link) => ({ text: link.textContent, href: link.getAttribute('href') }));
}

test('the consent label links the English terms and privacy pages in a new tab', () => {
  expect(consentLinks(consentBox())).toEqual([
    { text: 'terms of service (opens in a new tab)', href: '/terms/' },
    { text: 'privacy policy (opens in a new tab)', href: '/privacy/' },
  ]);
  for (const link of screen.getAllByRole('link')) {
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  }
});

test('a Polish browser links the Polish terms and privacy pages', () => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['pl']);
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('pl');
  remount(fakeProfile({ status: 'absent' }));
  expect(consentLinks(screen.getByRole('checkbox', { name: 'Akceptuję regulamin i potwierdzam zapoznanie się z polityką prywatności.' }))).toEqual([
    { text: 'regulamin (otwiera się w nowej karcie)', href: '/terms/pl/' },
    { text: 'polityką prywatności (otwiera się w nowej karcie)', href: '/privacy/pl/' },
  ]);
});

test('Start records the consent to the current versions after the onboarding batch commits', async () => {
  const record = vi.fn(async () => ({ data: null }));
  const model = fakeModel(record);
  const onboarded = deferred();
  const profile = fakeProfile({ status: 'absent' });
  vi.mocked(profile.onboard).mockReturnValue(onboarded.promise);
  vi.mocked(profile.legalVersions).mockResolvedValue(versions);
  remount(profile, model);
  fillForm();
  await act(async () => fireEvent.click(start()));
  expect(profile.legalVersions).not.toHaveBeenCalled();
  expect(record).not.toHaveBeenCalled();
  await act(async () => onboarded.resolve());
  expect(model.callable).toHaveBeenCalledWith('recordConsent', RECORD_CONSENT_TIMEOUT_MS);
  expect(RECORD_CONSENT_TIMEOUT_MS).toBe(20_000);
  expect(record).toHaveBeenCalledExactlyOnceWith(versions);
});

test('the consent is recorded when the profile appears before the batch resolves', async () => {
  const record = vi.fn(async () => ({ data: null }));
  const onboarded = deferred();
  const { port: profile, emit } = liveProfile({ status: 'absent' });
  vi.mocked(profile.onboard).mockReturnValue(onboarded.promise);
  vi.mocked(profile.legalVersions).mockResolvedValue(versions);
  remount(profile, fakeModel(record));
  fillForm();
  await act(async () => fireEvent.click(start()));
  act(() => emit({ status: 'present', data: presentData }));
  expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
  await act(async () => onboarded.resolve());
  expect(record).toHaveBeenCalledExactlyOnceWith(versions);
});

test('without legal versions Start records no consent', async () => {
  const record = vi.fn(async () => ({ data: null }));
  remount(fakeProfile({ status: 'absent' }), fakeModel(record));
  fillForm();
  await act(async () => fireEvent.click(start()));
  expect(port.onboard).toHaveBeenCalledOnce();
  expect(port.legalVersions).toHaveBeenCalledOnce();
  expect(record).not.toHaveBeenCalled();
});

test('a failed versions read shows no error', async () => {
  const record = vi.fn(async () => ({ data: null }));
  const profile = fakeProfile({ status: 'absent' });
  vi.mocked(profile.legalVersions).mockRejectedValue(new Error('unavailable'));
  remount(profile, fakeModel(record));
  fillForm();
  await act(async () => fireEvent.click(start()));
  expect(record).not.toHaveBeenCalled();
  expect(screen.getByRole('alert').textContent).toBe('');
});

test('a refused consent call shows no error', async () => {
  const record = vi.fn(async () => Promise.reject(new Error('failed-precondition')));
  const profile = fakeProfile({ status: 'absent' });
  vi.mocked(profile.legalVersions).mockResolvedValue(versions);
  remount(profile, fakeModel(record));
  fillForm();
  await act(async () => fireEvent.click(start()));
  expect(record).toHaveBeenCalledOnce();
  expect(screen.getByRole('alert').textContent).toBe('');
});
