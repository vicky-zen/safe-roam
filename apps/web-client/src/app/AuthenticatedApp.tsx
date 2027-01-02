import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { CircleAlert, Ellipsis, Home as HomeIcon, LogOut, Phone, PhoneCall, ShieldAlert, ShieldCheck, X, Settings as SettingsIcon } from 'lucide-react';
import { api, ApiError, logout, retryPendingLogoutRevoke } from '../lib/api';
import { rotatePqcSession } from '../lib/quantumCrypto';
import {
  flushOfflineQueue,
  getOfflineQueueSummary,
  getSessionSosToken,
  queuePing,
  queueSos,
  requestBackgroundSync,
  saveSessionSosToken,
  type OfflineQueueSummary,
} from '../lib/pingQueue';
import { BTN_EMERGENCY, BTN_SECONDARY, NAV_ITEMS, VIEW_META, BrandMark, message } from '../lib/ui';
import type { Alert, ClientConfig, Session, User, View } from '../types/app';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { FeatureLoader } from '../components/ui/FeatureLoader';
import { QuantumCipherBadge } from '../components/QuantumCipherBadge';
import { PWAInstallButton } from '../components/pwa/PWAInstallButton';
import { PWABanners } from '../components/pwa/PWABanners';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { Sheet } from '../components/ui/Sheet';
import { ActionSheet } from '../components/ui/ActionSheet';
import {
  commitViewHistory,
  registerBackGuard,
  sanitizeStaleHistoryState,
  subscribeViewPop,
} from '../lib/historyStack';
import { runSosWithGuardTimeout } from '../lib/sosGuard';
import {
  getBestEffortBrowserLocation,
  resolveIdleSosSession,
  type EmergencySessionStartResponse,
} from '../lib/idleSos';

const Auth = lazy(() => import('../features/auth/AuthView'));
const Home = lazy(() => import('../features/journey/HomeView'));
const Journeys = lazy(() => import('../features/journey/JourneysView'));
const Contacts = lazy(() => import('../features/contacts/ContactsView'));
const Checkins = lazy(() => import('../features/checkins/CheckinsView'));
const UnsafeZones = lazy(() => import('../features/community/UnsafeZonesView'));
const Alerts = lazy(() => import('../features/alerts/AlertsView'));
const Tools = lazy(() => import('../features/vault/ToolsView'));
const Settings = lazy(() => import('../features/settings/SettingsView'));

