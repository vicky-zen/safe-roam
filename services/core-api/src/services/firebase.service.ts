/**
 * src/services/firebase.service.ts
 *
 * Real-time Firebase database location writer and FCM push delivery service.
 * Supports actual HTTP REST integrations, with console mocks if credentials are not configured.
 */

// User-Agent/Headers for REST calls
const FIREBASE_HEADERS = {
  'Content-Type': 'application/json',
};

/**
 * Publishes location updates to Firebase Realtime Database for live trusted contact tracking.
 * Path: locations/{sessionId}.json
 */
export async function writeRtdbLocation(
  sessionId: string,
  data: {
    lat: string;
    lng: string;
    speed?: string | null;
    accuracy?: string | null;
    heading?: string | null;
    pingedAt: string;
  }
): Promise<boolean> {
  const dbUrl = process.env['FIREBASE_DATABASE_URL'];

  if (dbUrl) {
    try {
      const url = `${dbUrl.replace(/\/$/, '')}/locations/${sessionId}.json`;
      const response = await fetch(url, {
        method: 'PUT',
        headers: FIREBASE_HEADERS,
        body: JSON.stringify(data),
      });

      if (!response.ok) {
        console.error(`[Firebase RTDB] Failed to update location. Status: ${response.status}`);
        return false;
      }

      console.log(`[Firebase RTDB] Live coordinates updated for session ${sessionId}.`);
      return true;
    } catch (err) {
      console.error('[Firebase RTDB] Error writing coordinates:', err);
      return false;
    }
  } else {
    console.log(`[Firebase RTDB MOCK] Location update for session ${sessionId}: lat=${data.lat}, lng=${data.lng}, pingedAt=${data.pingedAt}`);
    return true;
  }
}

/**
 * Sends a push notification payload to an Android/PWA device token via Firebase Cloud Messaging.
 */
export async function sendFcmNotification(
  fcmToken: string,
  title: string,
  body: string,
  data?: Record<string, string>
): Promise<boolean> {
  const projectId = process.env['FIREBASE_PROJECT_ID'];
  const accessToken = process.env['FIREBASE_ACCESS_TOKEN']; // OAuth2 token for v1 API

  if (projectId && accessToken) {
    try {
      const url = `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`;
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          ...FIREBASE_HEADERS,
          'Authorization': `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          message: {
            token: fcmToken,
            notification: { title, body },
            data,
          },
        }),
      });

      if (!response.ok) {
        console.error(`[FCM] Failed to deliver push. Status: ${response.status}`);
        return false;
      }

      console.log(`[FCM] Push notification successfully dispatched to token ${fcmToken.slice(0, 10)}...`);
      return true;
    } catch (err) {
      console.error('[FCM] Error dispatching push:', err);
      return false;
    }
  } else {
    console.log(`[FCM MOCK] Push notification to ${fcmToken.slice(0, 10)}... | Title: "${title}" | Body: "${body}"`);
    return true;
  }
}
