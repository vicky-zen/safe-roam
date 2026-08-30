import { getApps, initializeApp } from 'firebase/app';
import { getAuth, inMemoryPersistence, setPersistence, signInWithCustomToken, signOut } from 'firebase/auth';
import { getDatabase, onValue, ref } from 'firebase/database';
import { api } from './api';

type TrackingGrant = { sessionId: string; expiresAt: string; firebaseCustomToken: string };
export type LiveLocation = { lat: string; lng: string; speed?: string | null; accuracy?: string | null; heading?: string | null; pingedAt: string; expiresAt: number };

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  databaseURL: import.meta.env.VITE_FIREBASE_DATABASE_URL as string | undefined,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined,
  appId: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
};

export async function connectLiveTracking(token: string, onLocation: (location: LiveLocation) => void): Promise<() => void> {
  if (!firebaseConfig.apiKey || !firebaseConfig.databaseURL || !firebaseConfig.projectId || !firebaseConfig.appId) {
    return () => undefined;
  }
  const grant = await api<TrackingGrant>(`/sessions/track/${encodeURIComponent(token)}/grant`);
  const app = getApps()[0] ?? initializeApp(firebaseConfig);
  const auth = getAuth(app);
  await setPersistence(auth, inMemoryPersistence);
  await signInWithCustomToken(auth, grant.firebaseCustomToken);
  const unsubscribe = onValue(ref(getDatabase(app, firebaseConfig.databaseURL), `locations/${grant.sessionId}`), (snapshot) => {
    const value = snapshot.val() as LiveLocation | null;
    if (value && value.expiresAt > Date.now()) onLocation(value);
  });
  return () => {
    unsubscribe();
    void signOut(auth);
  };
}
