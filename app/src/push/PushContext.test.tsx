import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import { LanguageProvider } from '../i18n/LanguageProvider.tsx';
import { DEFAULT_REMINDERS } from '../profile/fields.ts';
import type { Reminders } from '../profile/port.ts';
import { remindersAvailable } from '../profile/reminders-available.ts';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { liveProfile, presentData } from '../test-profile.ts';
import { notificationPermission, requestNotificationPermission } from './permission.ts';
import type { Push } from './register.ts';

vi.mock('../profile/reminders-available.ts', () => ({ remindersAvailable: vi.fn(() => true) }));
vi.mock('./permission.ts', () => ({ notificationPermission: vi.fn(), requestNotificationPermission: vi.fn() }));

const storedOn: Reminders = { on: true, time: '18:30', days: [1, 3, 5] };
const setupFailed = 'Reminders could not be set up on this device. Try again later.';

let push: Push;

beforeEach(() => {
  vi.mocked(remindersAvailable).mockReturnValue(true);
  vi.mocked(notificationPermission).mockReset().mockReturnValue('granted');
  vi.mocked(requestNotificationPermission).mockReset().mockResolvedValue('granted');
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US']);
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US');
  push = { enable: vi.fn(async () => undefined), forget: vi.fn(async () => undefined), restore: vi.fn(), release: vi.fn(async () => undefined) };
});

afterEach(() => {
  vi.restoreAllMocks();
});

function mount(reminders: Reminders): (next: Reminders) => void {
  history.replaceState(null, '', '#/settings');
  const live = liveProfile({ status: 'present', data: { ...presentData, uiLanguage: 'en', reminders } });
  render(
    <LanguageProvider>
      <App learner={fakeLearner({ status: 'loading' })} auth={signedIn} profile={live.port} push={push} />
    </LanguageProvider>,
  );
  return (next) => act(() => live.emit({ status: 'present', data: { ...presentData, uiLanguage: 'en', reminders: next } }));
}

async function settle(): Promise<void> {
  await act(async () => undefined);
}

async function tapSwitch(): Promise<void> {
  await act(async () => fireEvent.click(screen.getByRole('switch', { name: 'Remind me to study' })));
}

test('it enables with reminders on, the VAPID key and permission', async () => {
  mount(storedOn);
  await settle();
  expect(push.enable).toHaveBeenCalledExactlyOnceWith('learner-1');
});

test('it does not enable with reminders off', async () => {
  mount(DEFAULT_REMINDERS);
  await settle();
  expect(push.enable).not.toHaveBeenCalled();
});

test('it does not enable without the VAPID key', async () => {
  vi.mocked(remindersAvailable).mockReturnValue(false);
  mount(storedOn);
  await settle();
  expect(push.enable).not.toHaveBeenCalled();
});

test.each(['default', 'denied', 'unsupported'] as const)('it does not enable with permission %s', async (permission) => {
  vi.mocked(notificationPermission).mockReturnValue(permission);
  mount(storedOn);
  await settle();
  expect(push.enable).not.toHaveBeenCalled();
});

test('turning reminders on in this tab enables', async () => {
  const emit = mount(DEFAULT_REMINDERS);
  await settle();
  emit(storedOn);
  await settle();
  expect(push.enable).toHaveBeenCalledExactlyOnceWith('learner-1');
});

test('a grant signal with the stored value already on enables', async () => {
  vi.mocked(notificationPermission).mockReturnValue('default');
  vi.mocked(requestNotificationPermission).mockImplementation(async () => {
    vi.mocked(notificationPermission).mockReturnValue('granted');
    return 'granted';
  });
  mount(storedOn);
  await settle();
  expect(push.enable).not.toHaveBeenCalled();
  await tapSwitch();
  await tapSwitch();
  await settle();
  expect(requestNotificationPermission).toHaveBeenCalledOnce();
  expect(push.enable).toHaveBeenCalledExactlyOnceWith('learner-1');
});

test('a failed enable after a grant signal with the stored value already on shows the toast', async () => {
  vi.mocked(push.enable).mockRejectedValue(new Error('register failed'));
  vi.mocked(notificationPermission).mockReturnValue('default');
  vi.mocked(requestNotificationPermission).mockImplementation(async () => {
    vi.mocked(notificationPermission).mockReturnValue('granted');
    return 'granted';
  });
  mount(storedOn);
  await settle();
  await tapSwitch();
  await tapSwitch();
  await settle();
  expect(push.enable).toHaveBeenCalledOnce();
  expect(await screen.findByText(setupFailed)).toBeDefined();
});

test('an already granted permission sends no grant signal', async () => {
  mount(storedOn);
  await settle();
  expect(push.enable).toHaveBeenCalledOnce();
  await tapSwitch();
  await tapSwitch();
  await settle();
  expect(requestNotificationPermission).not.toHaveBeenCalled();
  expect(push.enable).toHaveBeenCalledOnce();
});

test('a turn-on failure shows the toast', async () => {
  vi.mocked(push.enable).mockRejectedValue(new Error('register failed'));
  const emit = mount(DEFAULT_REMINDERS);
  await settle();
  emit(storedOn);
  expect(await screen.findByText(setupFailed)).toBeDefined();
});

test('a start failure shows none', async () => {
  vi.mocked(push.enable).mockRejectedValue(new Error('register failed'));
  mount(storedOn);
  await settle();
  await settle();
  expect(push.enable).toHaveBeenCalledOnce();
  expect(screen.queryByText(setupFailed)).toBeNull();
});
