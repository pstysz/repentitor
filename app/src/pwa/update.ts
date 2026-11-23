import type { Workbox } from 'workbox-window';

export type UpdaterDeps = {
  wb: Pick<Workbox, 'addEventListener' | 'messageSkipWaiting' | 'register'>;
  isSessionActive: () => boolean;
  reload: () => void;
};

export type Updater = { onWaiting(listener: () => void): void; accept(): void; sessionEnded(): void };

export function createUpdater({ wb, isSessionActive, reload }: UpdaterDeps): Updater {
  const listeners: (() => void)[] = [];
  let waiting = false;
  let takeoverPending = false;

  wb.addEventListener('waiting', () => {
    waiting = true;
    for (const listener of listeners) listener();
  });
  wb.addEventListener('controlling', (event) => {
    if (!event.isUpdate) return;
    if (isSessionActive()) takeoverPending = true;
    else reload();
  });
  void wb.register();

  return {
    onWaiting(listener) {
      listeners.push(listener);
      if (waiting) listener();
    },
    accept() {
      wb.messageSkipWaiting();
    },
    sessionEnded() {
      if (takeoverPending) reload();
    },
  };
}
