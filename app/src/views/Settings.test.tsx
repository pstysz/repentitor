import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import { LanguageProvider } from '../i18n/LanguageProvider.tsx';
import { createPerfOptIn, PERF_KEY, type PerfControl, type PerfOptIn } from '../perf/opt-in.ts';
import { DEFAULT_REMINDERS } from '../profile/fields.ts';
import type { ProfilePort, Reminders } from '../profile/port.ts';
import { remindersAvailable } from '../profile/reminders-available.ts';
import { notificationPermission, requestNotificationPermission } from '../push/permission.ts';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, liveProfile, presentData } from '../test-profile.ts';

vi.mock('../profile/reminders-available.ts', () => ({ remindersAvailable: vi.fn(() => true) }));
vi.mock('../push/permission.ts', () => ({ notificationPermission: vi.fn(), requestNotificationPermission: vi.fn() }));

const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];
const WEDNESDAY_1830 = Date.UTC(2027, 0, 13, 17, 30);
const storedOn: Reminders = { on: true, time: '18:30', days: [1, 3, 5], nextAt: WEDNESDAY_1830 };
const hint = 'Sends load and network times to Google Firebase, with a device ID and your IP address. Applies to this device only.';
const remindersHint = 'A push with your streak, due cards and tricky tasks.';
const blockedTitle = 'Notifications are blocked';
const blockedText = 'Reminders stay off. Allow notifications, then turn reminders on again.';
const browserStep = 'In a browser: open the site settings next to the address bar and set Notifications to Allow.';
const appStep = 'In the Home Screen app on an iPhone: open Settings, then Notifications, then RepENtitor, and turn on Allow Notifications.';
const unsupportedText = 'This browser cannot show reminders. On iPhone, turn them on in the Home Screen app.';

let port: ProfilePort;

