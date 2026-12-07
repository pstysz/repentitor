import { accountPath } from '@repentitor/core/store/paths';
import type { FirebaseApp } from 'firebase/app';
import { arrayRemove, arrayUnion, doc, type Firestore, updateDoc } from 'firebase/firestore';

export const PUSH_KEY = 'repentitor.push';

export type MessagingCalls = {
  register(): Promise<void>;
  onRegistered(handler: (id: string) => void): void;
  unregister(): Promise<void>;
  deleteInstallations(): Promise<void>;
};

export type PushTokens = { add(uid: string, id: string): Promise<void>; remove(uid: string, id: string): Promise<void> };

export type Push = {
  enable(uid: string): Promise<void>;
  forget(uid: string): Promise<void>;
  restore(uid: string): void;
  release(): Promise<void>;
};

type PushKey = { uid: string; id: string; removed?: true };

export function createPush({ storage, load, tokens }: { storage: Storage; load: () => Promise<MessagingCalls>; tokens: PushTokens }): Push {
  let loading: Promise<MessagingCalls> | undefined;
  let enabling: Promise<void> | undefined;
  let handlerSet = false;
  let latestUid = '';

  const messaging = (): Promise<MessagingCalls> =>
    (loading ??= load().catch((error: unknown) => {
      loading = undefined;
      throw error;
    }));

  function raw(): string | null {
    try {
      return storage.getItem(PUSH_KEY);
    } catch {
      return null;
    }
  }

  function readKey(): PushKey | undefined {
    const value = raw();
    if (value === null) return undefined;
    try {
      const { uid, id, removed } = JSON.parse(value) as Record<string, unknown>;
      if (typeof uid !== 'string' || typeof id !== 'string') return undefined;
      return removed === true ? { uid, id, removed } : { uid, id };
    } catch {
      return undefined;
    }
  }

  function writeKey(key: PushKey): void {
    try {
      storage.setItem(PUSH_KEY, JSON.stringify(key));
    } catch {}
  }

  const started = (write: Promise<void>): void => {
    write.catch(() => undefined);
  };

  function apply(id: string): void {
    const uid = latestUid;
    const key = readKey();
    started(tokens.add(uid, id));
    if (key?.uid === uid && key.id !== id) started(tokens.remove(uid, key.id));
    writeKey({ uid, id });
  }

  async function register(): Promise<void> {
    const calls = await messaging();
    if (readKey()?.uid !== latestUid) await calls.deleteInstallations();
    if (!handlerSet) {
      calls.onRegistered(apply);
      handlerSet = true;
    }
    await calls.register();
  }

  return {
    enable(uid) {
      latestUid = uid;
      enabling ??= register().finally(() => {
        enabling = undefined;
      });
      return enabling;
    },
    forget(uid) {
      const key = readKey();
      if (key?.uid !== uid) return Promise.resolve();
      writeKey({ uid, id: key.id, removed: true });
      return tokens.remove(uid, key.id);
    },
    restore(uid) {
      const key = readKey();
      if (key?.uid !== uid || !key.removed) return;
      writeKey({ uid, id: key.id });
      started(tokens.add(uid, key.id));
    },
    async release() {
      if (raw() === null) return;
      await (await messaging()).unregister();
      try {
        storage.removeItem(PUSH_KEY);
      } catch {}
    },
  };
}

export function firestorePushTokens(db: Firestore): PushTokens {
  return {
    add: async (uid, id) => {
      await updateDoc(doc(db, accountPath(uid)), { pushTokens: arrayUnion(id) });
    },
    remove: async (uid, id) => {
      await updateDoc(doc(db, accountPath(uid)), { pushTokens: arrayRemove(id) });
    },
  };
}

export function firebaseMessaging(app: FirebaseApp, vapidKey: string): () => Promise<MessagingCalls> {
  return async () => {
    const [sdk, installations] = await Promise.all([import('firebase/messaging'), import('firebase/installations')]);
    if (!(await sdk.isSupported())) throw new Error('messaging/unsupported-browser');
    const instance = sdk.getMessaging(app);
    return {
      register: async () => sdk.register(instance, { vapidKey, serviceWorkerRegistration: await navigator.serviceWorker.ready }),
      onRegistered: (handler) => {
        sdk.onRegistered(instance, handler);
      },
      unregister: () => sdk.unregister(instance),
      deleteInstallations: () => installations.deleteInstallations(installations.getInstallations(app)),
    };
  };
}
