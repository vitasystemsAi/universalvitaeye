'use client';

import { api } from './api';

export const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? '',
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? '',
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? '',
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? '',
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID ?? '',
};
const vapidKey = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY ?? '';

export function pushClientConfigured(): boolean {
  return Boolean(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.messagingSenderId && firebaseConfig.appId && vapidKey);
}

/** Why push cannot be enabled on this device, or null if it can. */
export function pushUnsupportedReason(): string | null {
  if (isNativeApp()) return null; // native push availability is checked when registering
  if (!pushClientConfigured()) return 'Web push is not configured for this deployment (NEXT_PUBLIC_FIREBASE_* variables).';
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('Notification' in window)) return 'This browser does not support web push.';
  if (!window.isSecureContext) return 'Web push requires HTTPS.';
  return null;
}

/** Requests permission, obtains an FCM registration token and registers it with the backend. */
export async function enablePush(): Promise<void> {
  if (isNativeApp()) return registerNativePush(true);
  const reason = pushUnsupportedReason();
  if (reason) throw new Error(reason);
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Notification permission was not granted.');
  const [{ initializeApp, getApps }, { getMessaging, getToken, isSupported }] = await Promise.all([import('firebase/app'), import('firebase/messaging')]);
  if (!(await isSupported())) throw new Error('Firebase messaging is not supported in this browser.');
  const app = getApps()[0] ?? initializeApp(firebaseConfig);
  const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
  const token = await getToken(getMessaging(app), { vapidKey, serviceWorkerRegistration: registration });
  if (!token) throw new Error('Could not obtain a push token.');
  await api.post('/notifications/devices', { token });
}

/* ------------------------------------------------------------------------------------------------
 * Native Android push (Capacitor APK)
 *
 * Web push does not work inside the Android WebView, so the APK uses the native
 * @capacitor/push-notifications plugin. The plugin is installed in the Capacitor (Android) project;
 * this code reaches it through the bridge Capacitor injects (window.Capacitor), so the website needs
 * no extra npm dependency and browsers are unaffected.
 * ---------------------------------------------------------------------------------------------- */

/** Must match ANDROID_CHANNEL_ID in backend/src/services/push.service.ts. */
export const ANDROID_CHANNEL_ID = 'vita-alerts';
const NATIVE_TOKEN_KEY = 'vita-eye.native-push-token';

type PushPermission = { receive: 'prompt' | 'prompt-with-rationale' | 'granted' | 'denied' };
type ListenerHandle = { remove: () => Promise<void> };
type NativePushPlugin = {
  checkPermissions(): Promise<PushPermission>;
  requestPermissions(): Promise<PushPermission>;
  register(): Promise<void>;
  createChannel(channel: Record<string, unknown>): Promise<void>;
  addListener(event: string, cb: (payload: any) => void): Promise<ListenerHandle>; // eslint-disable-line @typescript-eslint/no-explicit-any
};
type CapacitorGlobal = {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: Record<string, unknown>;
};

function capacitor(): CapacitorGlobal | null {
  if (typeof window === 'undefined') return null;
  return ((window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor) ?? null;
}

/** True when running inside the Capacitor APK (not a normal browser). */
export function isNativeApp(): boolean {
  return Boolean(capacitor()?.isNativePlatform?.());
}

/**
 * Loads the native plugin proxy. In Capacitor 3+ plugins are NOT exposed on window.Capacitor.Plugins
 * automatically; the web code must register them via @capacitor/core (done by this package).
 * Loaded lazily so browsers never download it.
 */
async function nativePushPlugin(): Promise<NativePushPlugin | null> {
  if (!isNativeApp()) return null;
  try {
    const { PushNotifications } = await import('@capacitor/push-notifications');
    return PushNotifications as unknown as NativePushPlugin;
  } catch (err) {
    console.error('[push] could not load the native push plugin', err);
    return null;
  }
}

export type NativePushHandlers = {
  /** User tapped a notification (also fires when the tap launched the app from closed). */
  onOpen: (eventId: string | null) => void;
  /** A notification arrived while the app is open in the foreground. */
  onForeground?: (title: string, body: string) => void;
};

let listenersReady = false;
let handlers: NativePushHandlers | null = null;
let registerWaiter: { resolve: () => void; reject: (e: Error) => void } | null = null;

async function ensureNativeListeners(plugin: NativePushPlugin) {
  if (listenersReady) return;
  listenersReady = true;
  await plugin.addListener('registration', async ({ value }: { value: string }) => {
    try {
      await api.post('/notifications/devices', { token: value });
      try { window.localStorage.setItem(NATIVE_TOKEN_KEY, value); } catch { /* storage unavailable */ }
      registerWaiter?.resolve();
    } catch (err) {
      registerWaiter?.reject(err as Error);
    } finally {
      registerWaiter = null;
    }
  });
  await plugin.addListener('registrationError', (e: { error?: string }) => {
    console.error('[push] native registration failed', e);
    registerWaiter?.reject(new Error(e?.error || 'Push registration failed'));
    registerWaiter = null;
  });
  await plugin.addListener('pushNotificationActionPerformed', (action: { notification?: { data?: Record<string, string> } }) => {
    const id = action?.notification?.data?.eventId;
    handlers?.onOpen(id ? String(id) : null);
  });
  await plugin.addListener('pushNotificationReceived', (n: { title?: string; body?: string }) => {
    handlers?.onForeground?.(n?.title || 'VITA EYE alert', n?.body || '');
  });
}

/** Wires tap/foreground handlers. Call as early as possible in the signed-in app shell. */
export async function initNativePushHandlers(h: NativePushHandlers): Promise<void> {
  handlers = h;
  const plugin = await nativePushPlugin();
  if (plugin) await ensureNativeListeners(plugin);
  await ensureLocalListeners();
}

/* ---------------- Live-alert pop-ups (app open) ----------------
 * While the app is on screen, every live detection alert is also shown as a native Android
 * notification (banner at the top + notification drawer), using the same "Security alerts" channel.
 * When the app is in the background or closed, the server's FCM push shows it instead.
 */
type LocalNotificationsPlugin = {
  schedule(opts: { notifications: Array<Record<string, unknown>> }): Promise<unknown>;
  addListener(event: string, cb: (payload: any) => void): Promise<ListenerHandle>; // eslint-disable-line @typescript-eslint/no-explicit-any
};

async function localNotificationsPlugin(): Promise<LocalNotificationsPlugin | null> {
  if (!isNativeApp()) return null;
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    return LocalNotifications as unknown as LocalNotificationsPlugin;
  } catch (err) {
    console.error('[push] could not load the local notifications plugin', err);
    return null;
  }
}