beforeEach(() => {
  vi.mocked(remindersAvailable).mockReturnValue(true);
  vi.mocked(notificationPermission).mockReset().mockReturnValue('granted');
  vi.mocked(requestNotificationPermission).mockReset().mockResolvedValue('granted');
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US']);
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(Date.UTC(2027, 0, 13, 9, 0));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function mount(reminders: Reminders = DEFAULT_REMINDERS, perf?: PerfOptIn, uiLanguage: 'en' | 'pl' = 'en'): void {
  history.replaceState(null, '', '#/settings');
  port = fakeProfile({ status: 'present', data: { ...presentData, uiLanguage, reminders } });
  render(
    <LanguageProvider>
      <App learner={fakeLearner({ status: 'loading' })} auth={signedIn} profile={port} perf={perf} />
    </LanguageProvider>,
  );
}

function mountLive(reminders: Reminders): (next: Reminders) => void {
  history.replaceState(null, '', '#/settings');
  const live = liveProfile({ status: 'present', data: { ...presentData, uiLanguage: 'en', reminders } });
  port = live.port;
  render(
    <LanguageProvider>
      <App learner={fakeLearner({ status: 'loading' })} auth={signedIn} profile={port} />
    </LanguageProvider>,
  );
  return (next) => act(() => live.emit({ status: 'present', data: { ...presentData, uiLanguage: 'en', reminders: next } }));
}

function openWithPerf(): PerfControl {
  localStorage.clear();
  const control: PerfControl = { instrumentationEnabled: true, dataCollectionEnabled: true };
  mount(DEFAULT_REMINDERS, createPerfOptIn({ storage: localStorage, load: () => Promise.resolve(control) }));
  return control;
}

const remindSwitch = (): HTMLInputElement => screen.getByRole<HTMLInputElement>('switch', { name: 'Remind me to study' });
const perfToggle = (): HTMLInputElement => screen.getByRole<HTMLInputElement>('switch', { name: 'Share performance data' });
const save = (): HTMLButtonElement => screen.getByRole<HTMLButtonElement>('button', { name: 'Save' });
const timeField = (): HTMLInputElement => screen.getByLabelText<HTMLInputElement>('Time');
const daysGroup = (): HTMLElement => screen.getByRole('group', { name: 'Days' });
const setTime = (value: string): void => {
  fireEvent.change(timeField(), { target: { value } });
};

async function clickSave(): Promise<void> {
  await act(async () => fireEvent.click(save()));
}

async function tapSwitch(): Promise<void> {
  await act(async () => fireEvent.click(remindSwitch()));
}

function expectHint(): void {
  const help = screen.getByText(remindersHint);
  expect(help.id).not.toBe('');
  expect(remindSwitch().getAttribute('aria-describedby')).toBe(help.id);
}

function expectBlockedNotice(): void {
  const region = screen.getByText(blockedTitle).closest<HTMLElement>('[aria-live="polite"]');
  if (region === null) throw new Error('the notice is outside a live region');
  expect(within(region).getByText(blockedText)).toBeDefined();
  expect(
    within(region)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toEqual([browserStep, appStep]);
  expect(within(region).getByText('In a browser:').tagName).toBe('STRONG');
  expect(within(region).getByText('In the Home Screen app on an iPhone:').tagName).toBe('STRONG');
  expectHint();
  expect(remindSwitch().checked).toBe(false);
  expect(save()).toBeDefined();
}

describe('Reminders editor: on or off, weekdays, time, next check', () => {
  test('the view shows the band, both sections and the opt-in', () => {
    openWithPerf();
    const band = screen.getByRole('banner');
    expect(within(band).getByRole('heading', { name: 'Settings' })).toBeDefined();
    expect(within(band).getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('#/profile');
    expect(screen.getByRole('heading', { level: 2, name: 'Reminders' })).toBeDefined();
    expect(screen.getByRole('heading', { level: 2, name: 'Performance data' })).toBeDefined();
    expect(perfToggle()).toBeDefined();
  });

  test('off hides days, time and the next reminder', () => {
    mount();
    expect(remindSwitch().checked).toBe(false);
    expect(screen.queryByRole('group', { name: 'Days' })).toBeNull();
    expect(screen.queryByLabelText('Time')).toBeNull();
    expect(screen.queryByText(/Next reminder/)).toBeNull();
    expect(save()).toBeDefined();
  });

  test('on shows seven day toggles, the time and the next reminder', () => {
    mount(storedOn);
    expect(remindSwitch().checked).toBe(true);
    const toggles = within(daysGroup()).getAllByRole('button');
    expect(toggles.map((toggle) => toggle.textContent)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    expect(toggles.map((toggle) => toggle.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'true', 'false', 'true', 'false', 'false']);
    expect(timeField().value).toBe('18:30');
    expect(timeField().getAttribute('step')).toBe('300');
    expect(screen.getByText('Your time zone: Europe/Berlin. Next reminder: Wednesday, 18:30.')).toBeDefined();
  });

  test('the day toggles are named by their label and the full weekday', () => {
    mount(storedOn);
    const names = within(daysGroup())
      .getAllByRole('button')
      .map((toggle) => toggle.getAttribute('aria-label'));
    expect(names).toEqual(['Mon, Monday', 'Tue, Tuesday', 'Wed, Wednesday', 'Thu, Thursday', 'Fri, Friday', 'Sat, Saturday', 'Sun, Sunday']);
    expect(within(daysGroup()).getByRole('button', { name: 'Mon, Monday' }).textContent).toBe('Mon');
  });

  test('only a selected day shows the check mark', () => {
    mount(storedOn);
    const toggles = within(daysGroup()).getAllByRole('button');
    expect(toggles.map((toggle) => toggle.querySelector('svg') !== null)).toEqual([true, false, true, false, true, false, false]);
    expect(toggles[0]?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    fireEvent.click(within(daysGroup()).getByRole('button', { name: 'Tue, Tuesday' }));
    expect(within(daysGroup()).getByRole('button', { name: 'Tue, Tuesday' }).querySelector('svg')).not.toBeNull();
    fireEvent.click(within(daysGroup()).getByRole('button', { name: 'Mon, Monday' }));
    expect(within(daysGroup()).getByRole('button', { name: 'Mon, Monday' }).querySelector('svg')).toBeNull();
  });

  test('the Polish day toggles come from the catalog', () => {
    mount(storedOn, undefined, 'pl');
    const toggles = within(screen.getByRole('group', { name: 'Dni' })).getAllByRole('button');
    expect(toggles.map((toggle) => toggle.textContent)).toEqual(['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd']);
    expect(toggles[0]?.getAttribute('aria-label')).toBe('Pn, poniedziałek');
  });

  test('turning the switch off before Save hides the next reminder', () => {
    mount(storedOn);
    fireEvent.click(remindSwitch());
    expect(screen.queryByText(/Next reminder/)).toBeNull();
  });

  test('save writes the whole map with the language and the next time', async () => {
    mount();
    fireEvent.click(remindSwitch());
    setTime('18:30');
    await clickSave();
    expect(port.setReminders).toHaveBeenCalledExactlyOnceWith('learner-1', {
      on: true,
      time: '18:30',
      days: ALL_DAYS,
      language: 'en',
      nextAt: WEDNESDAY_1830,
    });
    expect(await screen.findByText('Changes saved.')).toBeDefined();
  });

  test('save while off writes no next time', async () => {
    mount(storedOn);
    fireEvent.click(remindSwitch());
    await clickSave();
    expect(port.setReminders).toHaveBeenCalledExactlyOnceWith('learner-1', { on: false, time: '18:30', days: [1, 3, 5], language: 'en' });
    expect(vi.mocked(port.setReminders).mock.calls[0]?.[1]).not.toHaveProperty('nextAt');
  });

  test('an empty time while on saves the stored time', async () => {
    mount(storedOn);
    setTime('');
    await clickSave();
    expect(port.setReminders).toHaveBeenCalledExactlyOnceWith('learner-1', {
      on: true,
      time: '18:30',
      days: [1, 3, 5],
      language: 'en',
      nextAt: WEDNESDAY_1830,
    });
    expect(timeField().value).toBe('18:30');
  });

  test('an empty time while off saves the stored time', async () => {
    mount(storedOn);
    setTime('');
    fireEvent.click(remindSwitch());
    await clickSave();
    expect(port.setReminders).toHaveBeenCalledExactlyOnceWith('learner-1', { on: false, time: '18:30', days: [1, 3, 5], language: 'en' });
    expect(vi.mocked(port.setReminders).mock.calls[0]?.[1]).not.toHaveProperty('nextAt');
  });

  test('an off-step time saves rounded down', async () => {
    mount({ on: true, time: '19:00', days: ALL_DAYS });
    setTime('18:32');
    await clickSave();
    expect(port.setReminders).toHaveBeenCalledExactlyOnceWith('learner-1', {
      on: true,
      time: '18:30',
      days: ALL_DAYS,
      language: 'en',
      nextAt: WEDNESDAY_1830,
    });
    expect(timeField().value).toBe('18:30');
  });

  test('on with no weekday is refused', async () => {
    mount({ on: true, time: '19:00', days: ALL_DAYS });
    for (const toggle of within(daysGroup()).getAllByRole('button')) fireEvent.click(toggle);
    await clickSave();
    const error = screen.getByText('Pick at least one day.');
    expect(error.id).not.toBe('');
    expect(daysGroup().getAttribute('aria-describedby')).toBe(error.id);
    expect(port.setReminders).not.toHaveBeenCalled();
  });

  test('the refused Save is announced', async () => {
    mount({ on: true, time: '19:00', days: ALL_DAYS });
    for (const toggle of within(daysGroup()).getAllByRole('button')) fireEvent.click(toggle);
    await clickSave();
    expect(within(screen.getByRole('alert')).getByText('Pick at least one day.')).toBeDefined();
  });

  test('a newer snapshot reaches an untouched editor', async () => {
    const emit = mountLive({ on: true, time: '18:30', days: [1, 3] });
    emit({ on: true, time: '18:30', days: [2, 4] });
    await clickSave();
    expect(port.setReminders).toHaveBeenCalledExactlyOnceWith('learner-1', expect.objectContaining({ days: [2, 4] }));
  });

  test('unsaved edits survive a newer snapshot', async () => {
    const emit = mountLive({ on: true, time: '18:30', days: [1, 3] });
    setTime('07:00');
    emit({ on: true, time: '18:30', days: [2, 4] });
    await clickSave();
    expect(port.setReminders).toHaveBeenCalledExactlyOnceWith('learner-1', expect.objectContaining({ time: '07:00', days: [2, 4] }));
  });

  test('a failed save says so', async () => {
    mount(storedOn);
    vi.mocked(port.setReminders).mockRejectedValue(new Error('denied'));
    await clickSave();
    expect(await screen.findByText('Your changes were not saved. Try again.')).toBeDefined();
  });

  test('not available disables the switch with the reason', () => {
    vi.mocked(remindersAvailable).mockReturnValue(false);
    mount(storedOn);
    expect(remindSwitch().disabled).toBe(true);
    const reason = screen.getByText('Reminders are not available yet.');
    expect(reason.id).not.toBe('');
    expect(remindSwitch().getAttribute('aria-describedby')).toBe(reason.id);
    expect(screen.queryByRole('group', { name: 'Days' })).toBeNull();
    expect(screen.queryByLabelText('Time')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });

  test('not available hides the next reminder', () => {
    vi.mocked(remindersAvailable).mockReturnValue(false);
    mount(storedOn);
    expect(screen.queryByText(/Next reminder/)).toBeNull();
  });

  test('granted permission turns the switch on with no request', async () => {
    mount();
    await tapSwitch();
    expect(remindSwitch().checked).toBe(true);
    expect(requestNotificationPermission).not.toHaveBeenCalled();
  });

  test('a permission not yet asked is requested from the tap, then the switch turns on', async () => {
    vi.mocked(notificationPermission).mockReturnValue('default');
    mount();
    await tapSwitch();
    expect(requestNotificationPermission).toHaveBeenCalledOnce();
    expect(remindSwitch().checked).toBe(true);
    expect(daysGroup()).toBeDefined();
  });

  test.each(['denied', 'default'] as const)('a request answered %s keeps the switch off and says how to allow it', async (answer) => {
    vi.mocked(notificationPermission).mockReturnValue('default');
    vi.mocked(requestNotificationPermission).mockResolvedValue(answer);
    mount();
    await tapSwitch();
    expect(remindSwitch().checked).toBe(false);
    expect(screen.queryByRole('group', { name: 'Days' })).toBeNull();
    expectBlockedNotice();
  });

  test('a denied permission shows how to allow it with no request', async () => {
    vi.mocked(notificationPermission).mockReturnValue('denied');
    mount();
    await tapSwitch();
    expect(requestNotificationPermission).not.toHaveBeenCalled();
    expectBlockedNotice();
  });

  test('the note container is the live region and the hint is not', async () => {
    vi.mocked(notificationPermission).mockReturnValue('denied');
    mount();
    const live = screen.getByRole('switch', { name: 'Remind me to study' }).closest('form')?.querySelectorAll('[aria-live]');
    expect(live).toHaveLength(1);
    const region = live?.[0];
    expect(region?.getAttribute('aria-live')).toBe('polite');
    expect(region?.textContent).toBe('');
    expect(screen.getByText(remindersHint).hasAttribute('aria-live')).toBe(false);
    await tapSwitch();
    expect(region?.textContent).toContain(blockedTitle);
    expect(region?.contains(screen.getByText(remindersHint))).toBe(false);
  });

  test('without the Notification API the tap points to the Home Screen app', async () => {
    vi.mocked(notificationPermission).mockReturnValue('unsupported');
    mount();
    expect(remindSwitch().disabled).toBe(false);
    await tapSwitch();
    expect(requestNotificationPermission).not.toHaveBeenCalled();
    expect(remindSwitch().checked).toBe(false);
    expect(screen.getByText(unsupportedText).closest('[aria-live="polite"]')).not.toBeNull();
    expect(screen.queryByText(blockedTitle)).toBeNull();
    expectHint();
  });

  test('turning the switch off asks nothing', async () => {
    vi.mocked(notificationPermission).mockReturnValue('default');
    mount(storedOn);
    await tapSwitch();
    expect(requestNotificationPermission).not.toHaveBeenCalled();
    expect(remindSwitch().checked).toBe(false);
  });

  test('without an opt-in the Performance data section is absent', () => {
    mount();
    expect(screen.queryByRole('heading', { name: 'Performance data' })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Share performance data' })).toBeNull();
  });

  test('the opt-in shows off by default', () => {
    openWithPerf();
    expect(perfToggle().checked).toBe(false);
    expect(screen.getByText(hint)).toBeDefined();
  });

  test('the toggle is described by its hint', () => {
    openWithPerf();
    const help = screen.getByText(hint);
    expect(help.id).not.toBe('');
    expect(perfToggle().getAttribute('aria-describedby')).toBe(help.id);
  });

  test('a click on the toggle stores the opt-in', async () => {
    openWithPerf();
    await act(async () => fireEvent.click(perfToggle()));
    expect(localStorage.getItem(PERF_KEY)).toBe('1');
    expect(perfToggle().checked).toBe(true);
  });

  test('a second click turns both flags off', async () => {
    const control = openWithPerf();
    await act(async () => fireEvent.click(perfToggle()));
    await act(async () => fireEvent.click(perfToggle()));
    expect(localStorage.getItem(PERF_KEY)).toBeNull();
    expect(control).toEqual({ instrumentationEnabled: false, dataCollectionEnabled: false });
  });

  test('the opt-in saves on its own', async () => {
    openWithPerf();
    await act(async () => fireEvent.click(perfToggle()));
    expect(localStorage.getItem(PERF_KEY)).toBe('1');
    expect(port.setReminders).not.toHaveBeenCalled();
  });
});

describe('Heartbeat database section', () => {
  test('it is the third section, after Performance data', () => {
    openWithPerf();
    const headings = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
    expect(headings).toEqual(['Reminders', 'Performance data', 'Heartbeat database']);
  });

  test('it shows with no performance opt-in', () => {
    mount();
    expect(screen.getByRole('heading', { level: 2, name: 'Heartbeat database' })).toBeDefined();
  });

  test('it holds the help and the withdraw button', () => {
    mount();
    expect(screen.getByText(/Withdrawing deletes it and returns to the first screen\./)).toBeDefined();
    expect(screen.getByRole('button', { name: 'Withdraw consent' })).toBeDefined();
  });

  test('it reads in Polish', () => {
    mount(DEFAULT_REMINDERS, undefined, 'pl');
    expect(screen.getByRole('heading', { level: 2, name: 'Baza heartbeat' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Wycofaj zgodę' })).toBeDefined();
  });
});
