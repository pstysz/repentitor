import type { WorkboxLifecycleEvent } from 'workbox-window';
import type { UpdaterDeps } from './update.ts';

type Listener = (event: WorkboxLifecycleEvent) => void;

export function fakeWorkbox(): {
  wb: UpdaterDeps['wb'];
  emit(type: 'waiting' | 'controlling', isUpdate?: boolean): void;
  skipWaitingCalls(): number;
} {
  const listeners = new Map<string, Listener[]>();
  let skipWaiting = 0;
  return {
    wb: {
      addEventListener(type, listener) {
        listeners.set(type, [...(listeners.get(type) ?? []), listener as Listener]);
      },
      messageSkipWaiting() {
        skipWaiting += 1;
      },
      register: () => Promise.resolve(undefined),
    },
    emit(type, isUpdate) {
      for (const listener of listeners.get(type) ?? []) listener({ type, isUpdate } as WorkboxLifecycleEvent);
    },
    skipWaitingCalls: () => skipWaiting,
  };
}
