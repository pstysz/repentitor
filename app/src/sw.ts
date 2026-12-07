import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';

declare let self: ServiceWorkerGlobalScope;

const defaultTitle = 'RepENtitor';

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html'), { denylist: [/^\/privacy/, /^\/terms/, /^\/__\//] }));

self.addEventListener('message', (event) => {
  if ((event.data as { type?: unknown } | null)?.type === 'SKIP_WAITING') void self.skipWaiting();
});

type Notice = { title: string; options: NotificationOptions };

function noticeOf(data: PushMessageData | null): Notice {
  try {
    const notification = (data?.json() as { notification?: { title?: unknown; body?: unknown } } | undefined)?.notification;
    const title = typeof notification?.title === 'string' && notification.title !== '' ? notification.title : defaultTitle;
    return { title, options: typeof notification?.body === 'string' ? { body: notification.body } : {} };
  } catch {
    return { title: defaultTitle, options: {} };
  }
}

self.addEventListener('push', (event) => {
  const { title, options } = noticeOf(event.data);
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow('/#/training'));
});