let localListenersReady = false;
async function ensureLocalListeners() {
  if (localListenersReady) return;
  const plugin = await localNotificationsPlugin();
  if (!plugin) return;
  localListenersReady = true;
  await plugin.addListener('localNotificationActionPerformed', (action: { notification?: { extra?: { eventId?: string } } }) => {
    const id = action?.notification?.extra?.eventId;
    handlers?.onOpen(id ? String(id) : null);
  });
}

/** Stable 31-bit id per key so a new alert from the same camera replaces the previous pop-up. */
function notificationId(key: string): number {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (Math.imul(31, h) + key.charCodeAt(i)) | 0;
  return Math.abs(h) % 2147483647 || 1;
}

/** Shows a native pop-up for a live alert (APK only; no-op in browsers). Never throws. */
export async function showNativeAlert(alert: { eventId: string; title: string; body: string; groupKey: string }): Promise<void> {
  try {
    const plugin = await localNotificationsPlugin();
    if (!plugin) return;
    await plugin.schedule({
      notifications: [
        {
          id: notificationId(alert.groupKey),
          title: alert.title,
          body: alert.body,
          largeBody: alert.body,
          channelId: ANDROID_CHANNEL_ID,
          smallIcon: 'ic_stat_vita_eye',
          iconColor: '#DC2626',
          autoCancel: true,
          extra: { eventId: alert.eventId },
        },
      ],
    });
  } catch (err) {
    console.warn('[push] live alert pop-up failed', err);
  }
}

/**
 * Asks for notification permission (Android 13+), creates the alert channel, obtains the FCM token
 * and registers it with the backend for the signed-in user.
 * `interactive` = true throws on failure (button click); false fails silently (automatic on login).
 */
export async function registerNativePush(interactive = false): Promise<void> {
  const plugin = await nativePushPlugin();
  try {
    if (!plugin) throw new Error('Push notifications plugin is missing from this app build.');
    await ensureNativeListeners(plugin);
    let perm = await plugin.checkPermissions();
    if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') perm = await plugin.requestPermissions();
    if (perm.receive !== 'granted') throw new Error('Notification permission was not granted. Enable it in Android settings.');
    await plugin
      .createChannel({ id: ANDROID_CHANNEL_ID, name: 'Security alerts', description: 'Unrecognized person alerts', importance: 5, visibility: 1, sound: 'default', vibration: true, lights: true })
      .catch(() => undefined);
    await new Promise<void>((resolve, reject) => {
      registerWaiter = { resolve, reject };
      plugin.register().catch(reject);
      setTimeout(() => {
        if (registerWaiter) { registerWaiter = null; reject(new Error('Timed out waiting for a push token.')); }
      }, 20000);
    });
  } catch (err) {
    if (interactive) throw err;
    console.warn('[push] native push not enabled:', (err as Error).message);
  }
}

/** Removes this phone's token from the signed-in account (call before logout). Never throws. */
export async function unregisterNativePush(): Promise<void> {
  if (!isNativeApp()) return;
  let token: string | null = null;
  try { token = window.localStorage.getItem(NATIVE_TOKEN_KEY); } catch { /* storage unavailable */ }
  if (!token) return;
  try {
    await api.post('/notifications/devices/unregister', { token });
  } catch {
    /* session may already be gone; the backend also cleans stale tokens on send */
  }
  try { window.localStorage.removeItem(NATIVE_TOKEN_KEY); } catch { /* storage unavailable */ }
}
