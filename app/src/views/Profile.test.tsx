import type { LessonDoc } from '@repentitor/core/store/lesson';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import { LanguageProvider } from '../i18n/LanguageProvider.tsx';
import type { LearnerData, LearnerState } from '../learner/port.ts';
import { createPerfOptIn, type PerfControl, type PerfOptIn } from '../perf/opt-in.ts';
import { DEFAULT_REMINDERS } from '../profile/fields.ts';
import type { ProfileData, ProfilePort } from '../profile/port.ts';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, liveProfile, presentData } from '../test-profile.ts';

let port: ProfilePort;

const withUi: ProfileData = { ...presentData, uiLanguage: 'en' };

beforeEach(() => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US']);
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US');
});

afterEach(() => {
  vi.restoreAllMocks();
});

function open(data: ProfileData = withUi): void {
  mount(fakeProfile({ status: 'present', data }));
}

function mount(profile: ProfilePort, perf?: PerfOptIn, learner: LearnerState = { status: 'loading' }): void {
  history.replaceState(null, '', '#/profile');
  port = profile;
  render(
    <LanguageProvider>
      <App learner={fakeLearner(learner)} auth={signedIn} profile={profile} perf={perf} />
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
  expect(port.setUiLanguage).toHaveBeenCalledExactlyOnceWith('learner-1', 'pl', undefined);
  expect(port.updateProfile).not.toHaveBeenCalled();
});

test('a language save rewrites the reminder language while reminders are on', async () => {
  open({ ...withUi, reminders: { ...DEFAULT_REMINDERS, on: true } });
  choose('UI language', 'pl');
  await act(async () => fireEvent.click(save()));
  expect(port.setUiLanguage).toHaveBeenCalledExactlyOnceWith('learner-1', 'pl', 'pl');
});

test('a language save leaves the reminder language while reminders are off', async () => {
  open({ ...withUi, reminders: { ...DEFAULT_REMINDERS, on: false } });
  choose('UI language', 'pl');
  await act(async () => fireEvent.click(save()));
  expect(port.setUiLanguage).toHaveBeenCalledExactlyOnceWith('learner-1', 'pl', undefined);
});

test('the Settings row shows the reminder days and time', () => {
  open({ ...withUi, reminders: { on: true, time: '18:30', days: [5, 1, 3] } });
  const link = screen.getByRole('link', { name: /^Settings/ });
  expect(link.textContent).toBe('SettingsReminders Mon, Wed, Fri at 18:30');
});

test('the Settings row says when reminders are off', () => {
  open({ ...withUi, reminders: DEFAULT_REMINDERS });
  expect(screen.getByRole('link', { name: /^Settings/ }).textContent).toBe('SettingsReminders off');
});

test('a UI language equal to the browser one is stored', async () => {
  open({ ...presentData, uiLanguage: 'pl' });
  fireEvent.change(screen.getByLabelText('Język interfejsu'), { target: { value: 'en' } });
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Zapisz zmiany' })));
  expect(port.setUiLanguage).toHaveBeenCalledExactlyOnceWith('learner-1', 'en', undefined);
});

test('an account without a UI language can save the shown one untouched', async () => {
  open(presentData);
  expect(save().disabled).toBe(false);
  await act(async () => fireEvent.click(save()));
  expect(port.setUiLanguage).toHaveBeenCalledExactlyOnceWith('learner-1', 'en', undefined);
  expect(port.updateProfile).not.toHaveBeenCalled();
});

test('a level change on an account without a UI language also stores the shown one', async () => {
  open(presentData);
  choose('CEFR level', 'B2');
  await act(async () => fireEvent.click(save()));
  expect(port.updateProfile).toHaveBeenCalledExactlyOnceWith('learner-1', { level: 'B2' });
  expect(port.setUiLanguage).toHaveBeenCalledExactlyOnceWith('learner-1', 'en', undefined);
});

test('a stored native language outside the list stays selected', async () => {
  open({ ...presentData, nativeLanguage: 'gsw' });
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
  open({ ...presentData, uiLanguage: 'pl' });
  const select = screen.getByLabelText<HTMLSelectElement>('Język ojczysty');
  expect(select.selectedOptions[0]?.text).toBe('polski');
});

function openThenUpdate(): void {
  const live = liveProfile({ status: 'present', data: withUi });
  mount(live.port);
  act(() => live.emit({ status: 'present', data: { ...withUi, displayName: 'Grace', level: 'C1' } }));
}

