import { expect, test } from 'vitest';
import { fakeWorkbox } from './fake-workbox.ts';
import { createUpdater } from './update.ts';

function setup(sessionActive: boolean) {
  const fake = fakeWorkbox();
  const session = { active: sessionActive };
  let reloads = 0;
  const updater = createUpdater({
    wb: fake.wb,
    isSessionActive: () => session.active,
    reload: () => {
      reloads += 1;
    },
  });
  return { fake, session, updater, reloads: () => reloads };
}

test('a takeover reloads a tab without a session', () => {
  const { fake, reloads } = setup(false);
  fake.emit('controlling', true);
  expect(reloads()).toBe(1);
});

test('a takeover waits in a tab with a session and reloads when it ends', () => {
  const { fake, session, updater, reloads } = setup(true);
  fake.emit('controlling', true);
  expect(reloads()).toBe(0);
  session.active = false;
  updater.sessionEnded();
  expect(reloads()).toBe(1);
});

test('the end of a session without a takeover does not reload', () => {
  const { updater, reloads } = setup(false);
  updater.sessionEnded();
  expect(reloads()).toBe(0);
});

test('the first worker taking control does not reload', () => {
  const { fake, reloads } = setup(false);
  fake.emit('controlling', false);
  expect(reloads()).toBe(0);
});

test('accept asks the waiting worker to skip waiting', () => {
  const { fake, updater } = setup(false);
  updater.accept();
  expect(fake.skipWaitingCalls()).toBe(1);
});

test('a waiting worker notifies the listeners', () => {
  const { fake, updater } = setup(false);
  let heard = 0;
  updater.onWaiting(() => {
    heard += 1;
  });
  fake.emit('waiting');
  expect(heard).toBe(1);
});

test('a late listener hears a worker that already waits', () => {
  const { fake, updater } = setup(false);
  fake.emit('waiting');
  let heard = 0;
  updater.onWaiting(() => {
    heard += 1;
  });
  expect(heard).toBe(1);
});
