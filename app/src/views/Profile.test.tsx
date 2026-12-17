import type { LessonDoc } from '@repentitor/core/store/lesson';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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
  expect(suggestButton().disabled).toBe(true);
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
  expect(suggestButton().disabled).toBe(false);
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
    expect(suggestButton().disabled).toBe(true);
    expect(suggestButton().getAttribute('aria-describedby')).toBe(line.id);
    expect(screen.queryByText('No suggestion this time. Try again later.')).toBeNull();
  } finally {
    vi.useRealTimers();
  }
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
  expect(save().disabled).toBe(false);
  await act(async () => fireEvent.click(useButton()));
  expect(port.updateProfile).toHaveBeenCalledExactlyOnceWith('learner-1', { level: 'B2' });
  act(() => live.emit({ status: 'present', data: { ...withSuggestion, level: 'B2' } }));
  expect(screen.getByLabelText<HTMLSelectElement>('CEFR level').value).toBe('B2');
  expect(save().disabled).toBe(true);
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
  expect(suggestButton().disabled).toBe(true);
  expect(suggestButton().getAttribute('aria-describedby')).toBe(line.id);
});

test('no lessons with a stored suggestion disables Suggest again', () => {
  openWithModel(idleModel(), withSuggestion, learnerOf({}));
  expect(suggestButton('Suggest again').disabled).toBe(true);
  expect(screen.getByText('A suggestion needs at least one lesson.')).toBeDefined();
});

test('loading learner data keeps the suggest button enabled without the no-lessons line', () => {
  openWithModel(idleModel());
  expect(suggestButton().disabled).toBe(false);
  expect(screen.queryByText('A suggestion needs at least one lesson.')).toBeNull();
});

test('homework alone enables the suggest button', () => {
  openWithModel(idleModel(), withUi, learnerOf({ H03: homework }));
  expect(suggestButton().disabled).toBe(false);
  expect(screen.queryByText('A suggestion needs at least one lesson.')).toBeNull();
});

const linkConfig: PickerConfig = { apiKey: 'key', clientId: 'client', appId: '123' };

const linkButton = (): HTMLButtonElement => screen.getByRole<HTMLButtonElement>('button', { name: 'Link Doc' });

const linkStatus = (): HTMLElement => within(linkButton().closest('li') as HTMLElement).getByRole('status');

function openLink(model: ModelPort = idleModel(), config: PickerConfig | null = linkConfig): void {
  vi.mocked(pickerConfig).mockReturnValue(config);
  mount(fakeProfile({ status: 'present', data: withUi }), undefined, { status: 'loading' }, model);
}

test('the Link Doc button sits in the list of the Data section after Export and before Delete account', () => {
  openLink();
  const items = within(within(dataSection()).getByRole('list')).getAllByRole('listitem');
  expect(items.at(-2)?.contains(linkButton())).toBe(true);
  expect(items.at(-1)?.contains(deleteRow())).toBe(true);
  expect(linkButton().disabled).toBe(false);
});

const linkedDoc = (id: string, title?: string): Source => sourceOf(id, { docId: `doc-${id}`, ...(title === undefined ? {} : { sync: { title } }) });

function openLinked(linked: Source[]): void {
  vi.mocked(pickerConfig).mockReturnValue(linkConfig);
  mount(fakeProfile({ status: 'present', data: withUi }, linked), undefined, { status: 'loading' }, idleModel());
}

