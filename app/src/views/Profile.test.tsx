import type { LessonDoc } from '@repentitor/core/store/lesson';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { Timestamp } from 'firebase/firestore';
import { FunctionsError } from 'firebase/functions';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import parameters from '../../../docs/parameters.md?raw';
import { App } from '../App.tsx';
import type { AuthPort } from '../auth/auth.tsx';
import { LanguageProvider } from '../i18n/LanguageProvider.tsx';
import type { LearnerData, LearnerState } from '../learner/port.ts';
import { formatRemovalDate } from '../lessons/lessons.ts';
import type { ModelPort } from '../model/ModelCalls.tsx';
import { createPerfOptIn, type PerfControl, type PerfOptIn } from '../perf/opt-in.ts';
import { DEFAULT_REMINDERS } from '../profile/fields.ts';
import { type PickerConfig, pickDoc, pickerConfig, preloadPicker } from '../profile/picker.ts';
import type { ProfileData, ProfilePort } from '../profile/port.ts';
import { writeSeen } from '../reports/seen.ts';
import { type Source, sourceOf } from '../sync/source.ts';
import { admin, signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, liveProfile, presentData } from '../test-profile.ts';
import { LEVEL_INPUT_LESSONS } from './Profile.tsx';

vi.mock('../profile/picker.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../profile/picker.ts')>()),
  pickerConfig: vi.fn(),
  pickDoc: vi.fn(),
  preloadPicker: vi.fn(),
}));

let port: ProfilePort;

const withUi: ProfileData = { ...presentData, uiLanguage: 'en' };

beforeEach(() => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US']);
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US');
  vi.mocked(pickerConfig).mockReset().mockReturnValue(null);
  vi.mocked(pickDoc).mockReset().mockResolvedValue(null);
  vi.mocked(preloadPicker).mockReset().mockResolvedValue();
});

afterEach(() => {
  vi.restoreAllMocks();
});

function open(data: ProfileData = withUi): void {
  mount(fakeProfile({ status: 'present', data }));
}

