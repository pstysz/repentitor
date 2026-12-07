export function remindersAvailable(): boolean {
  return Boolean(import.meta.env.VITE_FCM_VAPID_KEY);
}
