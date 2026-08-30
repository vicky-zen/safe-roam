import { getApps, initializeApp } from 'firebase/app';
import { deleteToken, getMessaging, getToken, isSupported, onMessage } from 'firebase/messaging';
import { api } from './api';

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined,
  appId: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
};
const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY as string | undefined;

function configured(): boolean {
  return Boolean(config.apiKey && config.projectId && config.messagingSenderId && config.appId && vapidKey);
}

async function messagingContext() {
  if (!configured() || !('serviceWorker' in navigator) || !(await isSupported())) return null;
  const app = getApps()[0] ?? initializeApp(config);
  const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
  return { messaging: getMessaging(app), registration };
}

export async function enablePushNotifications(requestPermission = true): Promise<'enabled' | 'denied' | 'unavailable'> {
  const context = await messagingContext();
  if (!context || !('Notification' in window)) return 'unavailable';
  let permission = Notification.permission;
  if (permission === 'default' && requestPermission) permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'unavailable';

  const token = await getToken(context.messaging, {
    vapidKey,
    serviceWorkerRegistration: context.registration,
  });
  if (!token) return 'unavailable';
  await api('/users/fcm-token', { method: 'PUT', body: JSON.stringify({ fcmToken: token }) });
  return 'enabled';
}

export async function disablePushNotifications(): Promise<void> {
  const context = await messagingContext();
  await api('/users/fcm-token', { method: 'PUT', body: JSON.stringify({ fcmToken: null }) });
  if (context) await deleteToken(context.messaging);
}

export async function listenForForegroundPush(onAlert: (message: string) => void): Promise<() => void> {
  const context = await messagingContext();
  if (!context) return () => undefined;
  return onMessage(context.messaging, (payload) => {
    onAlert(payload.notification?.body ?? 'A new SafeRoam safety alert arrived.');
  });
}
