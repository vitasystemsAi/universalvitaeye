import { isNativeApp } from './push';

type SystemAlert = { title: string; body: string; eventId: string; urgent: boolean; onOpen: () => void };

/**
 * Shows an alert in the computer's or phone's own notification area. Unrecognized people are shown
 * only while the page is in the background; a suspended person is always shown and stays until closed.
 */
export async function showSystemAlert({ title, body, eventId, urgent, onOpen }: SystemAlert): Promise<void> {
  // Android app: Firebase push shows the system pop-up in every state (open, background, closed).
  if (isNativeApp()) return;
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  if (!urgent && !document.hidden) return;
  const options = { body, tag: eventId, icon: '/icon-192.png', requireInteraction: urgent };
  try {
    const n = new Notification(title, options);
    n.onclick = () => {
      window.focus();
      onOpen();
      n.close();
    };
  } catch {
    // Android browsers only allow notifications that come from a service worker.
    try {
      await navigator.serviceWorker.register('/firebase-messaging-sw.js');
      const registration = await navigator.serviceWorker.ready;
      await registration.showNotification(title, { ...options, data: { eventId } });
    } catch (err) {
      console.warn('[alerts] system notification not shown:', (err as Error).message);
    }
  }
}
