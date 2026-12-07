import type { FirebaseApp } from 'firebase/app';
import { arrayRemove, arrayUnion, doc, updateDoc } from 'firebase/firestore';
import { deleteInstallations, getInstallations } from 'firebase/installations';
import { getMessaging, isSupported, onRegistered, register, unregister } from 'firebase/messaging';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createPush, firebaseMessaging, firestorePushTokens, type MessagingCalls, PUSH_KEY, type PushTokens } from './register.ts';

vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db: unknown, path: string) => ({ path })),
  updateDoc: vi.fn(async () => undefined),
  arrayUnion: vi.fn((value: string) => ({ union: value })),
  arrayRemove: vi.fn((value: string) => ({ remove: value })),
}));

vi.mock('firebase/messaging', () => ({
  getMessaging: vi.fn(() => ({ kind: 'messaging' })),
  isSupported: vi.fn(async () => true),
  register: vi.fn(async () => undefined),
  onRegistered: vi.fn(),
  unregister: vi.fn(async () => undefined),
}));

vi.mock('firebase/installations', () => ({
  getInstallations: vi.fn(() => ({ kind: 'installations' })),
  deleteInstallations: vi.fn(async () => undefined),
}));

type Fakes = {
  calls: MessagingCalls & { [K in keyof MessagingCalls]: ReturnType<typeof vi.fn> };
  load: ReturnType<typeof vi.fn>;
  tokens: { add: ReturnType<typeof vi.fn>; remove: ReturnType<typeof vi.fn> };
  emit: { id: string };
};

function fakes(): Fakes {
  const emit = { id: 'id-1' };
  let handler: ((id: string) => void) | undefined;
  const calls = {
    register: vi.fn(async () => {
      if (!handler) throw new Error('no onRegistered handler');
      handler(emit.id);
    }),
    onRegistered: vi.fn((next: (id: string) => void) => {
      handler = next;
    }),
    unregister: vi.fn(async () => undefined),
    deleteInstallations: vi.fn(async () => undefined),
  };
  return {
    calls,
    load: vi.fn(async () => calls),
    tokens: { add: vi.fn(async () => undefined), remove: vi.fn(async () => undefined) },
    emit,
  };
}

function pushWith(f: Fakes) {
  return createPush({ storage: localStorage, load: f.load as () => Promise<MessagingCalls>, tokens: f.tokens as PushTokens });
}

const stored = (): unknown => {
  const raw = localStorage.getItem(PUSH_KEY);
  return raw === null ? null : JSON.parse(raw);
};

const order = (mock: ReturnType<typeof vi.fn>): number => mock.mock.invocationCallOrder[0] ?? Number.NaN;

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test('the key is repentitor.push', () => {
  expect(PUSH_KEY).toBe('repentitor.push');
});

test('a first enable deletes the installation, registers, adds the id and stores it with the uid', async () => {
  const f = fakes();
  await pushWith(f).enable('uid-a');
  expect(f.calls.deleteInstallations).toHaveBeenCalledTimes(1);
  expect(order(f.calls.deleteInstallations)).toBeLessThan(order(f.calls.onRegistered));
  expect(order(f.calls.onRegistered)).toBeLessThan(order(f.calls.register));
  expect(f.tokens.add).toHaveBeenCalledExactlyOnceWith('uid-a', 'id-1');
  expect(f.tokens.remove).not.toHaveBeenCalled();
  expect(stored()).toEqual({ uid: 'uid-a', id: 'id-1' });
});

test('a key of another uid deletes the installation first and keeps the other id', async () => {
  localStorage.setItem(PUSH_KEY, JSON.stringify({ uid: 'uid-b', id: 'id-0' }));
  const f = fakes();
  await pushWith(f).enable('uid-a');
  expect(f.calls.deleteInstallations).toHaveBeenCalledTimes(1);
  expect(order(f.calls.deleteInstallations)).toBeLessThan(order(f.calls.register));
  expect(f.tokens.add).toHaveBeenCalledExactlyOnceWith('uid-a', 'id-1');
  expect(f.tokens.remove).not.toHaveBeenCalled();
  expect(stored()).toEqual({ uid: 'uid-a', id: 'id-1' });
});

test('an unreadable key counts as no key', async () => {
  localStorage.setItem(PUSH_KEY, 'not json');
  const f = fakes();
  await pushWith(f).enable('uid-a');
  expect(f.calls.deleteInstallations).toHaveBeenCalledTimes(1);
  expect(stored()).toEqual({ uid: 'uid-a', id: 'id-1' });
});

