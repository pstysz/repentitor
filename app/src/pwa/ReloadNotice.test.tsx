import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { navigate } from 'wouter/use-hash-location';
import { SessionProvider, useSession } from '../session.tsx';
import { fakeWorkbox } from './fake-workbox.ts';
import { ReloadNotice } from './ReloadNotice.tsx';
import { createUpdater } from './update.ts';

let setActive: ((active: boolean) => void) | undefined;

function Probe(): null {
  setActive = useSession().setActive;
  return null;
}

function setup() {
  const fake = fakeWorkbox();
  let sessionActive = false;
  let reloads = 0;
  const updater = createUpdater({
    wb: fake.wb,
    isSessionActive: () => sessionActive,
    reload: () => {
      reloads += 1;
    },
  });
  render(
    <SessionProvider>
      <Probe />
      <ReloadNotice
        updater={updater}
        setSessionActive={(active) => {
          sessionActive = active;
        }}
      />
    </SessionProvider>,
  );
  return { fake, reloads: () => reloads };
}

test('the reload notice waits until the session ends', () => {
  const { fake } = setup();
  act(() => setActive?.(true));
  act(() => fake.emit('waiting'));
  expect(screen.queryByText('A new version is ready.')).toBeNull();
  act(() => setActive?.(false));
  expect(screen.getByText('A new version is ready.')).toBeDefined();
});

test('the reload button hands control to the new worker', () => {
  const { fake, reloads } = setup();
  act(() => fake.emit('waiting'));
  fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
  expect(fake.skipWaitingCalls()).toBe(1);
  fake.emit('controlling', true);
  expect(reloads()).toBe(1);
});

test('a takeover during a session reloads once the session ends', () => {
  const { fake, reloads } = setup();
  act(() => setActive?.(true));
  fake.emit('controlling', true);
  expect(reloads()).toBe(0);
  act(() => setActive?.(false));
  expect(reloads()).toBe(1);
});

test('a takeover during a session reloads after a route change', () => {
  history.replaceState(null, '', '#/training');
  const { fake, reloads } = setup();
  act(() => setActive?.(true));
  fake.emit('controlling', true);
  expect(reloads()).toBe(0);
  act(() => navigate('/review'));
  expect(reloads()).toBe(1);
});

test('the reload notice speaks through a live region that exists before the update', () => {
  const { fake } = setup();
  const region = screen.getByRole('status');
  expect(region.textContent).toBe('');
  act(() => fake.emit('waiting'));
  expect(screen.getByRole('status')).toBe(region);
  expect(region.textContent).toContain('A new version is ready.');
});
