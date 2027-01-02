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
 * this code reaches it through @capacitor/core, loaded only inside the APK, so browsers are unaffected.
 * Firebase shows the pop-up in every state: app open (presentationOptions in the APK's
 * capacitor.config.json), in the background, and closed.
 * ---------------------------------------------------------------------------------------------- */

/**
 * Must match ANDROID_CHANNEL_ID in backend/src/services/push.service.ts and the default channel in
 * the APK's AndroidManifest. Android never changes the sound of an existing channel, so a sound
 * change needs a new id: the first channel pointed at a sound file that is not in the APK.
 */
export const ANDROID_CHANNEL_ID = 'vita-alerts-v2';
/** Must match ANDROID_SUSPENDED_CHANNEL_ID in backend/src/services/push.service.ts. */
const ANDROID_SUSPENDED_CHANNEL_ID = 'vita-suspended-v1';
const OLD_ANDROID_CHANNEL_ID = 'vita-alerts';
const NATIVE_TOKEN_KEY = 'vita-eye.native-push-token';

type PushPermission = { receive: 'prompt' | 'prompt-with-rationale' | 'granted' | 'denied' };
type ListenerHandle = { remove: () => Promise<void> };
type NativePushPlugin = {
  checkPermissions(): Promise<PushPermission>;
  requestPermissions(): Promise<PushPermission>;
  register(): Promise<void>;
  createChannel(channel: Record<string, unknown>): Promise<void>;
  deleteChannel(channel: { id: string }): Promise<void>;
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
 * Loads the native plugin. Loaded lazily so browsers never download it.
 *
 * The plugin is returned inside an object on purpose. It is a Proxy that answers every property,
 * including `then`, so returning it directly from an async function makes `await` call a native
 * method called "then" that does not exist, and the await never finishes.
 */
async function loadNativePush(): Promise<{ plugin: NativePushPlugin } | null> {
  if (!isNativeApp()) return null;
  try {
    const { PushNotifications } = await import('@capacitor/push-notifications');
    return { plugin: PushNotifications as unknown as NativePushPlugin };
  } catch (err) {
    console.error('[push] could not load the native push plugin', err);
    return null;
  }
}

export type NativePushHandlers = {
  /** User tapped a notification (also fires when the tap launched the app from closed). */
  onOpen: (eventId: string | null) => void;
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
}

/** Wires the tap handler. Call as early as possible in the signed-in app shell. */
export async function initNativePushHandlers(h: NativePushHandlers): Promise<void> {
  handlers = h;
  const native = await loadNativePush();
  if (native) await ensureNativeListeners(native.plugin);
}

/**
 * Asks for notification permission (Android 13+), creates the alert channel, obtains the FCM token
 * and registers it with the backend for the signed-in user.
 * `interactive` = true throws on failure (button click); false fails silently (automatic on login).
 */
export async function registerNativePush(interactive = false): Promise<void> {
  const native = await loadNativePush();
  try {
    if (!native) throw new Error('Push notifications plugin is missing from this app build.');
    const { plugin } = native;
    await ensureNativeListeners(plugin);
    let perm = await plugin.checkPermissions();
    if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') perm = await plugin.requestPermissions();
    if (perm.receive !== 'granted') throw new Error('Notification permission was not granted. Enable it in Android settings.');
    await plugin
      .createChannel({ id: ANDROID_CHANNEL_ID, name: 'Security alerts', description: 'Unrecognized person alerts', importance: 5, visibility: 1, vibration: true, lights: true })
      .catch(() => undefined);
    await plugin
      .createChannel({ id: ANDROID_SUSPENDED_CHANNEL_ID, name: 'Suspended person alerts', description: 'A suspended person was seen on camera', importance: 5, visibility: 1, vibration: true, lights: true, lightColor: '#dc2626' })
      .catch(() => undefined);
    await plugin.deleteChannel({ id: OLD_ANDROID_CHANNEL_ID }).catch(() => undefined);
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
