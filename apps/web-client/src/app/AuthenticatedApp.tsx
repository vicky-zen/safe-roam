import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { CircleAlert, Ellipsis, Phone, PhoneCall, ShieldCheck, X, Settings as SettingsIcon } from 'lucide-react';
import { api, ApiError, logout } from '../lib/api';
import { rotatePqcSession } from '../lib/quantumCrypto';
import { flushOfflineQueue, queuePing, queueSos, requestBackgroundSync } from '../lib/pingQueue';
import { NAV_ITEMS, VIEW_META, BrandMark, message } from '../lib/ui';
import type { ClientConfig, Session, User, View } from '../types/app';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { FeatureLoader } from '../components/ui/FeatureLoader';
import { QuantumCipherBadge } from '../components/QuantumCipherBadge';
import { PWAInstallButton } from '../components/pwa/PWAInstallButton';
import { PWABanners } from '../components/pwa/PWABanners';
import { ThemeToggle } from '../components/ui/ThemeToggle';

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
  const [pendingSos, setPendingSos] = useState<number | null>(null);
  const [fakeCall, setFakeCall] = useState(false);
  const [shareToken, setShareToken] = useState<string | null>(null);
  const worker = useRef<Worker | null>(null);
  const spikes = useRef<number[]>([]);
  const shakeListener = useRef<((event: DeviceMotionEvent) => void) | null>(null);
  const hadSessionRef = useRef(false);

  const loadSession = useCallback(async () => {
    try {
      setActive(await api<Session | null>('/sessions/active'));
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 401) {
        if (hadSessionRef.current) setSessionExpired(true);
        setUser(null);
        return;
      }
      setError(message(reason));
    }
  }, []);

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

  const flushQueue = useCallback(async () => {
    const result = await flushOfflineQueue();
    if (result.sosSent > 0) {
      setError('');
      setNotice(
        result.sosDeduplicated > 0
          ? 'Queued SOS confirmed — alert was already recorded with no duplicate created.'
          : 'Connection restored — queued SOS has been sent. Open Alerts to confirm contact delivery.'
      );
      await loadSession();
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

    // Fallback polling for browsers without Background Sync (e.g. iOS Safari / Firefox)
    const fallbackInterval = window.setInterval(() => {
      if (navigator.onLine) {
        void flushQueue();
      }
    }, 20_000);

    // Attempt an initial flush on mount in case items survived a reload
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
    if (!active) return;
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const id = crypto.randomUUID();
        const payload = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: position.coords.accuracy,
          speed: position.coords.speed,
          heading: position.coords.heading,
          metadata: { capturedAt: new Date(position.timestamp).toISOString(), online: navigator.onLine },
        };
        if (!navigator.onLine) {
          await queuePing({ id, sessionId: active.sessionId, capturedAt: position.timestamp, payload });
          void requestBackgroundSync();
          return;
        }
        try {
          await api(`/sessions/${active.sessionId}/ping`, {
            method: 'POST',
            headers: { 'x-idempotency-key': id },
            body: JSON.stringify(payload),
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

  async function triggerSos(source = 'manual') {
    const sosSource: 'manual' | 'shake' = source === 'shake' ? 'shake' : 'manual';
    if (!active) {
      if (!navigator.onLine) {
        setError(
          `SOS has NOT been sent — you are offline. Call or text ${config.market.emergencyNumber} directly.`
        );
      } else {
        setNotice('Start a monitored journey before sending a journey SOS.');
      }
      return;
    }

    const idempotencyKey = crypto.randomUUID();
    const sosMessage = `${sosSource === 'shake' ? 'Shake' : 'Manual'} SOS from SafeRoam PWA.`;
    const parsedLat = active.lastLat != null ? Number(active.lastLat) : null;
    const parsedLng = active.lastLng != null ? Number(active.lastLng) : null;
    const lastLat = parsedLat !== null && Number.isFinite(parsedLat) ? parsedLat : null;
    const lastLng = parsedLng !== null && Number.isFinite(parsedLng) ? parsedLng : null;

    if (!navigator.onLine) {
      await queueSos({
        id: idempotencyKey,
        sessionId: active.sessionId,
        message: sosMessage,
        source: sosSource,
        capturedAt: Date.now(),
        lastLat,
        lastLng,
      });
      await requestBackgroundSync();
      setNotice('');
      setError(
        `SOS has NOT been sent. You are offline — it is saved on this device and trusted contacts have NOT been notified. Call or text ${config.market.emergencyNumber} directly.`
      );
      return;
    }

    try {
      const result = await api<{
        alertId?: string;
        deliveryStatus?: 'dispatched' | 'queued_for_retry';
        deliveryError?: string;
      }>(`/sessions/${active.sessionId}/sos`, {
        method: 'POST',
        headers: { 'x-idempotency-key': idempotencyKey },
        body: JSON.stringify({ message: sosMessage }),
      });
      if (result?.deliveryStatus === 'queued_for_retry') {
        setNotice(
          'SOS recorded and queued for retry. Trusted contacts have not been notified yet — open Alerts to check delivery.'
        );
      } else {
        setNotice('SOS alert recorded. Open Alerts to confirm whether trusted contacts were notified.');
      }
      await loadSession();
    } catch (reason) {
      const isNetworkFailure = !(reason instanceof ApiError) || reason.status === 0;
      if (isNetworkFailure) {
        await queueSos({
          id: idempotencyKey,
          sessionId: active.sessionId,
          message: sosMessage,
          source: sosSource,
          capturedAt: Date.now(),
          lastLat,
          lastLng,
        });
        await requestBackgroundSync();
        setNotice('');
        setError(
          `SOS has NOT been sent due to a connection failure. It is saved on this device — call or text ${config.market.emergencyNumber} directly.`
        );
        return;
      }
      setError(message(reason));
    }
  }

  function scheduleShakeSos() {
    if (pendingSos) return;
    const timeout = window.setTimeout(() => {
      setPendingSos(null);
      void triggerSos('shake');
    }, 2_000);
    setPendingSos(timeout);
  }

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

  if (booting) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-[#FAF9F7] dark:bg-[#0D0F14]">
        <BrandMark size="lg" />
        <p className="text-sm font-medium text-[#5C6270] dark:text-[#949BA8]">Opening your private safety space…</p>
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
    setView(nextView);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const mobileNav = NAV_ITEMS.filter((item) => ['home', 'journeys', 'contacts', 'alerts'].includes(item.id));
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <div className="min-h-dvh bg-[#FAF9F7] text-[#111318] transition-colors dark:bg-[#0D0F14] dark:text-[#F5F3EF] lg:flex">
      {/* Desktop Navigation Rail */}
      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-64 lg:shrink-0 lg:flex-col lg:justify-between lg:border-r lg:border-[#E8E3DC] lg:bg-white lg:px-4 lg:py-6 dark:lg:border-[#252A36] dark:lg:bg-[#14171F]">
        <div className="space-y-6">
          <div className="flex items-center gap-3 px-2">
            <BrandMark size="sm" />
            <div className="min-w-0">
              <p className="truncate text-sm font-extrabold tracking-tight text-[#111318] dark:text-[#F5F3EF]">SafeRoam</p>
              <p className="truncate text-[11px] font-medium text-[#7A818F] dark:text-[#949BA8]">Personal Safety</p>
            </div>
          </div>

          <nav className="space-y-1" aria-label="Workspace navigation">
            <p className="px-3 pb-1.5 text-[10px] font-bold tracking-[0.14em] uppercase text-[#8E94A0] dark:text-[#7E8594]">
              Workspace
            </p>
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => navigate(item.id)}
                  className={`flex min-h-[42px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold transition-all ${
                    isActive
                      ? 'bg-[#111318] text-white shadow-xs dark:bg-[#F5F3EF] dark:text-[#111318]'
                      : 'text-[#4C5260] hover:bg-[#F5F2EE] hover:text-[#111318] dark:text-[#C6C1B8] dark:hover:bg-[#1C202B] dark:hover:text-[#F5F3EF]'
                  }`}
                >
                  <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={isActive ? 2.2 : 1.8} />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-2 border-t border-[#EFECE7] pt-4 dark:border-[#252A36]">
          <PWAInstallButton variant="sidebar" />
          <ThemeToggle />
          <button
            type="button"
            onClick={() => navigate('settings')}
            className={`flex min-h-[42px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold transition-all ${
              view === 'settings'
                ? 'bg-[#111318] text-white dark:bg-[#F5F3EF] dark:text-[#111318]'
                : 'text-[#4C5260] hover:bg-[#F5F2EE] hover:text-[#111318] dark:text-[#C6C1B8] dark:hover:bg-[#1C202B] dark:hover:text-[#F5F3EF]'
            }`}
          >
            <SettingsIcon className="h-[18px] w-[18px]" strokeWidth={1.8} />
            <span>Settings</span>
          </button>

          <div className="flex items-center gap-3 rounded-2xl border border-[#EFECE7] bg-[#FAF9F7] px-3 py-2.5 dark:border-[#252A36] dark:bg-[#1C202B]">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#111318] text-xs font-bold text-white dark:bg-[#F5F3EF] dark:text-[#111318]">
              {user.name?.[0]?.toUpperCase() ?? 'S'}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-bold text-[#111318] dark:text-[#F5F3EF]">{user.name}</p>
              <p className="truncate text-[11px] text-[#7A818F] dark:text-[#949BA8]">
                {online ? user.email : 'Offline · Queuing'}
              </p>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Stage */}
      <div className="flex min-w-0 flex-1 flex-col pb-24 lg:pb-10">
        {/* Clean Single-Row Top Bar */}
        <header className="sticky top-0 z-30 border-b border-[#E8E3DC] bg-[#FAF9F7]/90 pt-safe backdrop-blur-md dark:border-[#252A36] dark:bg-[#0D0F14]/90">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-2.5 px-4 py-3 sm:gap-4 sm:px-6 sm:py-3.5 lg:px-10">
            <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
              <span className="lg:hidden">
                <BrandMark size="sm" />
              </span>
              <div className="min-w-0">
                <p className="hidden text-[11px] font-semibold tracking-wide text-[#7A818F] sm:block dark:text-[#949BA8]">
                  SafeRoam <span className="mx-1 text-[#C6BEB4] dark:text-[#3A4152]">/</span> {meta.eyebrow}
                </p>
                <h1 className="truncate text-base font-extrabold tracking-tight text-[#111318] sm:text-xl dark:text-[#F5F3EF]">
                  {view === 'home' ? `${greeting}, ${user.name?.split(' ')[0]}` : meta.title}
                </h1>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
              <QuantumCipherBadge compact />
              <PWAInstallButton variant="compact" />
              <div className="lg:hidden">
                <ThemeToggle compact />
              </div>

              <a
                href={`tel:${config.market.emergencyNumber}`}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#D92D4B] px-3 py-2 text-xs font-bold text-white shadow-xs transition-colors hover:bg-[#B8203B] sm:px-3.5 dark:bg-[#F04462] dark:hover:bg-[#D92D4B]"
              >
                <Phone className="h-3.5 w-3.5 shrink-0" />
                <span className="whitespace-nowrap">Call {config.market.emergencyNumber}</span>
              </a>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-5 sm:px-6 sm:pt-6 lg:px-10">
          {/* PWA Offline / Reconnected / Update Banners */}
          <PWABanners emergencyNumber={config.market.emergencyNumber} userName={user.name} />

          {/* Inline Feedback Banners */}
          {(notice || error) && (
            <div
              role="status"
              className={`mb-5 flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-sm font-medium animate-fade-up ${
                error
                  ? 'border-[#FECDD3] bg-[#FFF1F2] text-[#9F1239] dark:border-[#F04462]/30 dark:bg-[#F04462]/15 dark:text-[#FDA4AF]'
                  : 'border-[#E4DFD7] bg-white text-[#111318] shadow-xs dark:border-[#252A36] dark:bg-[#14171F] dark:text-[#F5F3EF]'
              }`}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                {error ? (
                  <CircleAlert className="h-4 w-4 shrink-0 text-[#D92D4B] dark:text-[#F04462]" />
                ) : (
                  <ShieldCheck className="h-4 w-4 shrink-0 text-[#0F9D68] dark:text-[#22C58B]" />
                )}
                <span className="min-w-0 break-words">{error || notice}</span>
              </span>
              <button
                type="button"
                aria-label="Dismiss message"
                onClick={() => {
                  setError('');
                  setNotice('');
                }}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#5C6270] hover:bg-black/5 dark:text-[#949BA8] dark:hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {pendingSos && (
            <div className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#D92D4B] bg-[#D92D4B] px-5 py-4 text-white shadow-lg">
              <div>
                <p className="text-sm font-extrabold">Shake SOS Detected</p>
                <p className="text-xs text-white/85">Alerting your trusted circle in 2 seconds…</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  clearTimeout(pendingSos);
                  setPendingSos(null);
                }}
                className="min-h-[40px] rounded-xl bg-white px-4 py-2 text-xs font-bold text-[#D92D4B]"
              >
                Cancel SOS
              </button>
            </div>
          )}

          <ErrorBoundary
            variant="section"
            resetKey={view}
            title={`Could not display ${VIEW_META[view].title}`}
          >
            <Suspense fallback={<FeatureLoader label={`Loading ${VIEW_META[view].title.toLowerCase()}…`} />}>
              <div key={view} className="animate-fade-up">
            {view === 'home' && (
              <Home
                config={config}
                active={active}
                onChanged={loadSession}
                onShareToken={setShareToken}
                onSos={() => void triggerSos()}
                onNavigate={navigate}
                setNotice={setNotice}
              />
            )}
            {view === 'journeys' && <Journeys />}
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
                onLogout={async () => {
                  const { disablePushNotifications } = await import('../lib/push');
                  await disablePushNotifications().catch(() => undefined);
                  await logout();
                  hadSessionRef.current = false;
                  setSessionExpired(false);
                  setUser(null);
                }}
              />
            )}
              </div>
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Primary navigation"
        className="fixed right-0 bottom-0 left-0 z-40 grid min-h-16 grid-cols-5 items-center border-t border-[#E8E3DC] bg-white/95 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] backdrop-blur-md dark:border-[#252A36] dark:bg-[#14171F]/95 lg:hidden"
      >
        {mobileNav.map((item) => {
          const Icon = item.icon;
          const isActive = view === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => navigate(item.id)}
              className={`flex min-h-[48px] flex-col items-center justify-center gap-1 transition-colors ${
                isActive
                  ? 'text-[#D92D4B] dark:text-[#F04462]'
                  : 'text-[#6B7280] dark:text-[#949BA8]'
              }`}
            >
              <Icon className="h-5 w-5" strokeWidth={isActive ? 2.2 : 1.8} />
              <span className="text-[10px] font-semibold tracking-tight">{item.label.split(' ')[0]}</span>
            </button>
          );
        })}
        <button
          type="button"
          aria-expanded={mobileMenuOpen}
          onClick={() => setMobileMenuOpen((open) => !open)}
          className={`flex min-h-[48px] flex-col items-center justify-center gap-1 ${
            mobileMenuOpen || ['checkins', 'zones', 'tools', 'settings'].includes(view)
              ? 'text-[#D92D4B] dark:text-[#F04462]'
              : 'text-[#6B7280] dark:text-[#949BA8]'
          }`}
        >
          <Ellipsis className="h-5 w-5" />
          <span className="text-[10px] font-semibold tracking-tight">More</span>
        </button>
      </nav>

      {/* Mobile Action Sheet */}
      {mobileMenuOpen && (
        <>
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 z-40 bg-black/50 backdrop-blur-xs lg:hidden"
          />
          <section
            role="dialog"
            aria-modal="true"
            aria-label="More SafeRoam features"
            className="fixed right-0 bottom-0 left-0 z-50 rounded-t-3xl border-t border-[#E8E3DC] bg-white px-5 pt-3 pb-[max(2rem,env(safe-area-inset-bottom))] shadow-2xl dark:border-[#252A36] dark:bg-[#14171F] lg:hidden"
          >
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-[#DDD7CE] dark:bg-[#32394A]" />
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-extrabold text-[#111318] dark:text-[#F5F3EF]">Safety Workspace</h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setMobileMenuOpen(false)}
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#F3F0EC] text-[#111318] dark:bg-[#1C202B] dark:text-[#F5F3EF]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {[
                ...NAV_ITEMS.filter((item) => ['checkins', 'zones', 'tools'].includes(item.id)),
                { id: 'settings' as View, label: 'Settings', icon: SettingsIcon },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    className="flex items-start gap-3 rounded-2xl border border-[#E8E3DC] bg-[#FAF9F7] p-3.5 text-left transition-colors hover:bg-[#F3F0EC] dark:border-[#252A36] dark:bg-[#1C202B] dark:hover:bg-[#252A36]"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-[#111318] shadow-xs dark:bg-[#14171F] dark:text-[#F5F3EF]">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0">
                      <strong className="block truncate text-sm font-bold text-[#111318] dark:text-[#F5F3EF]">{item.label}</strong>
                      <span className="mt-0.5 block truncate text-[11px] leading-snug text-[#5C6270] dark:text-[#949BA8]">
                        {VIEW_META[item.id].eyebrow}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="mt-4 space-y-2 border-t border-[#EFECE7] pt-4 dark:border-[#252A36]">
              <PWAInstallButton variant="sidebar" />
              <ThemeToggle />
            </div>
          </section>
        </>
      )}

      {/* Realistic Discreet Incoming Call Overlay */}
      {fakeCall && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-[#0E1117]/95 px-6 py-16 text-white backdrop-blur-xl">
          <div className="text-center">
            <p className="text-xs font-semibold tracking-[0.2em] uppercase text-white/55">Incoming Call</p>
            <h2 className="mt-3 text-4xl font-extrabold tracking-tight">{config.fakeCallCallerName}</h2>
            <p className="mt-1 text-sm text-white/70">Mobile · India</p>
          </div>

          <div className="relative flex h-28 w-28 items-center justify-center">
            <span className="absolute inset-0 rounded-full bg-white/15 animate-pulse-ring" />
            <BrandMark size="lg" />
          </div>

          <div className="flex w-full max-w-xs items-center justify-around">
            <button
              type="button"
              aria-label="Decline call"
              onClick={() => setFakeCall(false)}
              className="flex h-16 w-16 items-center justify-center rounded-full bg-[#D92D4B] text-white shadow-lg shadow-[#D92D4B]/30 transition-transform active:scale-95"
            >
              <Phone className="h-7 w-7 rotate-[135deg]" />
            </button>
            <button
              type="button"
              aria-label="Accept call"
              onClick={() => setFakeCall(false)}
              className="flex h-16 w-16 items-center justify-center rounded-full bg-[#0F9D68] text-white shadow-lg shadow-[#0F9D68]/30 transition-transform active:scale-95"
            >
              <PhoneCall className="h-7 w-7" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default AuthenticatedApp;