export function AuthenticatedApp({ config }: { config: ClientConfig }) {
  const [user, setUser] = useState<User | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [booting, setBooting] = useState(true);
  const [view, setView] = useState<View>((new URLSearchParams(location.search).get('view') as View) || 'home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [active, setActive] = useState<Session | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [sosTimedOut, setSosTimedOut] = useState(false);
  const [sosAuthWarning, setSosAuthWarning] = useState(false);
  const [logoutQueueSummary, setLogoutQueueSummary] = useState<OfflineQueueSummary | null>(null);
  const [logoutWarningOpen, setLogoutWarningOpen] = useState(false);
  const [logoutDiscardConfirmOpen, setLogoutDiscardConfirmOpen] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [shakeDeadlineMs, setShakeDeadlineMs] = useState<number | null>(null);
  const [shakeRemainingSec, setShakeRemainingSec] = useState<number | null>(null);
  const [fakeCall, setFakeCall] = useState(false);
  const [shareToken, setShareToken] = useState<string | null>(null);
  const [unreadAlerts, setUnreadAlerts] = useState(0);
  const worker = useRef<Worker | null>(null);
  const spikes = useRef<number[]>([]);
  const shakeListener = useRef<((event: DeviceMotionEvent) => void) | null>(null);
  const shakeFiredRef = useRef(false);
  const hadSessionRef = useRef(false);
  const largeTitleSentinelRef = useRef<HTMLDivElement | null>(null);
  const [largeTitleCollapsed, setLargeTitleCollapsed] = useState(false);
  const sosInFlightRef = useRef(false);
  const sosCreatingRef = useRef(false);
  const viewRef = useRef<View>(view);
  viewRef.current = view;

  // Strip any stale overlay state on reload/deep link so Back never reopens a dead sheet.
  useEffect(() => {
    const clean = sanitizeStaleHistoryState();
    const initialView = (new URLSearchParams(window.location.search).get('view') as View) || 'home';
    if (initialView !== 'home' && !clean.srView) {
      const homeUrl = new URL(window.location.href);
      homeUrl.searchParams.delete('view');
      window.history.replaceState({ ...clean, srView: 'home' }, '', homeUrl.toString());
      window.history.pushState({ ...clean, srView: initialView }, '', window.location.href);
    } else if (!clean.srView) {
      window.history.replaceState({ ...clean, srView: initialView }, '', window.location.href);
    }

    return subscribeViewPop((state) => {
      const targetView = (state?.srView as View | undefined) ?? 'home';
      const validViews: View[] = ['home', 'journeys', 'contacts', 'checkins', 'zones', 'alerts', 'tools', 'settings'];
      const next = validViews.includes(targetView) ? targetView : 'home';
      setMobileMenuOpen(false);
      setView(next);
    });
  }, []);

  const fetchUnreadAlerts = useCallback(async () => {
    try {
      const res = await api<Alert[] | { data?: Alert[] }>('/alerts?limit=50');
      const list = Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : [];
      const count = list.filter((a) => !a.isRead).length;
      setUnreadAlerts(count);
    } catch {
      // Non-blocking badge sync
    }
  }, []);

  const loadSession = useCallback(async () => {
    try {
      const next = await api<Session | null>('/sessions/active');
      const validSession =
        next &&
        typeof next === 'object' &&
        (('id' in next && Boolean(next.id)) || ('sessionId' in next && Boolean(next.sessionId)))
          ? next
          : null;
      if (validSession?.sessionId && validSession.offlineSosToken) {
        saveSessionSosToken(
          validSession.sessionId,
          validSession.offlineSosToken,
          validSession.offlineSosTokenExpiresAt
        );
      }
      setActive(validSession);
      void fetchUnreadAlerts();
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 401) {
        if (hadSessionRef.current) setSessionExpired(true);
        setUser(null);
        return;
      }
      setError(message(reason));
    }
  }, [fetchUnreadAlerts]);

  const bootstrap = useCallback(async () => {
    setBooting(true);
    try {
      const me = await api<User>('/users/me');
      setUser(me);
      hadSessionRef.current = true;
      setSessionExpired(false);
      void rotatePqcSession();
      await loadSession();
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 401) {
        if (hadSessionRef.current) setSessionExpired(true);
      } else {
        setError(message(reason));
      }
      setUser(null);
    } finally {
      setBooting(false);
    }
  }, [loadSession]);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    if (!user) return undefined;
    const handleAlertsChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ unreadCount?: number }>).detail;
      if (typeof detail?.unreadCount === 'number') {
        setUnreadAlerts(Math.max(0, detail.unreadCount));
      } else {
        void fetchUnreadAlerts();
      }
    };
    window.addEventListener('saferoam:alerts-changed', handleAlertsChanged);
    return () => window.removeEventListener('saferoam:alerts-changed', handleAlertsChanged);
  }, [user, fetchUnreadAlerts]);

  useEffect(() => {
    if (!user || !('Notification' in window) || Notification.permission !== 'granted') return;
    let unsubscribe: () => void = () => {};
    void import('../lib/push')
      .then(async ({ enablePushNotifications, listenForForegroundPush }) => {
        await enablePushNotifications(false);
        unsubscribe = await listenForForegroundPush(setNotice);
      })
      .catch(() => undefined);
    return () => unsubscribe();
  }, [user]);

  const performLogout = useCallback(async (discardQueue = false) => {
    setLogoutBusy(true);
    try {
      const { disablePushNotifications } = await import('../lib/push');
      await disablePushNotifications().catch(() => undefined);
      await logout({ discardQueue });
      setLogoutWarningOpen(false);
      setLogoutDiscardConfirmOpen(false);
      setLogoutQueueSummary(null);
      setMobileMenuOpen(false);
      hadSessionRef.current = false;
      setSessionExpired(false);
      setSosAuthWarning(false);
      setUnreadAlerts(0);
      setUser(null);
    } finally {
      setLogoutBusy(false);
    }
  }, []);

  const requestLogout = useCallback(async () => {
    const summary = await getOfflineQueueSummary();
    if (summary.sosCount > 0 || summary.pingCount > 0) {
      setMobileMenuOpen(false);
      setLogoutQueueSummary(summary);
      setLogoutWarningOpen(true);
      return;
    }
    await performLogout(false);
  }, [performLogout]);

  const flushQueue = useCallback(async () => {
    await retryPendingLogoutRevoke();
    const result = await flushOfflineQueue();
    if (result.sosSent > 0) {
      setSosAuthWarning(false);
      setError('');
      setNotice(
        result.sosDeduplicated > 0
          ? 'Queued SOS confirmed — alert was already recorded with no duplicate created.'
          : 'Connection restored — queued SOS has been sent. Open Alerts to confirm contact delivery.'
      );
      await loadSession();
    } else if (result.authRequired) {
      setSosAuthWarning(true);
      setError('Your SOS has not been sent. Call 112.');
    } else if (result.sosFailed > 0) {
      setError('Queued SOS could NOT be delivered. Call or text emergency services directly.');
    }
  }, [loadSession]);

  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      void flushQueue();
    };
    const onOffline = () => setOnline(false);
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void flushQueue();
      }
    };
    const onSwMessage = (event: MessageEvent) => {
      if (event.data && event.data.type === 'SAFEROAM_SYNC_COMPLETE') {
        if (event.data.sosSent > 0) {
          setError('');
          setNotice('Background sync delivered your queued SOS. Open Alerts to confirm contact delivery.');
          void loadSession();
        }
      }
    };

    addEventListener('online', onOnline);
    addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisibility);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', onSwMessage);
    }

    const fallbackInterval = window.setInterval(() => {
      if (navigator.onLine) {
        void flushQueue();
      }
    }, 20_000);

    if (navigator.onLine) {
      void flushQueue();
    }

    return () => {
      removeEventListener('online', onOnline);
      removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisibility);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', onSwMessage);
      }
      window.clearInterval(fallbackInterval);
    };
  }, [flushQueue, loadSession]);

  const capturePing = useCallback(async () => {
    if (!active || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const { latitude, longitude } = position.coords;
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
        const id = crypto.randomUUID();
        const capturedAtIso = new Date(position.timestamp).toISOString();
        const payload = {
          lat: latitude,
          lng: longitude,
          accuracy: position.coords.accuracy,
          speed: position.coords.speed,
          heading: position.coords.heading,
          metadata: { capturedAt: capturedAtIso, online: navigator.onLine },
        };
        if (!navigator.onLine) {
          await queuePing({ id, sessionId: active.sessionId, capturedAt: position.timestamp, payload });
          void requestBackgroundSync();
          return;
        }
        try {
          const pingRes = await api<{ offlineSosToken?: string; offlineSosTokenExpiresAt?: string }>(
            `/sessions/${active.sessionId}/ping`,
            {
              method: 'POST',
              headers: { 'x-idempotency-key': id },
              body: JSON.stringify(payload),
            }
          );
          if (pingRes?.offlineSosToken) {
            saveSessionSosToken(
              active.sessionId,
              pingRes.offlineSosToken,
              pingRes.offlineSosTokenExpiresAt
            );
          }
          setActive((current) => {
            if (!current || current.sessionId !== active.sessionId) return current;
            return {
              ...current,
              lastLat: String(latitude),
              lastLng: String(longitude),
              lastPingAt: capturedAtIso,
              pingCount: (current.pingCount ?? 0) + 1,
              ...(pingRes?.offlineSosToken
                ? {
                    offlineSosToken: pingRes.offlineSosToken,
                    offlineSosTokenExpiresAt: pingRes.offlineSosTokenExpiresAt ?? null,
                  }
                : {}),
            };
          });
        } catch {
          await queuePing({ id, sessionId: active.sessionId, capturedAt: position.timestamp, payload });
          void requestBackgroundSync();
        }
      },
      () => undefined,
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 15_000 }
    );
  }, [active]);

  useEffect(() => {
    if (!active) {
      worker.current?.postMessage({ command: 'stop' });
      return;
    }
    worker.current ??= new Worker(new URL('../workers/ticker.worker.ts', import.meta.url), { type: 'module' });
    worker.current.onmessage = () => void capturePing();
    worker.current.postMessage({ command: 'start', interval: 30_000 });
    return () => worker.current?.postMessage({ command: 'stop' });
  }, [active, capturePing]);

  useEffect(() => {
    if (!active) return;
    const hasCoords =
      active.lastLat != null &&
      active.lastLng != null &&
      String(active.lastLat).trim() !== '' &&
      String(active.lastLng).trim() !== '' &&
      Number.isFinite(Number(active.lastLat)) &&
      Number.isFinite(Number(active.lastLng));
    if (hasCoords) return;

    const retryCaptureOnReturn = () => {
      if (document.visibilityState === 'visible') {
        void capturePing();
      }
    };
    window.addEventListener('focus', retryCaptureOnReturn);
    document.addEventListener('visibilitychange', retryCaptureOnReturn);
    return () => {
      window.removeEventListener('focus', retryCaptureOnReturn);
      document.removeEventListener('visibilitychange', retryCaptureOnReturn);
    };
  }, [active, capturePing]);

  async function triggerSos(source = 'manual') {
    if (sosCreatingRef.current || sosInFlightRef.current) {
      return;
    }
    const sosSource: 'manual' | 'shake' = source === 'shake' ? 'shake' : 'manual';
    let targetSession: Pick<
      Session,
      'sessionId' | 'lastLat' | 'lastLng' | 'offlineSosToken' | 'offlineSosTokenExpiresAt'
    > | null = active;

    if (!targetSession) {
      if (!navigator.onLine) {
        setSosTimedOut(true);
        setNotice('');
        setError(
          `SOS has NOT been sent — you are offline. Call or text ${config.market.emergencyNumber} directly.`
        );
        return;
      }

      sosCreatingRef.current = true;
      setSosTimedOut(false);
      setError('');
      setNotice('Starting emergency session…');
      let resolved;
      try {
        resolved = await resolveIdleSosSession({
          getBestEffortLocation: () => getBestEffortBrowserLocation(),
          startEmergencySession: (payload, signal) =>
            api<EmergencySessionStartResponse>('/sessions/start', {
              method: 'POST',
              body: JSON.stringify(payload),
              signal,
            }),
          fetchActiveSession: () => api<Session | null>('/sessions/active'),
          clientPlatform: /iPad|iPhone|iPod/.test(navigator.userAgent) ? 'ios_pwa' : 'web',
          isConflictError: (reason) => reason instanceof ApiError && reason.status === 409,
        });
      } finally {
        sosCreatingRef.current = false;
      }

      if (!resolved.ok) {
        setSosTimedOut(true);
        setNotice('');
        setError(
          `SOS has NOT been sent. Could not start an emergency session. Call or text ${config.market.emergencyNumber} directly.`
        );
        return;
      }

      targetSession = resolved.session;
      if (targetSession.offlineSosToken) {
        saveSessionSosToken(
          targetSession.sessionId,
          targetSession.offlineSosToken,
          targetSession.offlineSosTokenExpiresAt
        );
      }
      // Show active session immediately so user sees SOS is active and can end it via "I arrived safely".
      void loadSession();
    }

    const idempotencyKey = crypto.randomUUID();
    const parsedLat = targetSession.lastLat != null ? Number(targetSession.lastLat) : null;
    const parsedLng = targetSession.lastLng != null ? Number(targetSession.lastLng) : null;
    const lastLat = parsedLat !== null && Number.isFinite(parsedLat) ? parsedLat : null;
    const lastLng = parsedLng !== null && Number.isFinite(parsedLng) ? parsedLng : null;
    const locationUnknown = lastLat === null || lastLng === null;
    const sosMessage = `${sosSource === 'shake' ? 'Shake' : 'Manual'} SOS from SafeRoam PWA.${
      locationUnknown ? ' Location unknown.' : ''
    }`;
    const unknownHint = locationUnknown ? ' Location unknown — share where you are if you can.' : '';

    if (!navigator.onLine) {
      await queueSos({
        id: idempotencyKey,
        sessionId: targetSession.sessionId,
        message: sosMessage,
        source: sosSource,
        capturedAt: Date.now(),
        lastLat,
        lastLng,
        offlineSosToken: targetSession.offlineSosToken ?? getSessionSosToken(targetSession.sessionId),
        offlineSosTokenExpiresAt: targetSession.offlineSosTokenExpiresAt ?? null,
      });
      await requestBackgroundSync();
      setNotice('');
      setError(
        `SOS has NOT been sent. You are offline — it is saved on this device and trusted contacts have NOT been notified.${unknownHint} Call or text ${config.market.emergencyNumber} directly.`
      );
      return;
    }

    setSosTimedOut(false);
    const outcome = await runSosWithGuardTimeout({
      send: () =>
        api<{
          alertId?: string;
          deliveryStatus?: 'dispatched' | 'queued_for_retry';
          deliveryError?: string;
        }>(`/sessions/${targetSession.sessionId}/sos`, {
          method: 'POST',
          headers: { 'x-idempotency-key': idempotencyKey },
          body: JSON.stringify({ message: sosMessage }),
        }),
      onInFlightChange: (inFlight) => {
        sosInFlightRef.current = inFlight;
      },
      onTimeoutUi: () => {
        setSosTimedOut(true);
        setNotice('');
        setError(`Not sent yet. Call ${config.market.emergencyNumber}`);
      },
      onTimeoutQueue: async () => {
        await queueSos({
          id: idempotencyKey,
          sessionId: targetSession.sessionId,
          message: sosMessage,
          source: sosSource,
          capturedAt: Date.now(),
          lastLat,
          lastLng,
        });
        await requestBackgroundSync();
      },
      onLateSuccess: (result) => {
        setSosTimedOut(false);
        setError('');
        if (result?.deliveryStatus !== 'dispatched') {
          setNotice('');
          setError(`Not sent. Call ${config.market.emergencyNumber}. Saved to retry.${unknownHint}`);
        } else {
          setNotice(
            `Checking delivery status…${unknownHint} Call ${config.market.emergencyNumber} if you need immediate help.`
          );
        }
        if (result?.alertId) {
          void pollAlertDeliveryStatus(result.alertId, unknownHint);
        }
        void loadSession();
      },
    });

    if (outcome.outcome === 'timed_out') {
      return;
    }

    if (outcome.outcome === 'sent') {
      const result = outcome.value;
      if (result?.deliveryStatus !== 'dispatched') {
        setNotice('');
        setError(`Not sent. Call ${config.market.emergencyNumber}. Saved to retry.${unknownHint}`);
      } else {
        setNotice(
          `Checking delivery status…${unknownHint} Call ${config.market.emergencyNumber} if you need immediate help.`
        );
      }
      if (result?.alertId) {
        void pollAlertDeliveryStatus(result.alertId, unknownHint);
      }
      await loadSession();
      return;
    }

    const reason = outcome.reason;
    const isNetworkFailure = !(reason instanceof ApiError) || reason.status === 0;
    if (isNetworkFailure) {
      await queueSos({
        id: idempotencyKey,
        sessionId: targetSession.sessionId,
        message: sosMessage,
        source: sosSource,
        capturedAt: Date.now(),
        lastLat,
        lastLng,
      });
      await requestBackgroundSync();
      setNotice('');
      setError(
        `Not sent. Call ${config.market.emergencyNumber}. Saved on this device to retry.${unknownHint}`
      );
      return;
    }
    setError(message(reason));
  }

  async function pollAlertDeliveryStatus(alertId: string, unknownHint: string) {
    const emergencyNum = config.market.emergencyNumber;
    const maxAttempts = 10;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      try {
        const alert = await api<{
          status?: string;
          deliverySummary?: { overallStatus?: string; totalContacts?: number };
        }>(`/alerts/${encodeURIComponent(alertId)}`);
        const overall = alert?.deliverySummary?.overallStatus;
        if (overall === 'delivered') {
          setError('');
          setNotice(`Delivered to trusted contact(s).${unknownHint} Call ${emergencyNum} if you need immediate help.`);
          return;
        }
        if (overall === 'sent') {
          setError('');
          setNotice(
            `Sent to provider — waiting for delivery confirmation.${unknownHint} Call ${emergencyNum} if you need immediate help.`
          );
        } else if (overall === 'no_contacts') {
          setNotice('');
          setError(`Not sent. No trusted contacts configured — nobody was notified. Call ${emergencyNum}.${unknownHint}`);
          return;
        } else if (overall === 'failed') {
          setNotice('');
          setError(`Not sent. Call ${emergencyNum}.${unknownHint}`);
          return;
        } else {
          setNotice('');
          setError(`Saved to retry. Not sent yet. Call ${emergencyNum}.${unknownHint}`);
        }
        if (alert?.status === 'resolved') return;
      } catch {
        // Keep polling briefly; never claim delivered when status cannot be checked.
      }
      await new Promise((resolve) => setTimeout(resolve, 2_000));
    }
  }

  function scheduleShakeSos() {
    if (shakeDeadlineMs !== null) return;
    shakeFiredRef.current = false;
    setShakeRemainingSec(3);
    setShakeDeadlineMs(Date.now() + 3_000);
  }

  useEffect(() => {
    if (shakeDeadlineMs === null) return undefined;
    const evaluate = () => {
      if (shakeFiredRef.current) return;
      const leftMs = shakeDeadlineMs - Date.now();
      if (leftMs <= 0) {
        shakeFiredRef.current = true;
        setShakeDeadlineMs(null);
        setShakeRemainingSec(null);
        void triggerSos('shake');
      } else {
        setShakeRemainingSec(Math.max(1, Math.ceil(leftMs / 1000)));
      }
    };
    const releaseShakeGuard = registerBackGuard('shake-sos-countdown', () => !shakeFiredRef.current);
    evaluate();
    const interval = window.setInterval(evaluate, 200);
    document.addEventListener('visibilitychange', evaluate);
    window.addEventListener('focus', evaluate);
    return () => {
      releaseShakeGuard();
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', evaluate);
      window.removeEventListener('focus', evaluate);
    };
  }, [shakeDeadlineMs]);

  async function enableShake() {
    if (shakeListener.current) {
      setNotice('Shake SOS is already armed on this device.');
      return;
    }
    const Motion = DeviceMotionEvent as typeof DeviceMotionEvent & {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (Motion.requestPermission && (await Motion.requestPermission()) !== 'granted') {
      setNotice('Motion sensor permission was not granted.');
      return;
    }
    const listener = (event: DeviceMotionEvent) => {
      const a = event.accelerationIncludingGravity;
      const magnitude = Math.hypot(a?.x ?? 0, a?.y ?? 0, a?.z ?? 0);
      if (magnitude > 25) {
        const now = Date.now();
        spikes.current = [...spikes.current.filter((time) => now - time <= 1_500), now];
        if (spikes.current.length >= 3) {
          spikes.current = [];
          scheduleShakeSos();
        }
      }
    };
    shakeListener.current = listener;
    addEventListener('devicemotion', listener);
    setNotice('Shake SOS armed: three firm shakes within 1.5 seconds.');
  }

  useEffect(
    () => () => {
      if (shakeListener.current) removeEventListener('devicemotion', shakeListener.current);
    },
    []
  );

  useEffect(() => {
    setLargeTitleCollapsed(false);
    const sentinel = largeTitleSentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        setLargeTitleCollapsed(!entry.isIntersecting);
      },
      { rootMargin: '-56px 0px 0px 0px', threshold: 0 }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [view, user]);

  if (booting) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-sr-canvas">
        <BrandMark size="lg" />
        <p className="text-sm font-medium text-sr-ink-muted">Opening your private safety space…</p>
      </div>
    );
  }

  if (!user) {
    return (
      <ErrorBoundary variant="page" title="Sign-in view encountered an issue">
        <Suspense fallback={<FeatureLoader fullScreen label="Loading sign-in…" />}>
          <Auth
            config={config}
            sessionExpired={sessionExpired}
            statusNotice={notice}
            onReady={(info) => {
              if (info?.deletionCanceled) {
                setNotice('Welcome back — your scheduled account deletion has been canceled.');
              } else {
                setNotice('');
              }
              void bootstrap();
            }}
          />
        </Suspense>
      </ErrorBoundary>
    );
  }

  const meta = VIEW_META[view];
  const navigate = (nextView: View) => {
    const nextUrl = new URL(window.location.href);
    if (nextView === 'home') {
      nextUrl.searchParams.delete('view');
    } else {
      nextUrl.searchParams.set('view', nextView);
    }
    commitViewHistory(nextView, viewRef.current, nextUrl.toString());
    setView(nextView);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const mobileNav = NAV_ITEMS.filter((item) => ['home', 'journeys', 'contacts', 'alerts'].includes(item.id));
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <div className="min-h-dvh bg-sr-canvas text-sr-ink transition-colors lg:flex">
      {/* Skip links — first in DOM order for keyboard & screen-reader users */}
      <div className="sr-skip-links">
        <a href="#main-content" className="sr-skip-link">
          Skip to main content
        </a>
        <a href={`tel:${config.market.emergencyNumber}`} className="sr-skip-link sr-skip-link-emergency">
          <Phone className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Call {config.market.emergencyNumber}</span>
        </a>
      </div>

      {/* Desktop Navigation Rail */}
      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-64 lg:shrink-0 lg:flex-col lg:justify-between lg:overflow-y-auto lg:border-r lg:border-sr-border-subtle lg:bg-sr-surface lg:px-4 lg:py-6">
        <div className="space-y-5">
          <div className="flex items-center gap-3 px-2">
            <BrandMark size="sm" />
            <div className="min-w-0">
              <p className="text-sm font-bold leading-snug tracking-tight text-sr-ink [overflow-wrap:anywhere]">SafeRoam</p>
              <p className="text-xs font-medium leading-snug text-sr-ink-muted [overflow-wrap:anywhere]">Personal Safety</p>
            </div>
          </div>

          {view !== 'home' && (
            <a
              href="?view=home"
              onClick={(e) => {
                e.preventDefault();
                navigate('home');
              }}
              className="sr-press flex min-h-[44px] w-full items-center justify-between gap-2 rounded-[10px] border-[1.5px] border-sr-border-control bg-sr-inset px-3 py-2 text-xs font-bold text-sr-ink transition-colors hover:bg-sr-canvas"
            >
              <span className="flex min-w-0 items-center gap-2">
                <HomeIcon className="h-4 w-4 shrink-0 text-sr-brand-text" aria-hidden="true" />
                <span className="[overflow-wrap:anywhere]">Quick SOS on Home</span>
              </span>
            </a>
          )}

          <nav className="space-y-1" aria-label="Workspace navigation">
            <p className="px-3 pb-1.5 text-xs font-bold tracking-wide text-sr-ink-muted">
              Workspace
            </p>
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = view === item.id;
              const isAlerts = item.id === 'alerts';
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={isActive ? 'page' : undefined}
                  aria-label={isAlerts ? (unreadAlerts > 0 ? `Alerts (${unreadAlerts} unread)` : 'Alerts') : undefined}
                  onClick={() => navigate(item.id)}
                  className={`flex min-h-[44px] w-full items-center gap-3 rounded-[10px] border-l-[3px] px-3 py-2 text-sm font-bold transition-colors ${
                    isActive
                      ? 'border-l-sr-emergency bg-sr-brand text-sr-brand-ink dark:border-l-sr-brand-text'
                      : 'border-l-transparent text-sr-ink-secondary hover:bg-sr-inset hover:text-sr-ink'
                  }`}
                >
                  <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={isActive ? 2.2 : 1.9} aria-hidden="true" />
                  <span className="min-w-0 flex-1 text-left leading-snug [overflow-wrap:anywhere]">{item.label}</span>
                  {isAlerts && unreadAlerts > 0 && (
                    <span
                      aria-hidden="true"
                      className={`inline-flex min-w-[22px] shrink-0 items-center justify-center rounded-full px-1.5 py-0.5 text-xs font-bold tabular ${
                        isActive
                          ? 'bg-sr-surface text-sr-ink'
                          : 'bg-sr-brand-soft text-sr-brand-soft-ink'
                      }`}
                    >
                      {unreadAlerts > 99 ? '99+' : unreadAlerts}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="mt-6 space-y-2 border-t border-sr-border-subtle pt-4">
          <PWAInstallButton variant="sidebar" />
          <ThemeToggle />
          <button
            type="button"
            aria-current={view === 'settings' ? 'page' : undefined}
            onClick={() => navigate('settings')}
            className={`flex min-h-[44px] w-full items-center gap-3 rounded-[10px] border-l-[3px] px-3 py-2 text-sm font-bold transition-colors ${
              view === 'settings'
                ? 'border-l-sr-emergency bg-sr-brand text-sr-brand-ink dark:border-l-sr-brand-text'
                : 'border-l-transparent text-sr-ink-secondary hover:bg-sr-inset hover:text-sr-ink'
            }`}
          >
            <SettingsIcon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.9} aria-hidden="true" />
            <span className="min-w-0 text-left [overflow-wrap:anywhere]">Settings</span>
          </button>

          <div className="flex items-center gap-3 rounded-[12px] border border-sr-border-card bg-sr-inset px-3 py-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sr-brand text-xs font-bold text-sr-brand-ink">
              {user.name?.[0]?.toUpperCase() ?? 'S'}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold leading-snug text-sr-ink [overflow-wrap:anywhere]">{user.name}</p>
              <p className="text-xs leading-snug text-sr-ink-muted [overflow-wrap:anywhere]">
                {online ? user.email : 'Offline · Queuing'}
              </p>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Stage */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Clean Single-Row Top Bar — keeps Call 112 prominent down to 320px */}
        <header className="sr-material-bar sticky top-0 z-30 border-b border-sr-border-subtle pt-safe">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 py-2.5 pr-[max(0.75rem,env(safe-area-inset-right))] pl-[max(0.75rem,env(safe-area-inset-left))] sm:gap-4 sm:py-3 sm:pr-[max(1.5rem,env(safe-area-inset-right))] sm:pl-[max(1.5rem,env(safe-area-inset-left))] lg:px-10">
            <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
              <span className="lg:hidden">
                <BrandMark size="sm" />
              </span>
              <div className="min-w-0">
                <p className="hidden text-xs font-semibold text-sr-ink-muted lg:block">
                  SafeRoam <span className="mx-1 text-sr-border-card">/</span> {meta.eyebrow}
                </p>
                {/* Compact mobile title only enters flow once large title scrolls away */}
                {largeTitleCollapsed && (
                  <span
                    aria-hidden="true"
                    className="block text-base font-bold leading-snug tracking-tight text-sr-ink [overflow-wrap:anywhere] lg:hidden"
                  >
                    {view === 'home' ? `${greeting}, ${user.name?.split(' ')[0]}` : meta.title}
                  </span>
                )}
                <h1 className="hidden text-xl font-bold leading-snug tracking-tight text-sr-ink [overflow-wrap:anywhere] lg:block">
                  {view === 'home' ? `${greeting}, ${user.name?.split(' ')[0]}` : meta.title}
                </h1>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
              <div className={largeTitleCollapsed ? 'hidden min-[420px]:block' : undefined}>
                <QuantumCipherBadge compact />
              </div>
              <span className="hidden sm:inline-flex">
                <PWAInstallButton variant="compact" />
              </span>
              <div className="hidden sm:block lg:hidden">
                <ThemeToggle compact />
              </div>

              <a
                href={`tel:${config.market.emergencyNumber}`}
                aria-label={`Call emergency number ${config.market.emergencyNumber}`}
                className={`${BTN_EMERGENCY} shrink-0 px-2.5 text-sm sm:px-4`}
              >
                <Phone className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Call {config.market.emergencyNumber}</span>
              </a>
            </div>
          </div>
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-6xl flex-1 pt-4 pr-[max(1rem,env(safe-area-inset-right))] pb-28 pl-[max(1rem,env(safe-area-inset-left))] focus:outline-none sm:pt-6 sm:pr-[max(1.5rem,env(safe-area-inset-right))] sm:pl-[max(1.5rem,env(safe-area-inset-left))] md:pr-[max(2rem,env(safe-area-inset-right))] md:pl-[max(2rem,env(safe-area-inset-left))] lg:px-10 lg:pb-10"
        >
          {/* Collapsing Large Title on compact viewports */}
          <div className="mb-4 lg:hidden">
            <p className="text-caption-1 font-semibold text-sr-ink-muted">{meta.eyebrow}</p>
            <h1 className="text-large-title mt-0.5 text-sr-ink [overflow-wrap:anywhere]">
              {view === 'home' ? `${greeting}, ${user.name?.split(' ')[0]}` : meta.title}
            </h1>
            <div ref={largeTitleSentinelRef} className="h-px w-full" aria-hidden="true" />
          </div>

          {/* PWA Offline / Reconnected / Update Banners */}
          <PWABanners emergencyNumber={config.market.emergencyNumber} userName={user.name} />

          {/* Inline Feedback Banners */}
          {(notice || error) && (
            <div
              role="status"
              className={`mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[14px] border-[1.5px] px-4 py-3 text-sm font-medium ${
                error
                  ? 'border-sr-emergency-ring bg-sr-emergency-soft text-sr-emergency-soft-ink'
                  : 'border-sr-border-card bg-sr-surface text-sr-ink'
              }`}
            >
              <span className="flex min-w-0 flex-1 items-center gap-2.5">
                {error ? (
                  <CircleAlert className="h-5 w-5 shrink-0" aria-hidden="true" />
                ) : (
                  <ShieldCheck className="h-5 w-5 shrink-0 text-sr-success" aria-hidden="true" />
                )}
                <span className="min-w-0 [overflow-wrap:anywhere]">{error || notice}</span>
              </span>
              <div className="flex items-center gap-2">
                {sosTimedOut && (
                  <a
                    href={`tel:${config.market.emergencyNumber}`}
                    className={`${BTN_EMERGENCY} px-3.5 text-sm`}
                  >
                    <Phone className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Call {config.market.emergencyNumber}</span>
                  </a>
                )}
                <button
                  type="button"
                  aria-label="Dismiss message"
                  onClick={() => {
                    setError('');
                    setNotice('');
                    setSosTimedOut(false);
                  }}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] border-[1.5px] border-sr-border-control bg-sr-surface text-sr-ink-secondary hover:bg-sr-inset hover:text-sr-ink"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {sosAuthWarning && (
            <div
              role="alert"
              aria-live="assertive"
              className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[14px] border-2 border-sr-emergency-ring bg-sr-emergency-soft p-4 text-sr-emergency-soft-ink"
            >
              <span className="flex min-w-0 items-center gap-2.5 text-sm font-bold">
                <ShieldAlert className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span className="min-w-0 [overflow-wrap:anywhere]">Your SOS has not been sent. Call {config.market.emergencyNumber}.</span>
              </span>
              <a
                href={`tel:${config.market.emergencyNumber}`}
                className={`${BTN_EMERGENCY} min-h-[44px] px-4 text-sm`}
              >
                <Phone className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Call {config.market.emergencyNumber}</span>
              </a>
            </div>
          )}

          {(!user.emailVerified || (user.phone && !user.phoneVerified)) && (
            <div
              role="status"
              className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-sr-warning bg-sr-warning-soft px-4 py-3 text-sm text-sr-warning-soft-ink"
            >
              <div className="flex min-w-0 items-center gap-2">
                <CircleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">
                  {!user.emailVerified && user.phone && !user.phoneVerified
                    ? 'Verify your email and phone to secure account recovery and alerts.'
                    : !user.emailVerified
                      ? 'Verify your email'
                      : 'Verify your phone'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => navigate('settings')}
                className="sr-press inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[10px] border-[1.5px] border-sr-border-control bg-sr-surface px-3.5 text-xs font-bold text-sr-ink hover:bg-sr-inset"
              >
                Verify now
              </button>
            </div>
          )}

          {shakeDeadlineMs !== null && (
            <div
              role="alert"
              aria-live="assertive"
              className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[14px] border-2 border-sr-emergency-ring bg-sr-emergency-soft p-4 text-sr-emergency-soft-ink"
            >
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
                <div>
                  <p className="text-base font-bold">Shake SOS detected</p>
                  <p className="text-sm">
                    Alerting your trusted circle in{' '}
                    <span className="font-mono font-bold tabular">{shakeRemainingSec ?? 3}</span>s…
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (shakeFiredRef.current) return;
                    shakeFiredRef.current = true;
                    setShakeDeadlineMs(null);
                    setShakeRemainingSec(null);
                    void triggerSos('shake');
                  }}
                  className={BTN_EMERGENCY}
                >
                  <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Send SOS now</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    shakeFiredRef.current = true;
                    setShakeDeadlineMs(null);
                    setShakeRemainingSec(null);
                  }}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[10px] border-[1.5px] border-sr-border-control bg-sr-surface px-3.5 py-2 text-sm font-bold text-sr-ink hover:bg-sr-inset"
                >
                  <X className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Cancel SOS</span>
                </button>
              </div>
            </div>
          )}

          <ErrorBoundary
            variant="section"
            resetKey={view}
            title={`Could not display ${VIEW_META[view].title}`}
          >
            <Suspense fallback={<FeatureLoader label={`Loading ${VIEW_META[view].title.toLowerCase()}…`} />}>
              <div>
            {view === 'home' && (
              <Home
                config={config}
                active={active}
                isOffline={!online}
                onChanged={loadSession}
                onShareToken={setShareToken}
                onSos={() => void triggerSos()}
                onNavigate={navigate}
                setNotice={setNotice}
              />
            )}
            {view === 'journeys' && <Journeys onStartJourney={() => navigate('home')} />}
            {view === 'contacts' && <Contacts setNotice={setNotice} />}
            {view === 'checkins' && <Checkins setNotice={setNotice} />}
            {view === 'zones' && <UnsafeZones config={config} setNotice={setNotice} />}
            {view === 'alerts' && <Alerts setNotice={setNotice} />}
            {view === 'tools' && (
              <Tools
                config={config}
                active={active}
                shareToken={shareToken}
                setShareToken={setShareToken}
                enableShake={enableShake}
                setFakeCall={setFakeCall}
                setNotice={setNotice}
              />
            )}
            {view === 'settings' && (
              <Settings
                config={config}
                user={user}
                onUserRefresh={bootstrap}
                setNotice={setNotice}
                onLogout={requestLogout}
              />
            )}
              </div>
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar — solid surface (no blur), minimum 12px labels, red accent active state */}
      <nav
        aria-label="Primary navigation"
        className="fixed right-0 bottom-0 left-0 z-40 grid min-h-16 grid-cols-5 items-stretch border-t border-sr-border-subtle bg-sr-surface pt-1 pr-safe pb-safe pl-safe lg:hidden"
      >
        {mobileNav.map((item) => {
          const Icon = item.icon;
          const isActive = view === item.id;
          const isAlerts = item.id === 'alerts';
          return (
            <button
              key={item.id}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              aria-label={isAlerts ? (unreadAlerts > 0 ? `Alerts (${unreadAlerts} unread)` : 'Alerts') : undefined}
              onClick={() => navigate(item.id)}
              className={`relative flex min-h-[48px] min-w-0 flex-col items-center justify-center gap-0.5 px-1 py-1.5 transition-colors ${
                isActive ? 'text-sr-brand-text' : 'text-sr-ink-muted'
              }`}
            >
              <span className="relative inline-flex items-center justify-center">
                <Icon className="h-5 w-5 shrink-0" strokeWidth={isActive ? 2.3 : 1.9} aria-hidden="true" />
                {isAlerts && unreadAlerts > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute -top-1.5 -right-3 inline-flex min-w-[18px] items-center justify-center rounded-full bg-sr-brand px-1 text-xs font-bold leading-4 text-sr-brand-ink tabular"
                  >
                    {unreadAlerts > 99 ? '99+' : unreadAlerts}
                  </span>
                )}
              </span>
              <span className="max-w-full text-center text-xs font-bold leading-tight [overflow-wrap:anywhere]">
                {item.shortLabel ?? item.label}
              </span>
            </button>
          );
        })}
        <button
          type="button"
          aria-expanded={mobileMenuOpen}
          aria-label={unreadAlerts > 0 ? 'More navigation options (unread alerts)' : 'More navigation options'}
          onClick={() => setMobileMenuOpen((open) => !open)}
          className={`relative flex min-h-[48px] min-w-0 flex-col items-center justify-center gap-0.5 px-1 py-1.5 ${
            mobileMenuOpen || ['checkins', 'zones', 'tools', 'settings'].includes(view)
              ? 'text-sr-brand-text'
              : 'text-sr-ink-muted'
          }`}
        >
          <span className="relative inline-flex items-center justify-center">
            <Ellipsis className="h-5 w-5 shrink-0" aria-hidden="true" />
            {unreadAlerts > 0 && (
              <span
                aria-hidden="true"
                className="absolute -top-0.5 -right-1.5 h-2 w-2 rounded-full bg-sr-brand-text"
              />
            )}
          </span>
          <span className="max-w-full text-center text-xs font-bold leading-tight [overflow-wrap:anywhere]">More</span>
        </button>
      </nav>

      {/* Mobile Action Sheet */}
      <Sheet
        open={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        title="Safety Workspace"
        initialDetent="medium"
      >
        <div className="grid grid-cols-2 gap-3 pt-1">
          {[
            ...NAV_ITEMS.filter((item) => ['checkins', 'zones', 'tools'].includes(item.id)),
            { id: 'settings' as View, label: 'Settings', icon: SettingsIcon },
          ].map((item) => {
            const Icon = item.icon;
            const isActive = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => navigate(item.id)}
                className={`sr-press flex min-h-[60px] items-start gap-3 rounded-[12px] border-[1.5px] border-sr-border-control p-3.5 text-left transition-colors ${
                  isActive ? 'bg-sr-inset' : 'bg-sr-surface hover:bg-sr-inset'
                }`}
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-sr-border-subtle bg-sr-inset text-sr-brand-text">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <strong className="block text-sm font-bold leading-snug text-sr-ink [overflow-wrap:anywhere]">{item.label}</strong>
                  <span className="mt-0.5 block text-xs leading-snug text-sr-ink-muted [overflow-wrap:anywhere]">
                    {VIEW_META[item.id].eyebrow}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        <div className="mt-4 space-y-2 border-t border-sr-border-subtle pt-4">
          <div className="flex items-center justify-between gap-2 min-[420px]:hidden">
            <span className="text-xs font-bold text-sr-ink-secondary">Connection security</span>
            <QuantumCipherBadge compact />
          </div>
          <PWAInstallButton variant="sidebar" />
          <ThemeToggle />
          <button
            type="button"
            disabled={logoutBusy}
            onClick={() => void requestLogout()}
            className="sr-press flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[10px] border-[1.5px] border-sr-border-control bg-sr-surface px-4 py-2 text-center text-sm font-bold leading-snug text-sr-ink transition-colors hover:bg-sr-inset [overflow-wrap:anywhere]"
          >
            <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Log out</span>
          </button>
        </div>
      </Sheet>

      <Sheet
        open={logoutWarningOpen}
        onClose={() => setLogoutWarningOpen(false)}
        title="Unsent safety alert"
        initialDetent="medium"
      >
        <div className="space-y-4">
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-[12px] border-2 border-sr-emergency-ring bg-sr-emergency-soft p-3.5 text-sm font-semibold text-sr-emergency-soft-ink"
          >
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <p className="min-w-0 [overflow-wrap:anywhere]">
              {logoutQueueSummary && logoutQueueSummary.sosCount > 0
                ? `An SOS has not been sent yet. Call ${config.market.emergencyNumber}, or stay signed in until it sends.`
                : `You have ${logoutQueueSummary?.pingCount ?? 0} unsent location update(s). Stay signed in until they send.`}
            </p>
          </div>
          <div className="flex flex-col gap-2.5">
            <a
              href={`tel:${config.market.emergencyNumber}`}
              className={`${BTN_EMERGENCY} min-h-[44px] w-full`}
            >
              <Phone className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Call {config.market.emergencyNumber}</span>
            </a>
            <button
              type="button"
              className={`${BTN_SECONDARY} min-h-[44px] w-full`}
              onClick={() => setLogoutWarningOpen(false)}
            >
              Stay signed in
            </button>
            <button
              type="button"
              className="sr-press min-h-[44px] w-full rounded-[10px] border-[1.5px] border-sr-border-control bg-sr-surface px-4 py-2 text-sm font-bold text-sr-emergency-soft-ink hover:bg-sr-emergency-soft"
              onClick={() => {
                setLogoutWarningOpen(false);
                setLogoutDiscardConfirmOpen(true);
              }}
            >
              Discard and log out
            </button>
          </div>
        </div>
      </Sheet>

      <ActionSheet
        open={logoutDiscardConfirmOpen}
        title="Discard unsent alert and log out?"
        message="This will permanently delete the unsent SOS or location updates stored on this device. Trusted contacts will NOT be notified."
        confirmLabel="Discard and log out"
        cancelLabel="Stay signed in"
        busy={logoutBusy}
        onConfirm={() => void performLogout(true)}
        onCancel={() => setLogoutDiscardConfirmOpen(false)}
      />

      {/* Discreet Incoming Call Overlay */}
      {fakeCall && (
        <div
          data-theme="dark"
          className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-sr-canvas/98 pt-[max(4rem,env(safe-area-inset-top))] pr-[max(1.5rem,env(safe-area-inset-right))] pb-[max(4rem,env(safe-area-inset-bottom))] pl-[max(1.5rem,env(safe-area-inset-left))] text-sr-ink"
        >
          <div className="text-center">
            <p className="text-xs font-semibold tracking-[0.2em] uppercase text-sr-ink-muted">Incoming Call</p>
            <h2 className="mt-3 text-4xl font-bold tracking-tight">{config.fakeCallCallerName}</h2>
            <p className="mt-1 text-sm text-sr-ink-secondary">Mobile · India</p>
          </div>

          <div className="relative flex h-28 w-28 items-center justify-center">
            <span className="absolute inset-0 rounded-full bg-sr-ink/10 animate-pulse-ring" />
            <BrandMark size="lg" />
          </div>

          <div className="flex w-full max-w-xs items-center justify-around">
            <button
              type="button"
              aria-label="Decline call"
              onClick={() => setFakeCall(false)}
              className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-sr-emergency-ring bg-sr-emergency text-sr-emergency-ink"
            >
              <Phone className="h-7 w-7 rotate-[135deg]" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Accept call"
              onClick={() => setFakeCall(false)}
              className="sr-press flex h-16 w-16 items-center justify-center rounded-full border-2 border-sr-success-soft-ink bg-sr-success text-sr-success-ink"
            >
              <PhoneCall className="h-7 w-7" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default AuthenticatedApp;