test('a key with fields of the wrong type counts as no key', async () => {
  localStorage.setItem(PUSH_KEY, JSON.stringify({ uid: 1, id: 'id-1' }));
  const f = fakes();
  await pushWith(f).enable('uid-a');
  expect(f.calls.deleteInstallations).toHaveBeenCalledTimes(1);
  expect(stored()).toEqual({ uid: 'uid-a', id: 'id-1' });
});

test('a storage that throws keeps enable and release working without a key', async () => {
  const broken = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('blocked');
    },
    removeItem: () => {
      throw new Error('blocked');
    },
  } as unknown as Storage;
  const f = fakes();
  const push = createPush({ storage: broken, load: f.load as () => Promise<MessagingCalls>, tokens: f.tokens as PushTokens });
  await push.enable('uid-a');
  expect(f.tokens.add).toHaveBeenCalledExactlyOnceWith('uid-a', 'id-1');
  await push.release();
  expect(f.calls.unregister).not.toHaveBeenCalled();
});

test('release resolves when the key removal throws after unregister', async () => {
  const storage = {
    getItem: () => JSON.stringify({ uid: 'uid-a', id: 'id-1' }),
    removeItem: () => {
      throw new Error('blocked');
    },
  } as unknown as Storage;
  const f = fakes();
  await createPush({ storage, load: f.load as () => Promise<MessagingCalls>, tokens: f.tokens as PushTokens }).release();
  expect(f.calls.unregister).toHaveBeenCalledTimes(1);
});

test('the same uid and id add the id again and remove nothing', async () => {
  localStorage.setItem(PUSH_KEY, JSON.stringify({ uid: 'uid-a', id: 'id-1' }));
  const f = fakes();
  await pushWith(f).enable('uid-a');
  expect(f.calls.deleteInstallations).not.toHaveBeenCalled();
  expect(f.calls.register).toHaveBeenCalledTimes(1);
  expect(f.tokens.add).toHaveBeenCalledExactlyOnceWith('uid-a', 'id-1');
  expect(f.tokens.remove).not.toHaveBeenCalled();
  expect(stored()).toEqual({ uid: 'uid-a', id: 'id-1' });
});

test('a changed id adds the new id, then removes the old one and stores the new id', async () => {
  localStorage.setItem(PUSH_KEY, JSON.stringify({ uid: 'uid-a', id: 'id-0' }));
  const f = fakes();
  await pushWith(f).enable('uid-a');
  expect(f.calls.deleteInstallations).not.toHaveBeenCalled();
  expect(f.tokens.add).toHaveBeenCalledExactlyOnceWith('uid-a', 'id-1');
  expect(f.tokens.remove).toHaveBeenCalledExactlyOnceWith('uid-a', 'id-0');
  expect(order(f.tokens.add)).toBeLessThan(order(f.tokens.remove));
  expect(stored()).toEqual({ uid: 'uid-a', id: 'id-1' });
});

test('two concurrent enable calls load and register once', async () => {
  const f = fakes();
  const push = pushWith(f);
  const first = push.enable('uid-a');
  const second = push.enable('uid-a');
  await Promise.all([first, second]);
  expect(f.load).toHaveBeenCalledTimes(1);
  expect(f.calls.register).toHaveBeenCalledTimes(1);
  expect(f.calls.onRegistered).toHaveBeenCalledTimes(1);
});

test('a later enable sets no second handler and applies the id for the latest uid', async () => {
  const f = fakes();
  const push = pushWith(f);
  await push.enable('uid-a');
  await push.enable('uid-b');
  expect(f.load).toHaveBeenCalledTimes(1);
  expect(f.calls.onRegistered).toHaveBeenCalledTimes(1);
  expect(f.calls.register).toHaveBeenCalledTimes(2);
  expect(f.calls.deleteInstallations).toHaveBeenCalledTimes(2);
  expect(f.tokens.add).toHaveBeenLastCalledWith('uid-b', 'id-1');
  expect(stored()).toEqual({ uid: 'uid-b', id: 'id-1' });
});

test('a failed load is retried by the next enable', async () => {
  const f = fakes();
  f.load.mockRejectedValueOnce(new Error('offline'));
  const push = pushWith(f);
  await expect(push.enable('uid-a')).rejects.toThrow('offline');
  await push.enable('uid-a');
  expect(f.load).toHaveBeenCalledTimes(2);
  expect(stored()).toEqual({ uid: 'uid-a', id: 'id-1' });
});

