import { cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';
import { getMessaging } from 'firebase-admin/messaging';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

let adminApp: App | null = null;
function getAdminApp(): App | null {
  if (adminApp) return adminApp;
  if (!env.FIREBASE_SERVICE_ACCOUNT_BASE64 || !env.FIREBASE_DATABASE_URL || !env.FIREBASE_PROJECT_ID) return null;
  const serviceAccount = JSON.parse(Buffer.from(env.FIREBASE_SERVICE_ACCOUNT_BASE64, 'base64').toString('utf8')) as {
    project_id: string; client_email: string; private_key: string;
  };
  adminApp = getApps()[0] ?? initializeApp({
    credential: cert({ projectId: serviceAccount.project_id, clientEmail: serviceAccount.client_email, privateKey: serviceAccount.private_key }),
    databaseURL: env.FIREBASE_DATABASE_URL,
    projectId: env.FIREBASE_PROJECT_ID,
  });
  return adminApp;
}

export async function writeRtdbLocation(
  sessionId: string,
  data: { lat: string; lng: string; speed?: string | null; accuracy?: string | null; heading?: string | null; pingedAt: string }
): Promise<boolean> {
  const app = getAdminApp();
  if (!app) { logger.warn('Firebase is not configured; live location was not published'); return false; }
  try {
    await getDatabase(app).ref(`locations/${sessionId}`).set({
      ...data,
      expiresAt: Date.now() + 15 * 60_000,
    });
    return true;
  } catch (error) {
    logger.error(error, 'Firebase RTDB location write failed');
    return false;
  }
}

export async function deleteRtdbLocation(sessionId: string): Promise<void> {
  const app = getAdminApp();
  if (app) await getDatabase(app).ref(`locations/${sessionId}`).remove();
}

export async function createTrackingCustomToken(sessionId: string, contactId: string, expiresAt: Date): Promise<string> {
  const app = getAdminApp();
  if (!app) throw new Error('Firebase Admin is not configured.');
  return getAuth(app).createCustomToken(`contact:${contactId}`, {
    sessionId,
    contactId,
    trackingExpiresAt: expiresAt.getTime(),
  });
}

export async function sendFcmNotification(
  fcmToken: string,
  title: string,
  body: string,
  data?: Record<string, string>
): Promise<boolean> {
  const app = getAdminApp();
  if (!app) { logger.warn('Firebase is not configured; FCM was not sent'); return false; }
  try {
    await getMessaging(app).send({ token: fcmToken, notification: { title, body }, data, android: { priority: 'high' }, webpush: { headers: { Urgency: 'high' } } });
    return true;
  } catch (error) {
    logger.error(error, 'FCM delivery failed');
    return false;
  }
}
