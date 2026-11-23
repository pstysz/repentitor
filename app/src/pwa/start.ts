import { Workbox } from 'workbox-window';
import type { ReloadNoticeProps } from './ReloadNotice.tsx';
import { createUpdater } from './update.ts';

export function startUpdater(): ReloadNoticeProps | undefined {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return undefined;
  let sessionActive = false;
  const updater = createUpdater({
    wb: new Workbox(`${import.meta.env.BASE_URL}sw.js`),
    isSessionActive: () => sessionActive,
    reload: () => location.reload(),
  });
  return {
    updater,
    setSessionActive: (active) => {
      sessionActive = active;
    },
  };
}