test('an untouched field shows the newer snapshot', () => {
  openThenUpdate();
  expect(screen.getByLabelText<HTMLInputElement>('Display name').value).toBe('Grace');
  expect(screen.getByLabelText<HTMLSelectElement>('CEFR level').value).toBe('C1');
});

test('Save stays disabled with no edit after a newer snapshot', () => {
  openThenUpdate();
  expect(save().disabled).toBe(true);
});

test('a save after a newer snapshot sends only the edited field', async () => {
  openThenUpdate();
  fireEvent.change(screen.getByLabelText('Interests'), { target: { value: 'travel, music' } });
  await act(async () => fireEvent.click(save()));
  expect(port.updateProfile).toHaveBeenCalledExactlyOnceWith('learner-1', { interests: ['travel', 'music'] });
  expect(port.setUiLanguage).not.toHaveBeenCalled();
});

test('a save keeps the typed values until the snapshot of the write arrives', async () => {
  const live = liveProfile({ status: 'present', data: withUi });
  let finish: () => void = () => undefined;
  vi.mocked(live.port.updateProfile).mockReturnValue(new Promise((resolve) => (finish = resolve)));
  mount(live.port);
  fireEvent.change(screen.getByLabelText('Interests'), { target: { value: 'travel, music' } });
  await act(async () => fireEvent.click(save()));
  expect(screen.getByLabelText<HTMLInputElement>('Interests').value).toBe('travel, music');
  act(() => live.emit({ status: 'present', data: { ...withUi, interests: ['travel', 'music'] } }));
  expect(save().disabled).toBe(true);
  await act(async () => finish());
  expect(screen.getByLabelText<HTMLInputElement>('Interests').value).toBe('travel, music');
  expect(save().disabled).toBe(true);
});

test('Profile shows no Share performance data', () => {
  const control: PerfControl = { instrumentationEnabled: true, dataCollectionEnabled: true };
  mount(fakeProfile({ status: 'present', data: withUi }), createPerfOptIn({ storage: localStorage, load: () => Promise.resolve(control) }));
  expect(screen.queryByText('Share performance data')).toBeNull();
});

const lesson = {
  id: 'L03',
  kind: 'lesson',
  number: 3,
  items: [
    { id: 'c01', kind: 'correction' },
    { id: 'v01', kind: 'vocab' },
  ],
  exercises: [{ id: 'e01', type: 'gap' }],
} as unknown as LessonDoc;

const learnerWith = (removed: LearnerData['removed']): LearnerState => ({
  status: 'fresh',
  data: { lessons: { L03: lesson }, progress: {}, words: {}, stats: {}, removed },
});

const removedLink = (): HTMLElement => screen.getByRole('link', { name: /Removed tasks/ });

test('the Data section links to Removed tasks with the count', () => {
  mount(
    fakeProfile({ status: 'present', data: withUi }),
    undefined,
    learnerWith({ L03: { schemaVersion: 1, updatedAt: null, items: { c01: 1, v01: 2 }, exercises: { e01: 3 } } }),
  );
  expect(screen.getByRole('heading', { level: 2, name: 'Data' })).toBeDefined();
  expect(removedLink().getAttribute('href')).toBe('#/profile/removed');
  expect(removedLink().textContent).toBe('Removed tasks3 tasks');
});

test('the Data section lists Removed tasks, Settings and Export in order', () => {
  open();
  const dataLinks = within(screen.getByRole('heading', { level: 2, name: 'Data' }).closest('section') as HTMLElement).getAllByRole('link');
  expect(dataLinks.map((link) => link.getAttribute('href'))).toEqual(['#/profile/removed', '#/settings', '#/export']);
  expect(dataLinks[1]?.textContent).toBe('SettingsReminders off');
  expect(dataLinks[2]?.textContent).toBe('ExportAll data or Anki file');
});

test('the count leaves out a mark of a tombstoned lesson and of an unknown entry id', () => {
  mount(
    fakeProfile({ status: 'present', data: withUi }),
    undefined,
    learnerWith({
      L03: { schemaVersion: 1, updatedAt: null, items: { c01: 1, zz: 2 } },
      L09: { schemaVersion: 1, updatedAt: null, items: { c01: 3 } },
    }),
  );
  expect(removedLink().textContent).toBe('Removed tasks1 task');
});

test('the count is absent while the learner data loads', () => {
  open();
  expect(removedLink().textContent).toBe('Removed tasks');
});