test('two linked Docs show their titles above the Link another Doc button', () => {
  openLinked([linkedDoc('a', 'Lesson notes'), linkedDoc('b', 'Homework')]);
  const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Link another Doc' });
  const row = button.closest('li') as HTMLElement;
  const first = within(row).getByText('Lesson notes');
  const second = within(row).getByText('Homework');
  expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(second.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(within(row).queryAllByRole('listitem')).toEqual([]);
  expect(screen.queryByRole('button', { name: 'Link Doc' })).toBeNull();
  const items = within(within(dataSection()).getByRole('list')).getAllByRole('listitem');
  expect(items.at(-2)?.contains(button)).toBe(true);
});

test('a linked Doc without a title shows the fallback text', () => {
  openLinked([linkedDoc('a')]);
  const row = screen.getByRole('button', { name: 'Link another Doc' }).closest('li') as HTMLElement;
  expect(within(row).getByText('Linked Doc')).toBeTruthy();
});

test('a source without a docId shows no title and the button reads Link Doc', () => {
  openLinked([sourceOf('seed', { sync: { title: 'Seed notes' } })]);
  const row = linkButton().closest('li') as HTMLElement;
  expect(row.textContent).toBe('Link Doc');
});

test('without a linked Doc the button reads Link Doc and no title shows', () => {
  openLinked([]);
  const row = linkButton().closest('li') as HTMLElement;
  expect(row.textContent).toBe('Link Doc');
});

test('a new list from the listener shows the new title', async () => {
  vi.mocked(pickerConfig).mockReturnValue(linkConfig);
  const profile = fakeProfile({ status: 'present', data: withUi });
  let push: (sources: Source[]) => void = () => undefined;
  const unsubscribe = vi.fn();
  vi.mocked(profile.watchSources).mockImplementation((_uid, listener) => {
    push = listener;
    listener([]);
    return unsubscribe;
  });
  mount(profile, undefined, { status: 'loading' }, idleModel());
  expect(screen.queryByText('Fresh notes')).toBeNull();
  await act(async () => push([linkedDoc('a', 'Fresh notes')]));
  const row = screen.getByRole('button', { name: 'Link another Doc' }).closest('li') as HTMLElement;
  expect(within(row).getByText('Fresh notes')).toBeTruthy();
  cleanup();
  expect(unsubscribe).toHaveBeenCalledOnce();
});

test('the Link Doc row shows no button and no title before the first list and then the list', async () => {
  vi.mocked(pickerConfig).mockReturnValue(linkConfig);
  const profile = fakeProfile({ status: 'present', data: withUi });
  let push: (sources: Source[]) => void = () => undefined;
  vi.mocked(profile.watchSources).mockImplementation((_uid, listener) => {
    push = listener;
    return () => undefined;
  });
  mount(profile, undefined, { status: 'loading' }, idleModel());
  expect(screen.queryByRole('button', { name: /^Link/ })).toBeNull();
  expect(screen.queryByText('Linked Doc')).toBeNull();
  await act(async () => push([linkedDoc('a', 'Lesson notes')]));
  const row = screen.getByRole('button', { name: 'Link another Doc' }).closest('li') as HTMLElement;
  expect(within(row).getByText('Lesson notes')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Link Doc' })).toBeNull();
});

test('the Link Doc button shows once the first list is empty', async () => {
  vi.mocked(pickerConfig).mockReturnValue(linkConfig);
  const profile = fakeProfile({ status: 'present', data: withUi });
  let push: (sources: Source[]) => void = () => undefined;
  vi.mocked(profile.watchSources).mockImplementation((_uid, listener) => {
    push = listener;
    return () => undefined;
  });
  mount(profile, undefined, { status: 'loading' }, idleModel());
  expect(screen.queryByRole('button', { name: /^Link/ })).toBeNull();
  await act(async () => push([]));
  expect(screen.getByRole('button', { name: 'Link Doc' })).toBeTruthy();
});

test('the offline note shows while the first list is pending', () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  vi.mocked(pickerConfig).mockReturnValue(linkConfig);
  const profile = fakeProfile({ status: 'present', data: withUi });
  vi.mocked(profile.watchSources).mockImplementation(() => () => undefined);
  mount(profile, undefined, { status: 'loading' }, idleModel());
  expect(screen.queryByRole('button', { name: /^Link/ })).toBeNull();
  expect(screen.getByText('Linking a Doc needs a connection.')).toBeTruthy();
});

test('the Link Doc button is hidden without the Picker config', () => {
  openLink(idleModel(), null);
  expect(screen.queryByRole('button', { name: 'Link Doc' })).toBeNull();
  expect(preloadPicker).not.toHaveBeenCalled();
});

test('the Link Doc button is hidden without a callable port', () => {
  vi.mocked(pickerConfig).mockReturnValue(linkConfig);
  open();
  expect(screen.queryByRole('button', { name: 'Link Doc' })).toBeNull();
});

describe('the Sync row', () => {
  const at = (hour: number, minute: number): Timestamp => Timestamp.fromMillis(Date.UTC(2026, 11, 9, hour, minute));

  const syncSource = (id: string, sync: Record<string, unknown>): Source => sourceOf(id, { docId: `doc-${id}`, sync });

  function openSync(sources: Source[]): void {
    mount(fakeProfile({ status: 'present', data: withUi }, sources));
  }

  const syncRow = (): HTMLElement => screen.getByRole('link', { name: /^Sync/ }).closest('li') as HTMLElement;

  test('no source gives no Sync row', () => {
    openSync([]);
    expect(screen.queryByRole('link', { name: /^Sync/ })).toBeNull();
  });

  test('a source gives the first row of the Data section and opens the sync view', () => {
    openSync([syncSource('a', { lastRunAt: at(17, 30), result: 'ok' })]);
    const items = within(within(dataSection()).getByRole('list')).getAllByRole('listitem');
    expect(items[0]).toBe(syncRow());
    const link = screen.getByRole('link', { name: /^Sync/ });
    expect(link.getAttribute('href')).toBe('#/sync');
    expect(link.textContent).toBe('SyncLast sync Dec 9, 18:30');
  });

  test('two sources show the later run time', () => {
    openSync([syncSource('a', { lastRunAt: at(17, 30), result: 'ok' }), syncSource('b', { lastRunAt: at(19, 5), result: 'ok' })]);
    expect(screen.getByRole('link', { name: /^Sync/ }).textContent).toBe('SyncLast sync Dec 9, 20:05');
  });

  test('a source that never ran shows no time and no mark', () => {
    openSync([syncSource('a', {})]);
    expect(screen.getByRole('link', { name: /^Sync/ }).textContent).toBe('Sync');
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
    expect(screen.getByRole('link', { name: /^Sync/ }).textContent).toContain('Needs attention');
  });

  test('a queued source adds the queued line with a bold lead', () => {
    openSync([syncSource('a', { result: 'deferred', deferredAt: at(17, 30) })]);
    const link = screen.getByRole('link', { name: /^Sync/ });
    expect(link.textContent).toBe('SyncQueued. Lessons arrive within days.');
    expect(within(link).getByText('Queued.').tagName).toBe('STRONG');
  });

  test('a queued source keeps the last sync line above the queued line', () => {
    openSync([syncSource('a', { lastRunAt: at(17, 30), result: 'ok' }), syncSource('b', { result: 'deferred', deferredAt: at(18, 0) })]);
    expect(screen.getByRole('link', { name: /^Sync/ }).textContent).toBe('SyncLast sync Dec 9, 18:30Queued. Lessons arrive within days.');
  });

  test('a source without deferredAt shows no queued line', () => {
    openSync([syncSource('a', { lastRunAt: at(17, 30), result: 'ok' })]);
    expect(screen.getByRole('link', { name: /^Sync/ }).textContent).not.toContain('Queued');
  });

  test('two ok sources show no mark', () => {
    openSync([syncSource('a', { lastRunAt: at(17, 30), result: 'ok' }), syncSource('b', { lastRunAt: at(17, 0), result: 'noChanges' })]);
    expect(screen.getByRole('link', { name: /^Sync/ }).textContent).not.toContain('Needs attention');
  });

  test('each source with a docId shows its title as a link to the Doc in a new tab', () => {
    openSync([syncSource('a', { title: 'Lesson notes' }), syncSource('b', {}), sourceOf('c', { sync: { title: 'No Doc' } })]);
    const links = within(syncRow()).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(['Sync', 'Lesson notes (opens in a new tab)', 'Linked Doc (opens in a new tab)']);
    for (const [link, docId] of [
      [links[1], 'doc-a'],
      [links[2], 'doc-b'],
    ] as const) {
      const url = new URL(link?.getAttribute('href') ?? '');
      expect(url.hostname).toBe('docs.google.com');
      expect(url.pathname).toBe(`/document/d/${docId}/edit`);
      expect(link?.getAttribute('target')).toBe('_blank');
      expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
    }
    expect(within(syncRow()).queryByText('No Doc')).toBeNull();
  });

  test('the title links sit outside the sync view link and the Data section keeps one list', () => {
    openSync([syncSource('a', { title: 'Lesson notes' })]);
    const title = screen.getByRole('link', { name: /Lesson notes/ });
    expect(screen.getByRole('link', { name: /^Sync/ }).contains(title)).toBe(false);
    expect(title.closest('li')).toBe(syncRow());
    expect(within(dataSection()).getAllByRole('list')).toHaveLength(1);
  });

  test('the Link Doc row keeps its plain title list and its label', () => {
    vi.mocked(pickerConfig).mockReturnValue(linkConfig);
    mount(
      fakeProfile({ status: 'present', data: withUi }, [syncSource('a', { title: 'Lesson notes' })]),
      undefined,
      { status: 'loading' },
      idleModel(),
    );
    const row = screen.getByRole('button', { name: 'Link another Doc' }).closest('li') as HTMLElement;
    expect(within(row).getByText('Lesson notes').closest('a')).toBeNull();
  });
});

test('Profile preloads the Picker scripts once when the button shows', () => {
  openLink();
  expect(preloadPicker).toHaveBeenCalledExactlyOnceWith();
});

test('a failed preload leaves the button enabled', async () => {
  vi.mocked(preloadPicker).mockRejectedValue(new Error('offline'));
  openLink();
  await act(async () => undefined);
  expect(linkButton().disabled).toBe(false);
  expect(linkStatus().textContent).toBe('');
});

test('a pick calls linkDoc with the Doc id and the token and says the Doc is linked', async () => {
  vi.mocked(pickDoc).mockResolvedValue({ docId: 'doc-1', token: 'token-1' });
  const model = fakeModel(() => Promise.resolve({ data: { sourceId: 'key-1' } }));
  openLink(model.port);
  await act(async () => fireEvent.click(linkButton()));
  expect(pickDoc).toHaveBeenCalledExactlyOnceWith(linkConfig, expect.any(Function));
  expect(model.port.callable).toHaveBeenCalledWith('linkDoc', 30_000);
  expect(model.request).toHaveBeenCalledExactlyOnceWith({ docId: 'doc-1', token: 'token-1' });
  expect(linkStatus().textContent).toBe('Doc linked.');
});

const failedRead = { result: 'failed', cause: 'readError' };

test.each([
  ['a new link', { sourceId: 'key-1', relinked: false }, [linkedDoc('a')], 'Doc linked.'],
  ['a re-link with healthy sources', { sourceId: 'key-1', relinked: true }, [linkedDoc('a')], 'This Doc is already linked. It was not added again.'],
  [
    'a re-link while another source has a read error',
    { sourceId: 'key-1', relinked: true },
    [linkedDoc('a'), sourceOf('b', { docId: 'doc-b', sync: failedRead })],
    'This Doc is already linked. It was not added again.',
  ],
  [
    'a re-link of a source with a read error',
    { sourceId: 'key-1', relinked: true },
    [linkedDoc('a'), sourceOf('key-1', { docId: 'doc-1', sync: failedRead })],
    'This Doc is already linked. It was not added again. RepENtitor has access to your linked Docs again.',
  ],
  [
    'a new link while a source has a read error',
    { sourceId: 'key-1', relinked: false },
    [sourceOf('b', { docId: 'doc-b', sync: failedRead })],
    'Doc linked.',
  ],
  ['an answer with a relinked that is not a boolean', { sourceId: 'key-1', relinked: 'yes' }, [linkedDoc('a')], 'Doc linked.'],
] as const)('the linkDoc answer of %s picks the message', async (_name, answer, sources, text) => {
  vi.mocked(pickerConfig).mockReturnValue(linkConfig);
  vi.mocked(pickDoc).mockResolvedValue({ docId: 'doc-1', token: 'token-1' });
  const model = fakeModel(() => Promise.resolve({ data: answer }));
  mount(fakeProfile({ status: 'present', data: withUi }, [...sources]), undefined, { status: 'loading' }, model.port);
  const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Link another Doc' });
  await act(async () => fireEvent.click(button));
  expect(within(button.closest('li') as HTMLElement).getByRole('status').textContent).toBe(text);
});

function fakeLinkModel(storeGrant: (data: unknown) => Promise<{ data: unknown }>) {
  const linkDoc = vi.fn((_data: unknown) => Promise.resolve({ data: { sourceId: 'key-1' } }));
  const store = vi.fn(storeGrant);
  const port: ModelPort = { callable: vi.fn((name: string) => (name === 'storeGrant' ? store : linkDoc)) };
  return { port, linkDoc, store };
}

function exchangeThenPick(): void {
  vi.mocked(pickDoc).mockImplementation(async (_config, exchange) => ({ docId: 'doc-1', token: await exchange('code-1') }));
}

test('the exchange of the pick calls storeGrant with the code and linkDoc gets the token it returned', async () => {
  exchangeThenPick();
  const model = fakeLinkModel(() => Promise.resolve({ data: { token: 'token-9' } }));
  openLink(model.port);
  await act(async () => fireEvent.click(linkButton()));
  expect(model.port.callable).toHaveBeenCalledWith('storeGrant', 30_000);
  expect(model.store).toHaveBeenCalledExactlyOnceWith({ code: 'code-1' });
  expect(model.linkDoc).toHaveBeenCalledExactlyOnceWith({ docId: 'doc-1', token: 'token-9' });
  expect(linkStatus().textContent).toBe('Doc linked.');
});

test('a NO_GRANT refusal of storeGrant shows the no-grant message and calls no linkDoc', async () => {
  exchangeThenPick();
  const model = fakeLinkModel(() => Promise.reject(new FunctionsError('failed-precondition', 'NO_GRANT [400]')));
  openLink(model.port);
  await act(async () => fireEvent.click(linkButton()));
  expect(model.linkDoc).not.toHaveBeenCalled();
  expect(linkStatus().textContent).toBe('Google did not give the app access. Try again and allow access.');
  expect(linkButton().disabled).toBe(false);
});

test('a storeGrant answer without a token shows the failed message and calls no linkDoc', async () => {
  exchangeThenPick();
  const model = fakeLinkModel(() => Promise.resolve({ data: {} }));
  openLink(model.port);
  await act(async () => fireEvent.click(linkButton()));
  expect(model.linkDoc).not.toHaveBeenCalled();
  expect(linkStatus().textContent).toBe('The Doc was not linked. Try again.');
});

test('the Link Doc button is busy while the link runs', async () => {
  vi.mocked(pickDoc).mockResolvedValue({ docId: 'doc-1', token: 'token-1' });
  const pending = deferred<{ data: unknown }>();
  openLink(fakeModel(() => pending.promise).port);
  await act(async () => fireEvent.click(linkButton()));
  expect(linkButton().disabled).toBe(true);
  expect(linkButton().getAttribute('aria-busy')).toBe('true');
  expect(linkStatus().textContent).toBe('Linking the Doc…');
  await act(async () => pending.resolve({ data: { sourceId: 'key-1' } }));
  expect(linkButton().disabled).toBe(false);
  expect(linkButton().getAttribute('aria-busy')).toBeNull();
  expect(linkStatus().textContent).toBe('Doc linked.');
});

test.each([
  ['permission-denied', 'NOT_EDITOR', 403, 'Only an editor can link this Doc. Ask your tutor to add you as an editor.'],
  ['already-exists', 'LINKED_ELSEWHERE', 409, 'This Doc is linked to another account.'],
  ['failed-precondition', 'SOURCE_LIMIT', 400, 'Your account has reached the limit of linked Docs.'],
  ['invalid-argument', 'NOT_A_DOC', 400, 'This file is not a Google Doc. Pick a Google Doc.'],
  ['permission-denied', 'NO_ACCESS', 403, 'The app could not open this Doc. Pick it again.'],
  ['unavailable', 'SERVICE_UNAVAILABLE', 503, 'Linking a Doc is not available right now. Try again later.'],
  ['unavailable', 'unavailable', 503, 'Linking a Doc is not available right now. Try again later.'],
  ['internal', 'DRIVE_FAILED', 500, 'The Doc was not linked. Try again.'],
  ['failed-precondition', 'NO_EMAIL', 400, 'The Doc was not linked. Try again.'],
  ['internal', 'constructor', 500, 'The Doc was not linked. Try again.'],
  ['deadline-exceeded', 'deadline-exceeded', null, 'The Doc was not linked. Try again.'],
] as const)('a %s %s refusal shows its message', async (code, message, status, text) => {
  vi.mocked(pickDoc).mockResolvedValue({ docId: 'doc-1', token: 'token-1' });
  const sdkMessage = status === null ? message : `${message} [${status}]`;
  openLink(fakeModel(() => Promise.reject(new FunctionsError(code, sdkMessage))).port);
  await act(async () => fireEvent.click(linkButton()));
  expect(linkStatus().textContent).toBe(text);
  expect(linkButton().disabled).toBe(false);
});

test('a cancelled pick calls nothing and shows nothing', async () => {
  const model = fakeModel(() => Promise.resolve({ data: {} }));
  openLink(model.port);
  await act(async () => fireEvent.click(linkButton()));
  expect(pickDoc).toHaveBeenCalledOnce();
  expect(model.request).not.toHaveBeenCalled();
  expect(linkStatus().textContent).toBe('');
});

test('a cancel after a refusal clears the message', async () => {
  vi.mocked(pickDoc).mockResolvedValueOnce({ docId: 'doc-1', token: 'token-1' });
  openLink(fakeModel(() => Promise.reject(new FunctionsError('invalid-argument', 'NOT_A_DOC [400]'))).port);
  await act(async () => fireEvent.click(linkButton()));
  expect(linkStatus().textContent).toBe('This file is not a Google Doc. Pick a Google Doc.');
  await act(async () => fireEvent.click(linkButton()));
  expect(linkStatus().textContent).toBe('');
});

test('a Picker load failure shows the failed message and calls nothing', async () => {
  vi.mocked(pickDoc).mockRejectedValue(new Error('Failed to load'));
  const model = fakeModel(() => Promise.resolve({ data: {} }));
  openLink(model.port);
  await act(async () => fireEvent.click(linkButton()));
  expect(model.request).not.toHaveBeenCalled();
  expect(linkStatus().textContent).toBe('The Doc was not linked. Try again.');
});

test('offline disables the Link Doc button and says why', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  openLink();
  const line = screen.getByText('Linking a Doc needs a connection.');
  expect(linkButton().disabled).toBe(true);
  expect(linkButton().getAttribute('aria-describedby')).toBe(line.id);
  expect(linkStatus().contains(line)).toBe(true);
  await act(async () => fireEvent.click(linkButton()));
  expect(pickDoc).not.toHaveBeenCalled();
});

test('the admin sees a Diagnostics row after Export and before Link Doc', async () => {
  vi.mocked(pickerConfig).mockReturnValue(linkConfig);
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
  expect(items.at(-4)?.contains(diagnostics)).toBe(true);
  expect(items.at(-3)?.contains(screen.getByRole('link', { name: /^Admin/ }))).toBe(true);
  expect(items.at(-2)?.contains(linkButton())).toBe(true);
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