function mount(
  profile: ProfilePort,
  perf?: PerfOptIn,
  learner: LearnerState = { status: 'loading' },
  model?: ModelPort,
  auth: AuthPort = signedIn,
): void {
  history.replaceState(null, '', '#/profile');
  port = profile;
  render(
    <LanguageProvider>
      <App learner={fakeLearner(learner)} auth={auth} profile={profile} perf={perf} model={model} />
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

test('Profile shows the app version', () => {
  open();
  expect(screen.getByText(`Version ${__APP_VERSION__}`)).toBeDefined();
});

test('save sends only the changed fields', async () => {
  open();
  choose('CEFR level', 'B2');
  await act(async () => fireEvent.click(save()));
  expect(port.updateProfile).toHaveBeenCalledExactlyOnceWith('learner-1', { level: 'B2' });
  expect(port.setUiLanguage).not.toHaveBeenCalled();
});

test('an enabled Save ignores a repeated Enter and takes a plain one', () => {
  open();
  choose('CEFR level', 'B2');
  expect(save().getAttribute('aria-disabled')).toBeNull();
  expect(fireEvent.keyDown(save(), { key: 'Enter', repeat: true })).toBe(false);
  expect(fireEvent.keyDown(save(), { key: 'Enter' })).toBe(true);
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
  expect(save().getAttribute('aria-disabled')).toBeNull();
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
  expect(save().getAttribute('aria-disabled')).toBe('true');
  choose('CEFR level', 'B2');
  expect(save().getAttribute('aria-disabled')).toBeNull();
  choose('Display name', '   ');
  expect(save().getAttribute('aria-disabled')).toBe('true');
});

test('more interests than the cap show the field error and send no write', async () => {
  open();
  const input = screen.getByLabelText<HTMLInputElement>('Interests');
  fireEvent.change(input, { target: { value: Array.from({ length: 21 }, (_, index) => `item ${index}`).join(', ') } });
  const error = screen.getByText('Enter at most 20 interests.');
  expect(input.getAttribute('aria-invalid')).toBe('true');
  expect(input.getAttribute('aria-describedby')).toContain(error.id);
  expect(error.getAttribute('role')).toBeNull();
  expect(save().getAttribute('aria-disabled')).toBe('true');
  expect(save().getAttribute('aria-describedby')).toBe(error.id);
  await act(async () => fireEvent.submit(save().closest('form') as HTMLFormElement));
  expect(port.updateProfile).not.toHaveBeenCalled();
  expect(port.setUiLanguage).not.toHaveBeenCalled();
  expect(screen.queryByText('Changes saved.')).toBeNull();
});

test('an interest over the length cap shows the field error and sends no write', async () => {
  open();
  const input = screen.getByLabelText<HTMLInputElement>('Interests');
  fireEvent.change(input, { target: { value: 'x'.repeat(51) } });
  expect(screen.getByText('Each interest can have at most 50 characters.')).toBeDefined();
  expect(save().getAttribute('aria-disabled')).toBe('true');
  await act(async () => fireEvent.submit(save().closest('form') as HTMLFormElement));
  expect(port.updateProfile).not.toHaveBeenCalled();
});

test('interests within the caps show no field error', () => {
  open();
  const input = screen.getByLabelText<HTMLInputElement>('Interests');
  fireEvent.change(input, { target: { value: 'x'.repeat(50) } });
  expect(screen.queryByText(/at most/)).toBeNull();
  expect(input.getAttribute('aria-invalid')).toBeNull();
  expect(save().getAttribute('aria-disabled')).toBeNull();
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
  expect(save().getAttribute('aria-disabled')).toBe('true');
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
  expect(save().getAttribute('aria-disabled')).toBe('true');
  await act(async () => finish());
  expect(screen.getByLabelText<HTMLInputElement>('Interests').value).toBe('travel, music');
  expect(save().getAttribute('aria-disabled')).toBe('true');
});

test('Save keeps focus once its own write turns it off, and then ignores presses', async () => {
  const live = liveProfile({ status: 'present', data: withUi });
  mount(live.port);
  choose('CEFR level', 'B2');
  const button = save();
  button.focus();
  await act(async () => fireEvent.click(button));
  act(() => live.emit({ status: 'present', data: { ...withUi, level: 'B2' } }));
  expect(button.disabled).toBe(false);
  expect(button.getAttribute('aria-disabled')).toBe('true');
  expect(document.activeElement).toBe(button);
  expect(description(button)).toEqual(['No changes to save.']);
  await act(async () => fireEvent.click(button));
  expect(live.port.updateProfile).toHaveBeenCalledOnce();
});

test('a click on Save with a blank name is default-prevented and sends no write', async () => {
  open();
  choose('Display name', '   ');
  let allowed = true;
  await act(async () => {
    allowed = fireEvent.click(save());
  });
  expect(allowed).toBe(false);
  expect(port.updateProfile).not.toHaveBeenCalled();
});

function description(control: HTMLElement): string[] {
  const ids = control.getAttribute('aria-describedby')?.split(' ') ?? [];
  return ids.map((id) => document.getElementById(id)?.textContent ?? `no element ${id}`);
}

test('an empty name shows a visible line next to Save that also describes it', () => {
  open();
  expect(screen.queryByText('Enter a display name.')).toBeNull();
  choose('Display name', '');
  expect(save().getAttribute('aria-disabled')).toBe('true');
  expect(screen.getByLabelText('Display name').getAttribute('aria-invalid')).toBeNull();
  const line = screen.getByText('Enter a display name.');
  expect(line.closest('[hidden]')).toBeNull();
  expect(line.previousElementSibling).toBe(save());
  expect(save().getAttribute('aria-describedby')).toBe(line.id);
  choose('Display name', 'Grace');
  expect(screen.queryByText('Enter a display name.')).toBeNull();
  expect(save().getAttribute('aria-disabled')).toBeNull();
  expect(save().getAttribute('aria-describedby')).toBeNull();
});

test('a name of only spaces shows the field error that also describes Save', () => {
  open();
  choose('Display name', '   ');
  expect(save().getAttribute('aria-disabled')).toBe('true');
  expect(description(save())).toEqual(['A display name cannot be only spaces.']);
  expect(screen.queryByText('Enter a display name.')).toBeNull();
  choose('Display name', 'Grace');
  expect(save().getAttribute('aria-describedby')).toBeNull();
});

test('an empty name and an interests error both describe Save', () => {
  open();
  choose('Display name', '');
  choose('Interests', 'x'.repeat(51));
  expect(description(save())).toEqual(['Enter a display name.', 'Each interest can have at most 50 characters.']);
});

test('Save says there are no changes only while the form is unchanged', () => {
  open();
  expect(description(save())).toEqual(['No changes to save.']);
  expect(screen.getByText('No changes to save.').closest('[hidden]')).toBeNull();
  choose('CEFR level', 'B2');
  expect(screen.queryByText('No changes to save.')).toBeNull();
  expect(save().getAttribute('aria-describedby')).toBeNull();
  choose('CEFR level', 'B1');
  choose('Display name', ' Ada ');
  expect(save().getAttribute('aria-disabled')).toBe('true');
  expect(description(save())).toEqual(['No changes to save.']);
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

const dataSection = (): HTMLElement => screen.getByRole('heading', { level: 2, name: 'Data' }).closest('section') as HTMLElement;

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

test('the Data section lists Removed tasks, Reports, Settings and Export in order', () => {
  open();
  const dataLinks = within(within(dataSection()).getByRole('list')).getAllByRole('link');
  expect(dataLinks.map((link) => link.getAttribute('href'))).toEqual(['#/profile/removed', '#/profile/reports', '#/settings', '#/export']);
  expect(dataLinks[2]?.textContent).toBe('SettingsReminders off');
  expect(dataLinks[3]?.textContent).toBe('ExportAll data or Anki file');
});

test('the Data section ends with the legal links in a new tab before Sign out', () => {
  open();
  const links = within(dataSection()).getAllByRole('link');
  expect(links.map((link) => link.getAttribute('href'))).toEqual([
    '#/profile/removed',
    '#/profile/reports',
    '#/settings',
    '#/export',
    '/terms/',
    '/privacy/',
  ]);
  const terms = screen.getByRole('link', { name: /^Terms of service/ });
  const privacy = screen.getByRole('link', { name: /^Privacy policy/ });
  expect(terms.getAttribute('target')).toBe('_blank');
  expect(privacy.getAttribute('target')).toBe('_blank');
  const signOut = screen.getByRole('button', { name: 'Sign out' });
  expect(terms.compareDocumentPosition(signOut) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(privacy.compareDocumentPosition(signOut) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

const deleteRow = (): HTMLButtonElement => screen.getByRole<HTMLButtonElement>('button', { name: /^Delete account/ });

test('the Data section ends with the Delete account row with its sub line and no chevron', () => {
  open();
  const items = within(within(dataSection()).getByRole('list')).getAllByRole('listitem');
  expect(items.at(-1)?.contains(deleteRow())).toBe(true);
  expect(deleteRow().textContent).toBe('Delete accountRemove your account and all its data.');
  expect(deleteRow().querySelector('svg')).toBeNull();
});

test('the Delete account row opens the account deletion dialog', () => {
  open();
  fireEvent.click(deleteRow());
  expect(screen.getByRole('alertdialog', { name: 'Delete your account?' })).toBeTruthy();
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

const homework = { ...lesson, id: 'H03', kind: 'homework' } as unknown as LessonDoc;

const learnerOf = (lessons: Record<string, LessonDoc>): LearnerState => ({
  status: 'fresh',
  data: { lessons, progress: {}, words: {}, stats: {}, removed: {} },
});

const fakeModel = (request: (data: unknown) => Promise<{ data: unknown }>): { port: ModelPort; request: ReturnType<typeof vi.fn> } => {
  const fn = vi.fn(request);
  return { port: { callable: vi.fn(() => fn) }, request: fn };
};

const idleModel = (): ModelPort => fakeModel(() => Promise.resolve({ data: {} })).port;

const deferred = <T,>(): { promise: Promise<T>; resolve: (value: T) => void } => {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

const suggestion = { level: 'B2' as const, reason: 'Your homework uses the Present Perfect well.', at: Date.UTC(2026, 11, 2, 9, 0, 0) };

const withSuggestion: ProfileData = { ...withUi, levelSuggestion: suggestion };

const suggestButton = (name = 'Suggest my level'): HTMLButtonElement => screen.getByRole<HTMLButtonElement>('button', { name });

const useButton = (): HTMLButtonElement => screen.getByRole<HTMLButtonElement>('button', { name: 'Use this level' });

function openWithModel(model: ModelPort, data: ProfileData = withUi, learner: LearnerState = { status: 'loading' }): void {
  mount(fakeProfile({ status: 'present', data }), undefined, learner, model);
}

test('the level suggestion input matches the documented parameter', () => {
  expect(parameters).toContain(`| Level suggestion input | the ${LEVEL_INPUT_LESSONS} most recent lessons`);
});

test('the Level suggestion section shows the lead with the input count', () => {
  openWithModel(idleModel());
  expect(screen.getByRole('heading', { level: 2, name: 'Level suggestion' })).toBeDefined();
  expect(screen.getByText(`Claude estimates your level from your last ${LEVEL_INPUT_LESSONS} lessons and their homework.`)).toBeDefined();
});

test('the Level suggestion section sits between Save changes and the Data heading', () => {
  openWithModel(idleModel());
  const heading = screen.getByRole('heading', { level: 2, name: 'Level suggestion' });
  const data = screen.getByRole('heading', { level: 2, name: 'Data' });
  expect(save().compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(heading.compareDocumentPosition(data) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(save().form?.contains(heading)).toBe(false);
});

test('the suggest button calls suggestLevel with an empty object', async () => {
  const model = fakeModel(() => Promise.resolve({ data: { level: 'B2', reason: 'r' } }));
  openWithModel(model.port);
  await act(async () => fireEvent.click(suggestButton()));
  expect(model.port.callable).toHaveBeenCalledWith('suggestLevel', expect.any(Number));
  expect(model.request).toHaveBeenCalledExactlyOnceWith({});
});

test('a successful call shows no card until the snapshot carries the suggestion', async () => {
  const live = liveProfile({ status: 'present', data: withUi });
  mount(live.port, undefined, { status: 'loading' }, fakeModel(() => Promise.resolve({ data: { level: 'B2', reason: 'From the call.' } })).port);
  await act(async () => fireEvent.click(suggestButton()));
  expect(screen.queryByText('From the call.')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Use this level' })).toBeNull();
  act(() => live.emit({ status: 'present', data: withSuggestion }));
  expect(screen.getByText(suggestion.reason)).toBeDefined();
});

test('the suggest button is busy during the call', async () => {
  const pending = deferred<{ data: unknown }>();
  openWithModel(fakeModel(() => pending.promise).port);
  await act(async () => fireEvent.click(suggestButton()));
  const line = screen.getByText('Reading your lessons…');
  expect(suggestButton().getAttribute('aria-disabled')).toBe('true');
  expect(suggestButton().getAttribute('aria-busy')).toBe('true');
  expect(suggestButton().getAttribute('aria-describedby')).toBe(line.id);
  await act(async () => pending.resolve({ data: { level: 'B2', reason: 'r' } }));
  expect(screen.queryByText('Reading your lessons…')).toBeNull();
  expect(suggestButton().getAttribute('aria-busy')).toBeNull();
});

test('a failed call shows the failed note and leaves the button enabled', async () => {
  openWithModel(fakeModel(() => Promise.reject(new FunctionsError('failed-precondition', 'x'))).port);
  await act(async () => fireEvent.click(suggestButton()));
  const line = screen.getByText('No suggestion this time. Try again later.');
  expect(screen.getAllByRole('status').some((region) => region.contains(line))).toBe(true);
  expect(suggestButton().getAttribute('aria-disabled')).toBeNull();
  expect(suggestButton().getAttribute('aria-describedby')).toBe(line.id);
});

test('offline hides the suggest button and says why', () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  openWithModel(idleModel());
  expect(screen.queryByRole('button', { name: 'Suggest my level' })).toBeNull();
  expect(screen.getByText('Level suggestion needs a connection.')).toBeDefined();
});

test('model features off hide the suggest button and say why', () => {
  open();
  expect(screen.queryByRole('button', { name: 'Suggest my level' })).toBeNull();
  expect(screen.getByText('Level suggestion is off until you reopen the app.')).toBeDefined();
});

test('a refusal without a retry time turns the suggest button off', async () => {
  openWithModel(fakeModel(() => Promise.reject(new FunctionsError('resource-exhausted', 'x'))).port);
  await act(async () => fireEvent.click(suggestButton()));
  expect(screen.queryByRole('button', { name: 'Suggest my level' })).toBeNull();
  expect(screen.getByText('Level suggestion is off until you reopen the app.')).toBeDefined();
  expect(screen.queryByText('No suggestion this time. Try again later.')).toBeNull();
});

test('a burst wait disables the suggest button with the local time', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(Date.UTC(2026, 11, 2, 12, 0, 0));
  const retryAt = Date.UTC(2026, 11, 2, 13, 0, 0);
  try {
    openWithModel(fakeModel(() => Promise.reject(new FunctionsError('resource-exhausted', 'x', { retryAt }))).port);
    await act(async () => fireEvent.click(suggestButton()));
    const line = screen.getByText('Level suggestion is back at 14:00.');
    expect(suggestButton().getAttribute('aria-disabled')).toBe('true');
    expect(suggestButton().getAttribute('aria-describedby')).toBe(line.id);
    expect(screen.queryByText('No suggestion this time. Try again later.')).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

async function pressSuggestFocused(
  request: () => Promise<{ data: unknown }>,
): Promise<{ button: HTMLButtonElement; model: ReturnType<typeof vi.fn> }> {
  const model = fakeModel(request);
  openWithModel(model.port);
  const button = suggestButton();
  button.focus();
  await act(async () => fireEvent.click(button));
  return { button, model: model.request };
}

const suggestionLead = (): HTMLElement =>
  screen.getByText(`Claude estimates your level from your last ${LEVEL_INPUT_LESSONS} lessons and their homework.`);

test('the suggest button keeps focus and ignores presses during the call and in a wait', async () => {
  let fail: () => void = () => undefined;
  const retryAt = Date.now() + 60 * 60 * 1000;
  const { button, model } = await pressSuggestFocused(
    () => new Promise((_resolve, reject) => (fail = () => reject(new FunctionsError('resource-exhausted', 'x', { retryAt })))),
  );
  expect(button.disabled).toBe(false);
  expect(button.getAttribute('aria-disabled')).toBe('true');
  expect(document.activeElement).toBe(button);
  await act(async () => fireEvent.click(button));
  expect(model).toHaveBeenCalledOnce();
  await act(async () => fail());
  expect(button.disabled).toBe(false);
  expect(button.getAttribute('aria-disabled')).toBe('true');
  expect(document.activeElement).toBe(button);
});

test('a refusal without a retry time moves focus from the hidden suggest button to the lead', async () => {
  await pressSuggestFocused(() => Promise.reject(new FunctionsError('resource-exhausted', 'x')));
  expect(screen.queryByRole('button', { name: 'Suggest my level' })).toBeNull();
  expect(document.activeElement).toBe(suggestionLead());
});

test('going offline during the call moves focus to the suggestion lead at once', async () => {
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  await pressSuggestFocused(() => new Promise(() => undefined));
  online.mockReturnValue(false);
  act(() => {
    window.dispatchEvent(new Event('offline'));
  });
  expect(screen.queryByRole('button', { name: 'Suggest my level' })).toBeNull();
  expect(document.activeElement).toBe(suggestionLead());
});

test('no suggestion offers Suggest my level and no card', () => {
  openWithModel(idleModel());
  expect(suggestButton()).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Suggest again' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Use this level' })).toBeNull();
});

test('a stored suggestion shows its level, reason and date with Use this level and Suggest again', () => {
  openWithModel(idleModel(), withSuggestion);
  expect(screen.getByText('B2', { selector: 'p' })).toBeDefined();
  expect(screen.getByText(suggestion.reason).getAttribute('lang')).toBe('pl');
  expect(screen.getByText(suggestion.reason).getAttribute('dir')).toBe('auto');
  expect(screen.getByText(`Suggested ${formatRemovalDate(suggestion.at, 'Europe/Berlin', 'en')}`)).toBeDefined();
  expect(useButton()).toBeDefined();
  expect(suggestButton('Suggest again')).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Suggest my level' })).toBeNull();
});

test('the date line uses the Berlin day of the suggestion time', () => {
  const lateAt = Date.UTC(2026, 11, 2, 23, 30, 0);
  openWithModel(idleModel(), { ...withUi, levelSuggestion: { ...suggestion, at: lateAt } });
  expect(screen.getByText(`Suggested ${formatRemovalDate(lateAt, 'Europe/Berlin', 'en')}`).textContent).toBe('Suggested Dec 3');
});

test('a suggestion equal to the current level says so and offers no Use this level', () => {
  openWithModel(idleModel(), { ...withSuggestion, level: 'B2' });
  expect(screen.getByText('This is your level.')).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Use this level' })).toBeNull();
});

test('the card and Use this level stay offline', () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  openWithModel(idleModel(), withSuggestion);
  expect(screen.getByText(suggestion.reason)).toBeDefined();
  expect(useButton().disabled).toBe(false);
});

test('Use this level writes the level at once without a toast', async () => {
  openWithModel(idleModel(), withSuggestion);
  await act(async () => fireEvent.click(useButton()));
  expect(port.updateProfile).toHaveBeenCalledExactlyOnceWith('learner-1', { level: 'B2' });
  expect(port.setUiLanguage).not.toHaveBeenCalled();
  expect(screen.queryByText('Changes saved.')).toBeNull();
});

test('Use this level moves focus to the lead line', async () => {
  openWithModel(idleModel(), withSuggestion);
  const lead = screen.getByText(`Claude estimates your level from your last ${LEVEL_INPUT_LESSONS} lessons and their homework.`);
  await act(async () => fireEvent.click(useButton()));
  expect(document.activeElement).toBe(lead);
});

const cardRegion = (): Element | null | undefined =>
  screen.getByRole('heading', { level: 2, name: 'Level suggestion' }).closest('section')?.querySelector('[aria-live="polite"]');

test('the card area is a polite live region that is mounted with no suggestion', () => {
  openWithModel(idleModel());
  expect(cardRegion()).not.toBeNull();
  expect(cardRegion()?.childElementCount).toBe(0);
});

test('the polite live region holds the card once the snapshot carries a suggestion', () => {
  const live = liveProfile({ status: 'present', data: withUi });
  mount(live.port, undefined, { status: 'loading' }, idleModel());
  const region = cardRegion();
  act(() => live.emit({ status: 'present', data: withSuggestion }));
  expect(cardRegion()).toBe(region);
  expect(region?.contains(screen.getByText(suggestion.reason))).toBe(true);
});

test('Use this level drops a pending level edit of the form', async () => {
  const live = liveProfile({ status: 'present', data: withSuggestion });
  mount(live.port, undefined, { status: 'loading' }, idleModel());
  choose('CEFR level', 'C1');
  expect(save().getAttribute('aria-disabled')).toBeNull();
  await act(async () => fireEvent.click(useButton()));
  expect(port.updateProfile).toHaveBeenCalledExactlyOnceWith('learner-1', { level: 'B2' });
  act(() => live.emit({ status: 'present', data: { ...withSuggestion, level: 'B2' } }));
  expect(screen.getByLabelText<HTMLSelectElement>('CEFR level').value).toBe('B2');
  expect(save().getAttribute('aria-disabled')).toBe('true');
});

test('a rejected Use this level shows the error toast', async () => {
  openWithModel(idleModel(), withSuggestion);
  vi.mocked(port.updateProfile).mockRejectedValue(new Error('denied'));
  await act(async () => fireEvent.click(useButton()));
  expect(await screen.findByText('Your changes were not saved. Try again.')).toBeDefined();
});

test('learner data with no lessons disables the suggest button and says why', () => {
  openWithModel(idleModel(), withUi, learnerOf({}));
  const line = screen.getByText('A suggestion needs at least one lesson.');
  expect(suggestButton().getAttribute('aria-disabled')).toBe('true');
  expect(suggestButton().getAttribute('aria-describedby')).toBe(line.id);
});

test('no lessons with a stored suggestion disables Suggest again', () => {
  openWithModel(idleModel(), withSuggestion, learnerOf({}));
  expect(suggestButton('Suggest again').getAttribute('aria-disabled')).toBe('true');
  expect(screen.getByText('A suggestion needs at least one lesson.')).toBeDefined();
});

test('loading learner data keeps the suggest button enabled without the no-lessons line', () => {
  openWithModel(idleModel());
  expect(suggestButton().getAttribute('aria-disabled')).toBeNull();
  expect(screen.queryByText('A suggestion needs at least one lesson.')).toBeNull();
});

test('homework alone enables the suggest button', () => {
  openWithModel(idleModel(), withUi, learnerOf({ H03: homework }));
  expect(suggestButton().getAttribute('aria-disabled')).toBeNull();
  expect(screen.queryByText('A suggestion needs at least one lesson.')).toBeNull();
});

describe('the Linked Docs row', () => {
  const at = (hour: number, minute: number): Timestamp => Timestamp.fromMillis(Date.UTC(2026, 11, 9, hour, minute));

  const syncSource = (id: string, sync: Record<string, unknown>): Source => sourceOf(id, { docId: `doc-${id}`, sync });

  const linkConfig: PickerConfig = { apiKey: 'key', clientId: 'client', appId: '123' };

  function openSync(sources: Source[]): void {
    mount(fakeProfile({ status: 'present', data: withUi }, sources));
  }

  const rowLink = (): HTMLElement => screen.getByRole('link', { name: /^Linked Docs/ });

  const rowItem = (): HTMLElement => rowLink().closest('li') as HTMLElement;

  test('the row title reads Linked Docs and the row opens the sync view', () => {
    openSync([syncSource('a', { lastRunAt: at(17, 30), result: 'ok' })]);
    expect(rowLink().getAttribute('href')).toBe('#/sync');
    expect(screen.queryByRole('link', { name: /^Sync/ })).toBeNull();
  });

  test('a source gives the first row of the Data section', () => {
    openSync([syncSource('a', { lastRunAt: at(17, 30), result: 'ok' })]);
    const items = within(within(dataSection()).getByRole('list')).getAllByRole('listitem');
    expect(items[0]).toBe(rowItem());
  });

  test('the sub line holds the Doc count and the last sync time', () => {
    openSync([syncSource('a', { lastRunAt: at(17, 30), result: 'ok' })]);
    expect(rowLink().textContent).toBe('Linked Docs1 Doc · Last sync Dec 9, 18:30');
  });

  test('two Docs read in the plural', () => {
    openSync([syncSource('a', { lastRunAt: at(17, 30), result: 'ok' }), syncSource('b', { lastRunAt: at(19, 5), result: 'ok' })]);
    expect(rowLink().textContent).toBe('Linked Docs2 Docs · Last sync Dec 9, 20:05');
  });

  test('a source without a docId does not count', () => {
    openSync([syncSource('a', {}), sourceOf('seed', { sync: { title: 'No Doc' } })]);
    expect(rowLink().textContent).toBe('Linked Docs1 Doc');
  });

  test('a source that never ran shows the count and no time and no mark', () => {
    openSync([syncSource('a', {})]);
    expect(rowLink().textContent).toBe('Linked Docs1 Doc');
  });

  test.each([
    ['a failed source', [syncSource('a', { lastRunAt: at(17, 30), result: 'failed' })]],
    ['a paused source', [syncSource('a', { lastRunAt: at(17, 30), result: 'ok', paused: true })]],
    [
      'one failed of two sources',
      [syncSource('a', { lastRunAt: at(17, 30), result: 'ok' }), syncSource('b', { lastRunAt: at(17, 0), result: 'failed' })],
    ],
  ])('%s shows Needs attention', (_name, sources) => {
    openSync(sources);
    expect(rowLink().textContent).toContain('Needs attention');
  });

  test('a queued source adds the queued line with a bold lead', () => {
    openSync([syncSource('a', { result: 'deferred', deferredAt: at(17, 30) })]);
    expect(rowLink().textContent).toBe('Linked Docs1 DocQueued. Lessons arrive within days.');
    expect(within(rowLink()).getByText('Queued.').tagName).toBe('STRONG');
  });

  test('a queued source keeps the last sync line above the queued line', () => {
    openSync([syncSource('a', { lastRunAt: at(17, 30), result: 'ok' }), syncSource('b', { result: 'deferred', deferredAt: at(18, 0) })]);
    expect(rowLink().textContent).toBe('Linked Docs2 Docs · Last sync Dec 9, 18:30Queued. Lessons arrive within days.');
  });

  test('a source without deferredAt shows no queued line', () => {
    openSync([syncSource('a', { lastRunAt: at(17, 30), result: 'ok' })]);
    expect(rowLink().textContent).not.toContain('Queued');
  });

  test('two ok sources show no mark', () => {
    openSync([syncSource('a', { lastRunAt: at(17, 30), result: 'ok' }), syncSource('b', { lastRunAt: at(17, 0), result: 'noChanges' })]);
    expect(rowLink().textContent).not.toContain('Needs attention');
  });

  test('the Data section holds no Doc title link and keeps one list', () => {
    openSync([syncSource('a', { title: 'Lesson notes' }), syncSource('b', {})]);
    expect(within(rowItem()).getAllByRole('link')).toEqual([rowLink()]);
    expect(screen.queryByText('Lesson notes')).toBeNull();
    expect(within(dataSection()).getAllByRole('list')).toHaveLength(1);
  });

  test('without a source and without the Picker config there is no row', () => {
    openSync([]);
    expect(screen.queryByRole('link', { name: /^Linked Docs/ })).toBeNull();
  });

  test('the Picker config with both callables shows the row with No Doc linked yet', () => {
    vi.mocked(pickerConfig).mockReturnValue(linkConfig);
    mount(fakeProfile({ status: 'present', data: withUi }, []), undefined, { status: 'loading' }, idleModel());
    expect(rowLink().textContent).toBe('Linked DocsNo Doc linked yet');
    expect(rowLink().getAttribute('href')).toBe('#/sync');
  });

  test('a source without a docId and no Doc shows No Doc linked yet', () => {
    openSync([sourceOf('seed', { sync: { title: 'No Doc' } })]);
    expect(rowLink().textContent).toBe('Linked DocsNo Doc linked yet');
  });

  test('the Picker config without a callable port shows no row', () => {
    vi.mocked(pickerConfig).mockReturnValue(linkConfig);
    openSync([]);
    expect(screen.queryByRole('link', { name: /^Linked Docs/ })).toBeNull();
  });

  test('a source shows the row without the Picker config', () => {
    openSync([syncSource('a', {})]);
    expect(rowLink()).toBeDefined();
  });
});

test('the admin sees a Diagnostics row after Export and before Delete account', async () => {
  mount(fakeProfile({ status: 'present', data: withUi }), undefined, { status: 'loading' }, idleModel(), admin);
  const diagnostics = await screen.findByRole('link', { name: /^Diagnostics/ });
  const list = within(dataSection()).getByRole('list');
  expect(
    within(list)
      .getAllByRole('link')
      .map((link) => link.getAttribute('href')),
  ).toEqual(['#/profile/removed', '#/profile/reports', '#/settings', '#/export', '#/diagnostics', '#/admin']);
  expect(diagnostics.textContent).toBe('DiagnosticsSafe area and screen sizes');
  const items = within(list).getAllByRole('listitem');
  expect(items.at(-3)?.contains(diagnostics)).toBe(true);
  expect(items.at(-2)?.contains(screen.getByRole('link', { name: /^Admin/ }))).toBe(true);
  expect(items.at(-1)?.contains(deleteRow())).toBe(true);
});

test('the admin Admin row has its sub line', async () => {
  mount(fakeProfile({ status: 'present', data: withUi }), undefined, { status: 'loading' }, idleModel(), admin);
  const row = await screen.findByRole('link', { name: /^Admin/ });
  expect(row.textContent).toBe('AdminStatistics, controls and accounts');
});

test('an account without the admin claim sees no Diagnostics row', async () => {
  open();
  await act(async () => undefined);
  expect(screen.queryByRole('link', { name: /^Diagnostics/ })).toBeNull();
  expect(screen.queryByRole('link', { name: /^Admin/ })).toBeNull();
});

describe('the Reports row', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  test('shows the open count and the new answer count', () => {
    writeSeen(localStorage, 'learner-1', { count: 2, at: 1 });
    open({ ...withUi, openReports: 2, answeredReports: 3 });
    expect(screen.getByRole('link', { name: /^Reports/ }).textContent).toBe('Reports2 open · 1 new answer');
  });

  test('says there are no new answers on a device without a stored state', () => {
    open();
    expect(screen.getByRole('link', { name: /^Reports/ }).textContent).toBe('Reports0 open · no new answers');
  });

  test('uses the plural forms of the interface language', () => {
    writeSeen(localStorage, 'learner-1', { count: 0, at: 1 });
    open({ ...presentData, uiLanguage: 'pl', openReports: 5, answeredReports: 2 });
    expect(screen.getByRole('link', { name: /^Zgłoszenia/ }).textContent).toBe('Zgłoszenia5 otwartych · 2 nowe odpowiedzi');
  });

  test('links to the reports view', () => {
    open();
    expect(screen.getByRole('link', { name: /^Reports/ }).getAttribute('href')).toBe('#/profile/reports');
  });
});
