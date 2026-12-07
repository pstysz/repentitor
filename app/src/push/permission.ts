type PermissionState = NotificationPermission | 'unsupported';

const supported = (): boolean => typeof Notification !== 'undefined';

export function notificationPermission(): PermissionState {
  return supported() ? Notification.permission : 'unsupported';
}

export async function requestNotificationPermission(): Promise<PermissionState> {
  if (!supported()) return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'default';
  }
}