test('a rejected register rejects enable and stores no key', async () => {
  const f = fakes();
  f.calls.register.mockRejectedValueOnce(new Error('permission-blocked'));
  await expect(pushWith(f).enable('uid-a')).rejects.toThrow('permission-blocked');
  expect(f.tokens.add).not.toHaveBeenCalled();
  expect(stored()).toBeNull();
});

test('an enable whose token write never resolves still stores the key', async () => {
  const f = fakes();
  f.tokens.add.mockReturnValue(new Promise(() => undefined));
  await pushWith(f).enable('uid-a');
  expect(stored()).toEqual({ uid: 'uid-a', id: 'id-1' });
});

test('a rejected token write does not reject enable', async () => {
  localStorage.setItem(PUSH_KEY, JSON.stringify({ uid: 'uid-a', id: 'id-0' }));
  const f = fakes();
  f.tokens.add.mockRejectedValue(new Error('denied'));
  f.tokens.remove.mockRejectedValue(new Error('denied'));
  await pushWith(f).enable('uid-a');
  expect(stored()).toEqual({ uid: 'uid-a', id: 'id-1' });
});

test('release with no key resolves and does not load messaging', async () => {
  const f = fakes();
  await pushWith(f).release();
  expect(f.load).not.toHaveBeenCalled();
});

test('release unregisters and removes the key only after unregister resolves', async () => {
  localStorage.setItem(PUSH_KEY, JSON.stringify({ uid: 'uid-a', id: 'id-1' }));
  const f = fakes();
  let finish = (): void => undefined;
  f.calls.unregister.mockReturnValue(
    new Promise<void>((resolve) => {
      finish = resolve;
    }),
  );
  const released = pushWith(f).release();
  await vi.waitFor(() => expect(f.calls.unregister).toHaveBeenCalledTimes(1));
  expect(stored()).toEqual({ uid: 'uid-a', id: 'id-1' });
  finish();
  await released;
  expect(stored()).toBeNull();
});

test('a rejected unregister keeps the key and rejects release', async () => {
  localStorage.setItem(PUSH_KEY, JSON.stringify({ uid: 'uid-a', id: 'id-1' }));
  const f = fakes();
  f.calls.unregister.mockRejectedValue(new Error('offline'));
  await expect(pushWith(f).release()).rejects.toThrow('offline');
  expect(stored()).toEqual({ uid: 'uid-a', id: 'id-1' });
});

test('release removes an unreadable key after unregister', async () => {
  localStorage.setItem(PUSH_KEY, 'not json');
  const f = fakes();
  await pushWith(f).release();
  expect(f.calls.unregister).toHaveBeenCalledTimes(1);
  expect(stored()).toBeNull();
});

test('forget removes the id of the stored uid, marks the key and loads no messaging', async () => {
  localStorage.setItem(PUSH_KEY, JSON.stringify({ uid: 'uid-a', id: 'id-1' }));
  const f = fakes();
  await pushWith(f).forget('uid-a');
  expect(f.tokens.remove).toHaveBeenCalledExactlyOnceWith('uid-a', 'id-1');
  expect(f.load).not.toHaveBeenCalled();
  expect(stored()).toEqual({ uid: 'uid-a', id: 'id-1', removed: true });
});

test('forget marks the key before the write resolves and returns the write', async () => {
  localStorage.setItem(PUSH_KEY, JSON.stringify({ uid: 'uid-a', id: 'id-1' }));
  const f = fakes();
  f.tokens.remove.mockRejectedValue(new Error('denied'));
  const forgotten = pushWith(f).forget('uid-a');
  expect(stored()).toEqual({ uid: 'uid-a', id: 'id-1', removed: true });
  await expect(forgotten).rejects.toThrow('denied');
});

test('forget of another uid writes nothing and keeps the key', async () => {
  localStorage.setItem(PUSH_KEY, JSON.stringify({ uid: 'uid-b', id: 'id-1' }));
  const f = fakes();
  await pushWith(f).forget('uid-a');
  expect(f.tokens.remove).not.toHaveBeenCalled();
  expect(stored()).toEqual({ uid: 'uid-b', id: 'id-1' });
});

test('forget with no key writes nothing', async () => {
  const f = fakes();
  await pushWith(f).forget('uid-a');
  expect(f.tokens.remove).not.toHaveBeenCalled();
  expect(stored()).toBeNull();
});

test('an enable of the same uid after forget adds the id back and clears the mark', async () => {
  localStorage.setItem(PUSH_KEY, JSON.stringify({ uid: 'uid-a', id: 'id-1' }));
  const f = fakes();
  const push = pushWith(f);
  await push.forget('uid-a');
  await push.enable('uid-a');
  expect(f.calls.deleteInstallations).not.toHaveBeenCalled();
  expect(f.tokens.add).toHaveBeenCalledExactlyOnceWith('uid-a', 'id-1');
  expect(stored()).toEqual({ uid: 'uid-a', id: 'id-1' });
});

test('restore adds the id of a forgotten key back and clears the mark without loading messaging', () => {
  localStorage.setItem(PUSH_KEY, JSON.stringify({ uid: 'uid-a', id: 'id-1', removed: true }));
  const f = fakes();
  pushWith(f).restore('uid-a');
  expect(f.tokens.add).toHaveBeenCalledExactlyOnceWith('uid-a', 'id-1');
  expect(f.tokens.remove).not.toHaveBeenCalled();
  expect(f.load).not.toHaveBeenCalled();
  expect(stored()).toEqual({ uid: 'uid-a', id: 'id-1' });
});

test('restore with a rejected token write still clears the mark', async () => {
  localStorage.setItem(PUSH_KEY, JSON.stringify({ uid: 'uid-a', id: 'id-1', removed: true }));
  const f = fakes();
  f.tokens.add.mockRejectedValue(new Error('denied'));
  pushWith(f).restore('uid-a');
  await Promise.resolve();
  expect(stored()).toEqual({ uid: 'uid-a', id: 'id-1' });
});

test.each([
  ['no key', null],
  ['a key of another uid', { uid: 'uid-b', id: 'id-1', removed: true }],
  ['a key with no mark', { uid: 'uid-a', id: 'id-1' }],
])('restore with %s writes nothing', (_name, key) => {
  if (key !== null) localStorage.setItem(PUSH_KEY, JSON.stringify(key));
  const f = fakes();
  pushWith(f).restore('uid-a');
  expect(f.tokens.add).not.toHaveBeenCalled();
  expect(f.tokens.remove).not.toHaveBeenCalled();
  expect(stored()).toEqual(key);
});

test('the Firestore adapter writes arrayUnion and arrayRemove to accounts/{uid}', async () => {
  const db = { kind: 'db' } as unknown as Parameters<typeof firestorePushTokens>[0];
  const tokens = firestorePushTokens(db);
  await tokens.add('uid-a', 'id-1');
  await tokens.remove('uid-a', 'id-0');
  expect(doc).toHaveBeenCalledWith(db, 'accounts/uid-a');
  expect(arrayUnion).toHaveBeenCalledWith('id-1');
  expect(arrayRemove).toHaveBeenCalledWith('id-0');
  expect(updateDoc).toHaveBeenNthCalledWith(1, { path: 'accounts/uid-a' }, { pushTokens: { union: 'id-1' } });
  expect(updateDoc).toHaveBeenNthCalledWith(2, { path: 'accounts/uid-a' }, { pushTokens: { remove: 'id-0' } });
});

const worker = { kind: 'worker-registration' };

test('the messaging adapter passes the VAPID key and the worker registration to register', async () => {
  vi.stubGlobal('navigator', { serviceWorker: { ready: Promise.resolve(worker) } });
  const app = { kind: 'app' } as unknown as FirebaseApp;
  const calls = await firebaseMessaging(app, 'vapid-key')();
  await calls.register();
  expect(getMessaging).toHaveBeenCalledWith(app);
  expect(register).toHaveBeenCalledWith({ kind: 'messaging' }, { vapidKey: 'vapid-key', serviceWorkerRegistration: worker });
});

test('the messaging adapter passes the handler and unregister to the messaging instance', async () => {
  const calls = await firebaseMessaging({} as FirebaseApp, 'vapid-key')();
  const handler = vi.fn();
  calls.onRegistered(handler);
  await calls.unregister();
  expect(onRegistered).toHaveBeenCalledWith({ kind: 'messaging' }, handler);
  expect(unregister).toHaveBeenCalledWith({ kind: 'messaging' });
});

test('the messaging adapter rejects the load and gets no messaging instance in an unsupported browser', async () => {
  vi.mocked(isSupported).mockResolvedValueOnce(false);
  await expect(firebaseMessaging({} as FirebaseApp, 'vapid-key')()).rejects.toThrow('messaging/unsupported-browser');
  expect(getMessaging).not.toHaveBeenCalled();
});

test('the messaging adapter deletes the installation of the app', async () => {
  const app = { kind: 'app' } as unknown as FirebaseApp;
  const calls = await firebaseMessaging(app, 'vapid-key')();
  await calls.deleteInstallations();
  expect(getInstallations).toHaveBeenCalledWith(app);
  expect(deleteInstallations).toHaveBeenCalledWith({ kind: 'installations' });
});
