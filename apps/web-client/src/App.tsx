import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BellRing,
  Camera,
  CircleAlert,
  CircleCheck,
  Ellipsis,
  House,
  Inbox,
  LoaderCircle,
  Map,
  Mic,
  Phone,
  Route,
  Settings as SettingsIcon,
  Share2,
  ShieldCheck,
  Users,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react';
import { api, ApiError, login, logout } from './lib/api';
import { queuePing, queuedPings, removePing } from './lib/pingQueue';
import type { LiveLocation } from './lib/tracking';
import saferoamLogo from './assets/safe-roam.svg';

type View = 'home' | 'journeys' | 'contacts' | 'checkins' | 'zones' | 'alerts' | 'tools' | 'settings';
type AppIconName = 'home' | 'journey' | 'contacts' | 'checkin' | 'map' | 'alerts' | 'tools' | 'settings' | 'phone' | 'camera' | 'audio' | 'share' | 'shield' | 'more' | 'loader' | 'error' | 'empty' | 'close';
type User = { id: string; name: string; email: string; phone?: string };
type Session = { sessionId: string; status: string; startedAt: string; expectedEndAt: string | null; destAddress?: string | null; lastPingAt?: string | null };
type Contact = { id: string; contactName: string; contactPhone: string | null; contactEmail: string | null; priorityLevel: number };
type Alert = { id: string; alertType: string; severity: string; status: string; createdAt: string; isRead?: boolean };
type Evidence = { id: string; type: string; title: string | null; content: string | null; createdAt: string };
type Checkin = { id: string; deadline: string; message: string | null; contactIds: string[] | null; status: string; createdAt: string };
type Zone = { id: string; lat: string; lng: string; radiusMeters: number; title: string | null; description: string | null; category: string; voteCount: number; verificationStatus: string; createdAt: string };
type TrackingPage = { sessionId: string; userName: string; status: string; lastLat: string | null; lastLng: string | null; lastPingAt: string | null; destAddress: string | null; hasAlert: boolean };
type EmergencyPage = { alertId: string; userName: string; alertType: string; severity: string; triggeredAt: string; lastLat: string | null; lastLng: string | null; sessionId: string | null };
type ConfigOption<T extends string | number> = { value: T; label: string };
type ClientConfig = {
  market: { countryCode: string; countryName: string; defaultPhonePrefix: string; emergencyNumber: string };
  journeyDurations: ConfigOption<number>[];
  transportModes: ConfigOption<string>[];
  snoozeDurations: ConfigOption<number>[];
  zoneCategories: ConfigOption<string>[];
  fakeCallDelays: ConfigOption<number>[];
  fakeCallCallerName: string;
};

const nav: Array<{ id: View; label: string; icon: AppIconName }> = [
  { id: 'home', label: 'Home', icon: 'home' }, { id: 'journeys', label: 'Journeys', icon: 'journey' },
  { id: 'contacts', label: 'Contacts', icon: 'contacts' }, { id: 'checkins', label: 'Check-ins', icon: 'checkin' },
  { id: 'zones', label: 'Community', icon: 'map' }, { id: 'alerts', label: 'Alerts', icon: 'alerts' },
  { id: 'tools', label: 'Safety tools', icon: 'tools' },
];

const viewMeta: Record<View, { eyebrow: string; title: string; description: string }> = {
  home: { eyebrow: 'Personal safety', title: 'Home', description: 'Start, monitor, and share a protected journey.' },
  journeys: { eyebrow: 'Travel history', title: 'Journeys', description: 'Your private record of monitored travel.' },
  contacts: { eyebrow: 'Trusted circle', title: 'Contacts', description: 'People SafeRoam can notify when you need support.' },
  checkins: { eyebrow: 'Safety schedule', title: 'Check-ins', description: 'Plan a deadline and let people know you are safe.' },
  zones: { eyebrow: 'Community intelligence', title: 'Community', description: 'Review and report nearby safety information.' },
  alerts: { eyebrow: 'Safety activity', title: 'Alerts', description: 'A clear history of safety signals and outcomes.' },
  tools: { eyebrow: 'Safety toolkit', title: 'Safety tools', description: 'Discreet utilities for evidence, sharing, and assistance.' },
  settings: { eyebrow: 'Your account', title: 'Settings', description: 'Control notifications, privacy, and device access.' },
};

function message(error: unknown): string { return error instanceof Error ? error.message : 'Something went wrong.'; }
function BrandMark({ small = false }: { small?: boolean }) {
  return <span className={`mark${small ? ' small' : ''}`}><img src={saferoamLogo} alt="" /></span>;
}

function AppIcon({ name }: { name: AppIconName }) {
  const icons: Record<AppIconName, LucideIcon> = {
    home: House,
    journey: Route,
    contacts: Users,
    checkin: CircleCheck,
    map: Map,
    alerts: BellRing,
    tools: Wrench,
    settings: SettingsIcon,
    phone: Phone,
    camera: Camera,
    audio: Mic,
    share: Share2,
    shield: ShieldCheck,
    more: Ellipsis,
    loader: LoaderCircle,
    error: CircleAlert,
    empty: Inbox,
    close: X,
  };
  const Icon = icons[name];
  return <Icon aria-hidden="true" size={20} strokeWidth={1.8} />;
}

function Auth({ onReady, config }: { onReady: () => void; config: ClientConfig }) {
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [name, setName] = useState(''); const [phone, setPhone] = useState(config.market.defaultPhonePrefix); const [registering, setRegistering] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false); const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      if (registering) {
        await api('/auth/register', { method: 'POST', body: JSON.stringify({ name: name.trim(), email: email.trim(), phone: phone.trim(), password, termsAccepted, privacyAccepted }) }, false);
      }
      await login(email.trim(), password); onReady();
    } catch (reason) { setError(message(reason)); } finally { setBusy(false); }
  }
  return <main className="auth-shell">
    <section className="brand-panel"><div className="brand-lockup"><BrandMark /><div><strong>SafeRoam</strong><small>Personal safety, thoughtfully connected</small></div></div><p className="eyebrow">{config.market.countryName.toUpperCase()}-FIRST PERSONAL SAFETY</p><h1>Move freely.<br />Stay connected.</h1><p>SafeRoam watches the journey you choose to share and brings trusted people in when something looks wrong.</p><div className="trust-row"><span><AppIcon name="shield" /> Private by design</span><span><AppIcon name="contacts" /> Human-led response</span></div></section>
    <form className="auth-card" onSubmit={submit}><div className="auth-card-brand"><BrandMark /><div><strong>SafeRoam</strong><small>Personal safety companion</small></div></div><div className="secure-label"><span className="status-dot" /> Secure account access</div><h2>{registering ? 'Create your account' : 'Welcome back'}</h2>
      {registering && <><label>Name<input autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} /></label><label>Mobile number<input type="tel" autoComplete="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} /></label></>}
      <label>Email<input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <label>Password<input type="password" autoComplete={registering ? 'new-password' : 'current-password'} minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
      {registering && <><label className="choice"><input type="checkbox" required checked={termsAccepted} onChange={(event) => setTermsAccepted(event.target.checked)} /> I accept the Terms and Conditions.</label><label className="choice"><input type="checkbox" required checked={privacyAccepted} onChange={(event) => setPrivacyAccepted(event.target.checked)} /> I accept the Privacy Policy.</label><p className="fine">Use at least eight characters, one uppercase letter, and one number.</p></>}
      {error && <p className="error" role="alert">{error}</p>}<button className="primary" disabled={busy}>{busy ? 'Please wait…' : registering ? 'Create account securely' : 'Sign in safely'}</button>
      <button className="auth-secondary" type="button" onClick={() => { setRegistering((value) => !value); setError(''); }}>{registering ? 'I already have an account' : 'Create a SafeRoam account'}</button>
      <p className="fine">Credentials are exchanged only through secure, HTTP-only cookies and never stored by this app.</p>
    </form>
  </main>;
}

function ResourceState({ kind, title, detail, onRetry }: { kind: 'loading' | 'empty' | 'error'; title: string; detail: string; onRetry?: () => void }) {
  return <div className={`empty resource-state ${kind}`} role={kind === 'error' ? 'alert' : 'status'} aria-live="polite">
    <span className={`resource-state-icon${kind === 'loading' ? ' spinning' : ''}`}><AppIcon name={kind === 'loading' ? 'loader' : kind === 'error' ? 'error' : 'empty'} /></span>
    <span className="empty-kicker">{kind === 'loading' ? 'Loading' : kind === 'error' ? 'Connection issue' : 'Nothing here yet'}</span>
    <h3>{title}</h3><p>{detail}</p>
    {kind === 'loading' && <div className="resource-skeleton" aria-hidden="true"><span /><span /><span /></div>}
    {kind === 'error' && onRetry && <button type="button" onClick={onRetry}>Try again</button>}
  </div>;
}
function Empty({ title, detail }: { title: string; detail: string }) { return <ResourceState kind="empty" title={title} detail={detail} />; }

export default function App() {
  const config = useResource<ClientConfig | null>('/config/client', null);
  if (config.loading) return <div className="splash"><BrandMark /><p>Loading SafeRoam…</p></div>;
  if (config.error || !config.data) return <main className="state-shell"><ResourceState kind="error" title="SafeRoam configuration unavailable" detail={config.error || 'The API returned no client configuration.'} onRetry={() => void config.reload()} /></main>;
  const match = location.pathname.match(/^\/(track|respond)\/([^/]+)\/?$/);
  if (match?.[1] === 'track') return <PublicTracking token={decodeURIComponent(match[2]!)} config={config.data} />;
  if (match?.[1] === 'respond') return <ContactResponse token={decodeURIComponent(match[2]!)} config={config.data} />;
  return <AuthenticatedApp config={config.data} />;
}

function AuthenticatedApp({ config }: { config: ClientConfig }) {
  const [user, setUser] = useState<User | null>(null); const [booting, setBooting] = useState(true);
  const [view, setView] = useState<View>((new URLSearchParams(location.search).get('view') as View) || 'home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [active, setActive] = useState<Session | null>(null); const [online, setOnline] = useState(navigator.onLine);
  const [notice, setNotice] = useState(''); const [error, setError] = useState(''); const [installEvent, setInstallEvent] = useState<any>(null);
  const [pendingSos, setPendingSos] = useState<number | null>(null); const [fakeCall, setFakeCall] = useState(false);
  const [shareToken, setShareToken] = useState<string | null>(null);
  const worker = useRef<Worker | null>(null); const spikes = useRef<number[]>([]);
  const shakeListener = useRef<((event: DeviceMotionEvent) => void) | null>(null);

  const loadSession = useCallback(async () => {
    try { setActive(await api<Session | null>('/sessions/active')); } catch (reason) { if (!(reason instanceof ApiError && reason.status === 401)) setError(message(reason)); }
  }, []);
  const bootstrap = useCallback(async () => {
    setBooting(true); try { setUser(await api<User>('/users/me')); await loadSession(); } catch (reason) { if (!(reason instanceof ApiError && reason.status === 401)) setError(message(reason)); setUser(null); } finally { setBooting(false); }
  }, [loadSession]);
  useEffect(() => { void bootstrap(); }, [bootstrap]);
  useEffect(() => {
    if (!user || !('Notification' in window) || Notification.permission !== 'granted') return;
    let unsubscribe: () => void = () => {};
    void import('./lib/push').then(async ({ enablePushNotifications, listenForForegroundPush }) => {
      await enablePushNotifications(false);
      unsubscribe = await listenForForegroundPush(setNotice);
    }).catch(() => undefined);
    return () => unsubscribe();
  }, [user]);
  useEffect(() => {
    const onOnline = () => { setOnline(true); void flushPings(); }; const onOffline = () => setOnline(false);
    const beforeInstall = (event: Event) => { event.preventDefault(); setInstallEvent(event); };
    addEventListener('online', onOnline); addEventListener('offline', onOffline); addEventListener('beforeinstallprompt', beforeInstall);
    return () => { removeEventListener('online', onOnline); removeEventListener('offline', onOffline); removeEventListener('beforeinstallprompt', beforeInstall); };
  }, []);

  async function flushPings() {
    if (!navigator.onLine) return;
    const pending = await queuedPings();
    const sessionIds = [...new Set(pending.map((item) => item.sessionId))];
    for (const sessionId of sessionIds) {
      const sessionPings = pending.filter((item) => item.sessionId === sessionId);
      for (let offset = 0; offset < sessionPings.length; offset += 100) {
        const chunk = sessionPings.slice(offset, offset + 100);
        const batchId = `pwa:${sessionId}:${chunk[0]!.id}:${chunk[chunk.length - 1]!.id}`;
        try {
          await api(`/sessions/${sessionId}/pings/batch`, { method: 'POST', body: JSON.stringify({ batchId, pings: chunk.map((item) => ({ idempotencyKey: item.id, capturedAt: new Date(item.capturedAt).toISOString(), ping: item.payload })) }) });
          await Promise.all(chunk.map((item) => removePing(item.id)));
        } catch { return; }
      }
    }
  }
  const capturePing = useCallback(async () => {
    if (!active) return;
    navigator.geolocation.getCurrentPosition(async (position) => {
      const id = crypto.randomUUID();
      const payload = { lat: position.coords.latitude, lng: position.coords.longitude, accuracy: position.coords.accuracy, speed: position.coords.speed, heading: position.coords.heading, metadata: { capturedAt: new Date(position.timestamp).toISOString(), online: navigator.onLine } };
      if (!navigator.onLine) { await queuePing({ id, sessionId: active.sessionId, capturedAt: position.timestamp, payload }); return; }
      try { await api(`/sessions/${active.sessionId}/ping`, { method: 'POST', headers: { 'x-idempotency-key': id }, body: JSON.stringify(payload) }); }
      catch { await queuePing({ id, sessionId: active.sessionId, capturedAt: position.timestamp, payload }); }
    }, () => setNotice('Location is unavailable. Keep GPS enabled and SafeRoam open.'), { enableHighAccuracy: true, maximumAge: 10_000, timeout: 15_000 });
  }, [active]);
  useEffect(() => {
    if (!active) { worker.current?.postMessage({ command: 'stop' }); return; }
    worker.current ??= new Worker(new URL('./workers/ticker.worker.ts', import.meta.url), { type: 'module' });
    worker.current.onmessage = () => void capturePing(); worker.current.postMessage({ command: 'start', interval: 30_000 });
    return () => worker.current?.postMessage({ command: 'stop' });
  }, [active, capturePing]);

  useEffect(() => {
    const batteryApi = (navigator as Navigator & { getBattery?: () => Promise<{ level: number; addEventListener: (n: string, f: () => void) => void }> }).getBattery;
    if (!batteryApi) return;
    void batteryApi.call(navigator).then((battery) => { const check = () => { if (battery.level <= .08) setNotice('Battery critical (8%). Connect power now; tracking may stop.'); else if (battery.level <= .15) setNotice('Battery low (15%). Connect power to keep monitoring reliable.'); }; check(); battery.addEventListener('levelchange', check); }).catch(() => undefined);
  }, []);

  async function triggerSos(source = 'manual') {
    if (!active) { setNotice('Start a journey before triggering journey SOS.'); return; }
    try { await api(`/sessions/${active.sessionId}/sos`, { method: 'POST', body: JSON.stringify({ message: `${source === 'shake' ? 'Shake' : 'Manual'} SOS from the SafeRoam PWA.` }) }); setNotice('SOS sent to all active trusted contacts.'); await loadSession(); }
    catch (reason) { setError(message(reason)); }
  }
  function scheduleShakeSos() { if (pendingSos) return; const timeout = window.setTimeout(() => { setPendingSos(null); void triggerSos('shake'); }, 2_000); setPendingSos(timeout); }
  async function enableShake() {
    if (shakeListener.current) { setNotice('Shake SOS is already armed.'); return; }
    const Motion = DeviceMotionEvent as typeof DeviceMotionEvent & { requestPermission?: () => Promise<'granted' | 'denied'> };
    if (Motion.requestPermission && await Motion.requestPermission() !== 'granted') { setNotice('Motion permission was not granted.'); return; }
    const listener = (event: DeviceMotionEvent) => {
      const a = event.accelerationIncludingGravity; const magnitude = Math.hypot(a?.x ?? 0, a?.y ?? 0, a?.z ?? 0);
      if (magnitude > 25) { const now = Date.now(); spikes.current = [...spikes.current.filter((time) => now - time <= 1_500), now]; if (spikes.current.length >= 3) { spikes.current = []; scheduleShakeSos(); } }
    };
    shakeListener.current = listener; addEventListener('devicemotion', listener);
    setNotice('Shake SOS armed: three strong movements in 1.5 seconds.');
  }
  useEffect(() => () => { if (shakeListener.current) removeEventListener('devicemotion', shakeListener.current); }, []);

  if (booting) return <div className="splash"><BrandMark /><p>Opening your secure space…</p></div>;
  if (!user) return <Auth config={config} onReady={() => void bootstrap()} />;
  const meta = viewMeta[view];
  const navigate = (nextView: View) => { setView(nextView); setMobileMenuOpen(false); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const mobileNav = nav.filter((item) => ['home', 'journeys', 'contacts', 'alerts'].includes(item.id));
  return <div className="app-shell">
    <aside className="app-sidebar"><div className="logo"><BrandMark small /><div><strong>SafeRoam</strong><small>Personal safety</small></div></div><p className="nav-section-label">Workspace</p><nav>{nav.map((item) => <button key={item.id} className={view === item.id ? 'active' : ''} aria-current={view === item.id ? 'page' : undefined} onClick={() => navigate(item.id)}><span className="nav-icon"><AppIcon name={item.icon} /></span><span>{item.label}</span></button>)}</nav>
      <div className="sidebar-bottom"><button className={view === 'settings' ? 'active' : ''} onClick={() => navigate('settings')}><span className="nav-icon"><AppIcon name="settings" /></span><span>Settings</span></button><div className="profile"><span>{user.name?.[0] ?? 'S'}</span><div><strong>{user.name}</strong><small>{user.email}</small></div><i className="profile-status" aria-label="Account active" /></div></div>
    </aside>
    <main className="content"><header className="app-header"><div className="page-heading"><span className="mobile-app-mark"><BrandMark small /></span><div className="page-copy"><div className="header-breadcrumb"><span>SafeRoam</span><i>/</i><strong>{meta.eyebrow}</strong></div><h1>{view === 'home' ? `Good ${new Date().getHours() < 12 ? 'morning' : 'evening'}, ${user.name?.split(' ')[0]}` : meta.title}</h1><p className="page-description">{meta.description}</p></div></div><div className="header-actions"><div className={`protection-state ${active ? 'active' : ''}`}><span className="protection-icon"><AppIcon name="shield" /></span><span><strong>{active ? 'Journey protected' : 'Protection ready'}</strong><small>{active ? 'Monitoring every 30 seconds' : 'Start when you are ready'}</small></span></div><span className={`network-pill ${online ? 'online' : 'offline'}`}><i />{online ? 'Connected' : 'Offline · queuing'}</span>{installEvent && <button className="install-action" onClick={() => void installEvent.prompt()}>Install app</button>}<a className="dial" href={`tel:${config.market.emergencyNumber}`}><AppIcon name="phone" /> <span>Call {config.market.emergencyNumber}</span></a></div></header>
      {(notice || error) && <div className={error ? 'banner danger' : 'banner'} role="status">{error || notice}<button aria-label="Dismiss message" onClick={() => { setError(''); setNotice(''); }}><AppIcon name="close" /></button></div>}
      {pendingSos && <div className="sos-cancel"><strong>Shake SOS detected</strong><span>Sending in two seconds…</span><button onClick={() => { clearTimeout(pendingSos); setPendingSos(null); }}>Cancel SOS</button></div>}
      <div className="view-stage" key={view}>
        {view === 'home' && <Home config={config} active={active} onChanged={loadSession} onShareToken={setShareToken} onSos={() => void triggerSos()} setNotice={setNotice} />}
        {view === 'journeys' && <Journeys />}
        {view === 'contacts' && <Contacts />}
        {view === 'checkins' && <Checkins />}
        {view === 'zones' && <UnsafeZones config={config} setNotice={setNotice} />}
        {view === 'alerts' && <Alerts />}
        {view === 'tools' && <Tools config={config} active={active} shareToken={shareToken} setShareToken={setShareToken} enableShake={enableShake} setFakeCall={setFakeCall} setNotice={setNotice} />}
        {view === 'settings' && <Settings config={config} user={user} setNotice={setNotice} onLogout={async () => { const { disablePushNotifications } = await import('./lib/push'); await disablePushNotifications().catch(() => undefined); await logout(); setUser(null); }} />}
      </div>
    </main>
    <nav className="mobile-nav" aria-label="Primary navigation">{mobileNav.map((item) => <button key={item.id} className={view === item.id ? 'active' : ''} aria-current={view === item.id ? 'page' : undefined} onClick={() => navigate(item.id)}><span className="nav-icon"><AppIcon name={item.icon} /></span><span>{item.label}</span></button>)}<button className={mobileMenuOpen || ['checkins', 'zones', 'tools', 'settings'].includes(view) ? 'active' : ''} aria-expanded={mobileMenuOpen} onClick={() => setMobileMenuOpen((open) => !open)}><span className="nav-icon"><AppIcon name="more" /></span><span>More</span></button></nav>
    {mobileMenuOpen && <><button className="mobile-sheet-backdrop" aria-label="Close navigation" onClick={() => setMobileMenuOpen(false)} /><section className="mobile-sheet" role="dialog" aria-modal="true" aria-label="More SafeRoam features"><div className="sheet-handle" /><div className="sheet-heading"><div><p className="eyebrow">MORE</p><h2>Your safety workspace</h2></div><button aria-label="Close" onClick={() => setMobileMenuOpen(false)}><AppIcon name="close" /></button></div><div className="mobile-sheet-grid">{nav.filter((item) => ['checkins', 'zones', 'tools'].includes(item.id)).map((item) => <button key={item.id} onClick={() => navigate(item.id)}><span className="nav-icon"><AppIcon name={item.icon} /></span><span><strong>{item.label}</strong><small>{viewMeta[item.id].description}</small></span></button>)}<button onClick={() => navigate('settings')}><span className="nav-icon"><AppIcon name="settings" /></span><span><strong>Settings</strong><small>{viewMeta.settings.description}</small></span></button></div></section></>}
    {fakeCall && <div className="call-screen"><div className="call-avatar"><BrandMark /></div><p>Incoming SafeRoam call</p><h2>{config.fakeCallCallerName}</h2><span className="call-subtitle">Mobile</span><div><button className="decline" aria-label="Decline call" onClick={() => setFakeCall(false)}><AppIcon name="phone" /></button><button className="accept" aria-label="Accept call" onClick={() => setFakeCall(false)}><AppIcon name="phone" /></button></div></div>}
  </div>;
}

function Home({ config, active, onChanged, onShareToken, onSos, setNotice }: { config: ClientConfig; active: Session | null; onChanged: () => Promise<void>; onShareToken: (token: string | null) => void; onSos: () => void; setNotice: (v: string) => void }) {
  const [destination, setDestination] = useState('');
  const [duration, setDuration] = useState<number | null>(config.journeyDurations[0]?.value ?? null);
  const [transportMode, setTransportMode] = useState(config.transportModes[0]?.value ?? '');
  const [busy, setBusy] = useState(false);
  async function start(event: React.FormEvent) {
    event.preventDefault();
    if (duration == null || !transportMode) { setNotice('Journey options are unavailable. Reload the app and try again.'); return; }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(async (position) => {
      try {
        const candidates = await api<Array<{ lat: string; lon: string; display_name: string }>>(`/geocode/search?q=${encodeURIComponent(destination)}&countrycodes=in&limit=1`);
        const match = candidates[0];
        if (!match) throw new Error('No matching destination was found in India. Add a city or landmark and try again.');
        const created = await api<{ shareToken: string }>('/sessions/start', { method: 'POST', body: JSON.stringify({ originLat: position.coords.latitude, originLng: position.coords.longitude, originAddress: 'Current location', destLat: Number(match.lat), destLng: Number(match.lon), destAddress: match.display_name, transportMode, expectedDurationS: duration * 60, metadata: { clientPlatform: /iPad|iPhone|iPod/.test(navigator.userAgent) ? 'ios_pwa' : 'web' } }) });
        onShareToken(created.shareToken); await onChanged();
      }
      catch (reason) { setNotice(message(reason)); } finally { setBusy(false); }
    }, () => { setBusy(false); setNotice('Allow precise location to start monitoring.'); }, { enableHighAccuracy: true });
  }
  async function end() { if (!active) return; setBusy(true); try { await api(`/sessions/${active.sessionId}/end`, { method: 'POST' }); onShareToken(null); await onChanged(); } catch (reason) { setNotice(message(reason)); } finally { setBusy(false); } }
  async function snooze(minutes: number) { if (!active) return; await api(`/sessions/${active.sessionId}/snooze`, { method: 'POST', body: JSON.stringify({ durationMinutes: minutes }) }); setNotice(`Monitoring alerts snoozed for ${minutes} minutes.`); }
  return <><section className="hero-card"><div><p className="eyebrow">JOURNEY STATUS</p><h2>{active ? 'You’re being looked after.' : 'Where are you headed?'}</h2><p>{active ? `Monitoring began ${new Date(active.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. Keep this app open for best browser tracking.` : 'Start a monitored journey and SafeRoam will watch for silence, route deviation, and delays.'}</p></div><div className={`pulse ${active ? 'live' : ''}`}><span>{active ? 'LIVE' : 'READY'}</span></div></section>
    {!active ? <form className="start-card" onSubmit={start}><label>Destination<input required value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="e.g. Bengaluru City railway station" /></label><label>Expected journey<select value={duration ?? ''} onChange={(e) => setDuration(Number(e.target.value))} disabled={config.journeyDurations.length === 0}><option value="" disabled>No durations available</option>{config.journeyDurations.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label><label>Travel mode<select value={transportMode} onChange={(e) => setTransportMode(e.target.value)} disabled={config.transportModes.length === 0}><option value="" disabled>No travel modes available</option>{config.transportModes.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label><button className="primary" disabled={busy || duration == null || !transportMode}>{busy ? 'Getting location…' : 'Start monitored journey'}</button></form>
      : <div className="active-grid"><article><p className="eyebrow">ACTIVE DESTINATION</p><h3>{active.destAddress ?? 'Destination unavailable'}</h3><p>Last ping {active.lastPingAt ? new Date(active.lastPingAt).toLocaleTimeString() : 'Waiting for first location'}</p><div className="row">{config.snoozeDurations.map((option) => <button key={option.value} onClick={() => void snooze(option.value)}>Snooze {option.label}</button>)}</div><button disabled={busy} onClick={() => void end()}>End journey safely</button></article><button className="sos" onClick={onSos}><strong>SOS</strong><span>Notify every trusted contact now</span></button></div>}
    <section className="disclosure"><strong>Browser tracking has limits.</strong><p>SafeRoam sends a location about every 30 seconds while the browser is active. iOS and other browsers can suspend web apps, so continuous GPS cannot be guaranteed. Use the Android app for reliable background monitoring.</p></section></>;
}

function useResource<T>(path: string, initial: T) {
  const [data, setData] = useState(initial); const [loading, setLoading] = useState(true); const [error, setError] = useState('');
  const reload = useCallback(async () => { setLoading(true); setError(''); try { setData(await api<T>(path)); } catch (reason) { setError(message(reason)); } finally { setLoading(false); } }, [path]);
  useEffect(() => { void reload(); }, [reload]); return { data, loading, error, reload };
}
function Journeys() { const resource = useResource<any[]>('/sessions/history', []); if (resource.loading) return <ResourceState kind="loading" title="Loading journeys" detail="Retrieving your private journey history." />; if (resource.error) return <ResourceState kind="error" title="Journeys unavailable" detail={resource.error} onRetry={() => void resource.reload()} />; return <section className="list">{resource.data.length ? resource.data.map((item) => <article key={item.id}><span className={`tag ${item.status}`}>{item.status}</span><h3>{item.destAddress ?? 'Destination unavailable'}</h3><p>{new Date(item.startedAt).toLocaleString()} · {item.pingCount ?? 0} pings</p></article>) : <Empty title="No journeys yet" detail="Your completed journeys will appear here." />}</section>; }
function Contacts() {
  const resource = useResource<Contact[]>('/contacts', []); const [name, setName] = useState(''); const [phone, setPhone] = useState('+91');
  async function add(event: React.FormEvent) { event.preventDefault(); await api('/contacts', { method: 'POST', body: JSON.stringify({ contactName: name, contactPhone: phone, priorityLevel: resource.data.length + 1, notifyVia: ['fcm', 'sms'] }) }); setName(''); setPhone('+91'); await resource.reload(); }
  return <div className="two-col"><section className="list">{resource.loading ? <ResourceState kind="loading" title="Loading contacts" detail="Retrieving your trusted circle." /> : resource.error ? <ResourceState kind="error" title="Contacts unavailable" detail={resource.error} onRetry={() => void resource.reload()} /> : resource.data.length ? resource.data.map((contact) => <article key={contact.id}><span className="avatar">{contact.contactName[0]}</span><div><h3>{contact.contactName}</h3><p>Priority {contact.priorityLevel} · {contact.contactPhone ?? contact.contactEmail ?? 'Contact route unavailable'}</p></div></article>) : <Empty title="No trusted contacts" detail="Add someone who can respond when you need help." />}</section><form className="panel" onSubmit={add}><h2>Add a trusted person</h2><label>Name<input required value={name} onChange={(e) => setName(e.target.value)} /></label><label>Mobile number<input required value={phone} onChange={(e) => setPhone(e.target.value)} /></label><button className="primary">Add contact</button></form></div>;
}

function Checkins() {
  const checkins = useResource<Checkin[]>('/checkins?limit=50', []);
  const contacts = useResource<Contact[]>('/contacts', []);
  const initialDeadline = () => {
    const future = new Date(Date.now() + 60 * 60_000);
    future.setMinutes(future.getMinutes() - future.getTimezoneOffset());
    return future.toISOString().slice(0, 16);
  };
  const [deadline, setDeadline] = useState(initialDeadline);
  const [note, setNote] = useState('');
  const [contactIds, setContactIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');

  async function create(event: React.FormEvent) {
    event.preventDefault(); setActionError('');
    if (contactIds.length === 0) { setActionError('Select at least one trusted contact.'); return; }
    setBusy(true);
    try {
      await api('/checkins', { method: 'POST', body: JSON.stringify({ deadline: new Date(deadline).toISOString(), message: note.trim() || null, contactIds }) });
      setNote(''); setDeadline(initialDeadline()); await checkins.reload();
    } catch (reason) { setActionError(message(reason)); } finally { setBusy(false); }
  }
  async function act(id: string, action: 'confirm' | 'cancel') {
    setActionError('');
    try { await api(`/checkins/${id}/${action}`, { method: 'POST' }); await checkins.reload(); }
    catch (reason) { setActionError(message(reason)); }
  }

  return <div className="two-col"><section className="list">
    {checkins.loading ? <ResourceState kind="loading" title="Loading check-ins" detail="Retrieving your safety schedule." /> : checkins.error ? <ResourceState kind="error" title="Check-ins unavailable" detail={checkins.error} onRetry={() => void checkins.reload()} /> : checkins.data.length ? checkins.data.map((item) => <article key={item.id}>
      <span className={`tag ${item.status}`}>{item.status}</span><h3>{item.message || 'Scheduled safety check-in'}</h3><p>Due {new Date(item.deadline).toLocaleString()}</p>
      {(item.status === 'pending' || item.status === 'reminded') && <div className="row"><button className="primary" onClick={() => void act(item.id, 'confirm')}>I’m safe</button><button onClick={() => void act(item.id, 'cancel')}>Cancel</button></div>}
    </article>) : <Empty title="No scheduled check-ins" detail="Set a deadline and SafeRoam will remind you 15 minutes before it is due." />}
  </section><form className="panel" onSubmit={create}><h2>Schedule a safety check-in</h2>
    <label>Deadline<input type="datetime-local" required min={initialDeadline()} value={deadline} onChange={(event) => setDeadline(event.target.value)} /></label>
    <label>Message<textarea maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Where you expect to be or what contacts should know." /></label>
    <fieldset><legend>Contacts to notify if missed</legend>{contacts.loading ? <p>Loading contacts…</p> : contacts.error ? <p className="error" role="alert">{contacts.error}</p> : contacts.data.length ? contacts.data.map((contact) => <label key={contact.id} className="choice"><input type="checkbox" checked={contactIds.includes(contact.id)} onChange={(event) => setContactIds((current) => event.target.checked ? [...current, contact.id] : current.filter((id) => id !== contact.id))} /> {contact.contactName}</label>) : <p>Add a trusted contact before scheduling a check-in.</p>}</fieldset>
    {actionError && <p className="error" role="alert">{actionError}</p>}<button className="primary" disabled={busy || contacts.data.length === 0}>{busy ? 'Scheduling…' : 'Schedule check-in'}</button>
  </form></div>;
}

function UnsafeZones({ config, setNotice }: { config: ClientConfig; setNotice: (value: string) => void }) {
  const zones = useResource<Zone[]>('/zones?limit=50', []);
  const [title, setTitle] = useState(''); const [description, setDescription] = useState('');
  const [category, setCategory] = useState(config.zoneCategories[0]?.value ?? ''); const [busy, setBusy] = useState(false);

  async function report(event: React.FormEvent) {
    event.preventDefault(); setBusy(true);
    navigator.geolocation.getCurrentPosition(async (position) => {
      try {
        await api('/zones', { method: 'POST', body: JSON.stringify({ lat: position.coords.latitude, lng: position.coords.longitude, radiusMeters: 100, title: title.trim() || null, description: description.trim() || null, category, isAnonymous: true, incidentTime: new Date().toISOString() }) });
        setTitle(''); setDescription(''); setNotice('Unsafe-zone report submitted for moderation. Your identity is not part of the public projection.'); await zones.reload();
      } catch (reason) { setNotice(message(reason)); } finally { setBusy(false); }
    }, () => { setBusy(false); setNotice('Allow precise location to report an unsafe zone.'); }, { enableHighAccuracy: true, timeout: 15_000 });
  }
  async function vote(id: string) {
    try { await api(`/zones/${id}/vote`, { method: 'POST', body: JSON.stringify({ type: 'upvote' }) }); await zones.reload(); }
    catch (reason) { setNotice(message(reason)); }
  }

  return <div className="two-col"><section className="list">
    {zones.loading ? <ResourceState kind="loading" title="Loading community reports" detail="Retrieving verified nearby safety information." /> : zones.error ? <ResourceState kind="error" title="Community reports unavailable" detail={zones.error} onRetry={() => void zones.reload()} /> : zones.data.length ? zones.data.map((zone) => {
      const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${zone.lat},${zone.lng}`)}`;
      return <article key={zone.id}><span className={`tag ${zone.verificationStatus}`}>{zone.verificationStatus}</span><h3>{zone.title || zone.category.replace(/_/g, ' ')}</h3><p>{zone.description || 'Community safety report'} · {zone.radiusMeters} m radius</p><div className="row"><a href={mapUrl} target="_blank" rel="noreferrer">View location</a><button onClick={() => void vote(zone.id)}>Helpful ({zone.voteCount})</button></div></article>;
    }) : <Empty title="No active reports" detail="There are no active community unsafe-zone reports in this view." />}
  </section><form className="panel" onSubmit={report}><h2>Report this location</h2><p>Only the public coordinates and report details are shown to other users. Reporter identity remains in the private audit record.</p>
    <label>Title<input maxLength={100} value={title} onChange={(event) => setTitle(event.target.value)} /></label><label>Description<textarea maxLength={1000} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
    <label>Category<select value={category} onChange={(event) => setCategory(event.target.value)} disabled={config.zoneCategories.length === 0}><option value="" disabled>No categories available</option>{config.zoneCategories.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
    <button className="primary" disabled={busy || !category}>{busy ? 'Getting location…' : 'Submit anonymous public report'}</button>
  </form></div>;
}

function Alerts() { const resource = useResource<Alert[]>('/alerts', []); return <section className="list">{resource.loading ? <ResourceState kind="loading" title="Loading alerts" detail="Retrieving your safety activity." /> : resource.error ? <ResourceState kind="error" title="Alerts unavailable" detail={resource.error} onRetry={() => void resource.reload()} /> : resource.data.length ? resource.data.map((alert) => <article key={alert.id}><span className={`tag ${alert.severity}`}>{alert.severity}</span><h3>{alert.alertType.replace(/_/g, ' ')}</h3><p>{new Date(alert.createdAt).toLocaleString()} · {alert.status}</p></article>) : <Empty title="All clear" detail="No safety alerts have been recorded." />}</section>; }
function Tools({ config, active, shareToken, setShareToken, enableShake, setFakeCall, setNotice }: { config: ClientConfig; active: Session | null; shareToken: string | null; setShareToken: (token: string) => void; enableShake: () => Promise<void>; setFakeCall: (v: boolean) => void; setNotice: (v: string) => void }) {
  const [evidence, setEvidence] = useState(''); const [callDelay, setCallDelay] = useState<number | null>(config.fakeCallDelays[0]?.value ?? null);
  const [evidenceBusy, setEvidenceBusy] = useState(false); const [recording, setRecording] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null); const recordingStreamRef = useRef<MediaStream | null>(null); const recordingLimitRef = useRef<number | null>(null);
  const evidenceEntries = useResource<Evidence[]>('/evidence', []);
  async function saveEvidence() { if (!evidence.trim()) return; await api('/evidence', { method: 'POST', body: JSON.stringify({ type: 'text', title: 'Safety note', content: evidence, sessionId: active?.sessionId ?? null }) }); setEvidence(''); await evidenceEntries.reload(); setNotice('Encrypted evidence note saved.'); }
  async function exportEvidence() {
    if (evidenceEntries.data.length === 0) { setNotice('Save an evidence note before exporting.'); return; }
    const { jsPDF } = await import('jspdf');
    const pdf = new jsPDF();
    pdf.setFontSize(18); pdf.text('SafeRoam Evidence Record', 16, 18);
    pdf.setFontSize(9); pdf.text(`Exported ${new Date().toLocaleString()}`, 16, 25);
    let y = 36;
    for (const entry of evidenceEntries.data) {
      const lines = pdf.splitTextToSize(`${entry.title ?? entry.type} — ${new Date(entry.createdAt).toLocaleString()}\n${entry.content ?? '[Media evidence: retrieve through its short-lived secure link]'}`, 176);
      if (y + lines.length * 5 > 280) { pdf.addPage(); y = 18; }
      pdf.text(lines, 16, y); y += lines.length * 5 + 8;
    }
    pdf.save(`saferoam-evidence-${new Date().toISOString().slice(0, 10)}.pdf`);
  }
  async function persistMedia(file: File, type: 'photo' | 'audio', title: string) {
    setEvidenceBusy(true);
    try {
      const form = new FormData(); form.append('file', file);
      const uploaded = await api<{ uploadToken: string; expiresAt: string; fileSizeBytes: number; mimeType: string }>('/evidence/upload', { method: 'POST', body: form });
      await api('/evidence', { method: 'POST', body: JSON.stringify({ type, title, sessionId: active?.sessionId ?? null, uploadToken: uploaded.uploadToken }) });
      await evidenceEntries.reload(); setNotice(`Encrypted ${type} evidence saved.`);
    } catch (reason) { setNotice(message(reason)); } finally { setEvidenceBusy(false); }
  }
  async function addPhoto(file: File | undefined) { if (file) await persistMedia(file, 'photo', 'Safety photo'); }
  async function startAudio() {
    if (!navigator.mediaDevices?.getUserMedia || !('MediaRecorder' in window)) { setNotice('Audio recording is not supported in this browser.'); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true }); recordingStreamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : '';
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined); const chunks: BlobPart[] = [];
      recorder.ondataavailable = (event) => { if (event.data.size > 0) chunks.push(event.data); };
      recorder.onstop = () => {
        recordingStreamRef.current?.getTracks().forEach((track) => track.stop()); recordingStreamRef.current = null; setRecording(false);
        if (recordingLimitRef.current) clearTimeout(recordingLimitRef.current); recordingLimitRef.current = null;
        if (chunks.length > 0) { const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }); void persistMedia(new File([blob], `saferoam-audio-${Date.now()}.${blob.type.includes('mp4') ? 'm4a' : 'webm'}`, { type: blob.type }), 'audio', 'Foreground audio evidence'); }
      };
      recorderRef.current = recorder; recorder.start(1_000); setRecording(true);
      recordingLimitRef.current = window.setTimeout(() => recorder.state === 'recording' && recorder.stop(), 120_000);
      setNotice('Audio evidence recording started. It stops if this page leaves the foreground and is limited to two minutes.');
    } catch (reason) { setNotice(message(reason)); }
  }
  function stopAudio() { if (recorderRef.current?.state === 'recording') recorderRef.current.stop(); }
  useEffect(() => {
    const stopWhenHidden = () => { if (document.hidden) stopAudio(); };
    document.addEventListener('visibilitychange', stopWhenHidden);
    return () => { document.removeEventListener('visibilitychange', stopWhenHidden); stopAudio(); recordingStreamRef.current?.getTracks().forEach((track) => track.stop()); };
  }, []);
  function scheduleCall() { if (callDelay == null) return; setNotice(`Fake call scheduled in ${callDelay} seconds.`); setTimeout(() => setFakeCall(true), callDelay * 1_000); }
  async function shareJourney() {
    if (!active) return;
    try {
      let token = shareToken;
      if (!token) {
        const created = await api<{ shareToken: string }>(`/sessions/${active.sessionId}/tracking-token`, { method: 'POST' });
        token = created.shareToken; setShareToken(token);
      }
      const shareUrl = `${location.origin}/track/${token}`;
      if (navigator.share) await navigator.share({ title: 'SafeRoam journey', text: 'Follow my active SafeRoam journey.', url: shareUrl });
      else if (navigator.clipboard) { await navigator.clipboard.writeText(shareUrl); setNotice('Journey link copied.'); }
      else setNotice(`Journey link: ${shareUrl}`);
    } catch (reason) { if ((reason as DOMException)?.name !== 'AbortError') setNotice(message(reason)); }
  }
  return <div className="tool-grid"><article><span className="tool-icon"><AppIcon name="shield" /></span><span className="tool-kicker">Device gesture</span><h3>Shake SOS</h3><p>Three acceleration spikes over 25 m/s² within 1.5 seconds. A two-second cancellation window prevents mistakes.</p><button onClick={() => void enableShake()}>Enable from this gesture</button></article><article><span className="tool-icon"><AppIcon name="phone" /></span><span className="tool-kicker">Discreet exit</span><h3>Fake call</h3><p>Create a discreet reason to step away. This stays on your device.</p><select value={callDelay ?? ''} onChange={(e) => setCallDelay(Number(e.target.value))} disabled={config.fakeCallDelays.length === 0}><option value="" disabled>No delays available</option>{config.fakeCallDelays.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select><button disabled={callDelay == null} onClick={scheduleCall}>Schedule fake call</button></article><article className="wide"><span className="tool-icon"><AppIcon name="camera" /></span><span className="tool-kicker">Encrypted vault</span><h3>Private evidence</h3><p>Text and media are encrypted with AES-256-GCM before durable storage.</p><textarea value={evidence} onChange={(e) => setEvidence(e.target.value)} placeholder="Record dates, details, vehicle information, or anything you may need later." /><div className="row"><button disabled={evidenceBusy} onClick={() => void saveEvidence()}>Save encrypted note</button><label className="button-file"><AppIcon name="camera" /> Add photo<input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={evidenceBusy} onChange={(event) => { void addPhoto(event.target.files?.[0]); event.target.value = ''; }} /></label><button disabled={evidenceBusy} onClick={recording ? stopAudio : () => void startAudio()}><AppIcon name="audio" /> {recording ? 'Stop recording' : 'Record audio'}</button><button onClick={() => void exportEvidence()}>Export PDF</button></div></article><article><span className="tool-icon"><AppIcon name="share" /></span><span className="tool-kicker">Trusted circle</span><h3>Share journey</h3><p>{active ? 'This one-session link expires as soon as the journey ends.' : 'Start a journey to create a live one-session link.'}</p><button disabled={!active} onClick={() => void shareJourney()}>{typeof navigator.share === 'function' ? 'Open Web Share' : 'Copy journey link'}</button></article></div>;
}

function PublicTracking({ token, config }: { token: string; config: ClientConfig }) {
  const [tracking, setTracking] = useState<TrackingPage | null>(null);
  const [live, setLive] = useState<LiveLocation | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setTracking(await api<TrackingPage>(`/sessions/track/${encodeURIComponent(token)}`)); setError(''); }
    catch (reason) { setError(message(reason)); }
  }, [token]);
  useEffect(() => { void load(); const timer = window.setInterval(() => void load(), 15_000); return () => clearInterval(timer); }, [load]);
  useEffect(() => { let stop: () => void = () => {}; void import('./lib/tracking').then(({ connectLiveTracking }) => connectLiveTracking(token, setLive)).then((cleanup) => { stop = cleanup; }).catch(() => undefined); return () => stop(); }, [token]);

  if (error) return <main className="auth-shell"><section className="auth-card"><BrandMark /><h2>Journey link unavailable</h2><p className="error">{error}</p><p>This link expires immediately when the journey ends.</p></section></main>;
  if (!tracking) return <div className="splash"><BrandMark /><p>Opening live journey…</p></div>;
  const lat = live?.lat ?? tracking.lastLat; const lng = live?.lng ?? tracking.lastLng;
  const mapsUrl = lat && lng ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}` : null;
  return <main className="auth-shell"><section className="brand-panel"><BrandMark /><p className="eyebrow">LIVE JOURNEY · {tracking.status.toUpperCase()}</p><h1>{tracking.userName} is sharing a journey.</h1><p>Destination: {tracking.destAddress ?? 'Not provided'}</p><a className="dial" href={`tel:${config.market.emergencyNumber}`}>Dial {config.market.emergencyNumber}</a></section><section className="auth-card"><span className="status-dot" /><h2>{tracking.hasAlert ? 'Safety attention requested' : 'Journey monitoring active'}</h2><dl><div><dt>Last update</dt><dd>{(live?.pingedAt ?? tracking.lastPingAt) ? new Date(live?.pingedAt ?? tracking.lastPingAt!).toLocaleString() : 'Waiting for location'}</dd></div><div><dt>Coordinates</dt><dd>{lat && lng ? `${Number(lat).toFixed(5)}, ${Number(lng).toFixed(5)}` : 'Not available yet'}</dd></div></dl>{mapsUrl && <a className="primary" href={mapsUrl} target="_blank" rel="noreferrer">Open current location on map</a>}<p className="fine">This page reveals only the active journey. It cannot show previous travel and stops working when the journey ends. SafeRoam does not call {config.market.emergencyNumber} automatically.</p></section></main>;
}

function ContactResponse({ token, config }: { token: string; config: ClientConfig }) {
  const [alert, setAlert] = useState<EmergencyPage | null>(null); const [error, setError] = useState(''); const [done, setDone] = useState(false);
  useEffect(() => { void api<EmergencyPage>(`/alerts/emergency/${encodeURIComponent(token)}`).then(setAlert).catch((reason) => setError(message(reason))); }, [token]);
  async function acknowledge(outcome: 'acknowledged' | 'called_emergency' = 'acknowledged') {
    try { await api(`/alerts/emergency/${encodeURIComponent(token)}/acknowledge`, { method: 'POST', body: JSON.stringify({ outcome }) }); setDone(true); }
    catch (reason) { setError(message(reason)); }
  }
  if (error) return <main className="auth-shell"><section className="auth-card"><BrandMark /><h2>Response link unavailable</h2><p className="error">{error}</p></section></main>;
  if (!alert) return <div className="splash"><BrandMark /><p>Verifying secure response link…</p></div>;
  const mapsUrl = alert.lastLat && alert.lastLng ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${alert.lastLat},${alert.lastLng}`)}` : null;
  return <main className="auth-shell"><section className="brand-panel"><BrandMark /><p className="eyebrow">TRUSTED CONTACT ALERT</p><h1>{alert.userName} may need you.</h1><p>{alert.alertType.replace(/_/g, ' ')} · {alert.severity}</p><a className="dial" href={`tel:${config.market.emergencyNumber}`}>Dial {config.market.emergencyNumber} yourself</a></section><section className="auth-card"><h2>{done ? 'Response recorded' : 'Can you contact them now?'}</h2><p>Triggered {new Date(alert.triggeredAt).toLocaleString()}.</p>{mapsUrl && <a href={mapsUrl} target="_blank" rel="noreferrer">Open last known location</a>}{!done && <div className="row"><button className="primary" onClick={() => void acknowledge()}>I’m responding — stop later levels</button><button onClick={() => void acknowledge('called_emergency')}>I called {config.market.emergencyNumber} — record handoff</button></div>}<p className="fine">Acknowledging cancels pending escalation levels. It does not place an emergency call. Dial {config.market.emergencyNumber} only if you decide it is necessary.</p></section></main>;
}
function Settings({ config, user, setNotice, onLogout }: { config: ClientConfig; user: User; setNotice: (value: string) => void; onLogout: () => Promise<void> }) {
  async function enablePush() {
    const { enablePushNotifications } = await import('./lib/push');
    const result = await enablePushNotifications(true);
    setNotice(result === 'enabled' ? 'Safety notifications enabled on this device.' : result === 'denied' ? 'Notification permission is blocked in browser settings.' : 'Web push is unavailable or Firebase configuration is incomplete.');
  }
  async function disablePush() { const { disablePushNotifications } = await import('./lib/push'); await disablePushNotifications(); setNotice('Safety notifications disabled on this device.'); }
  return <section className="panel settings"><div className="settings-heading"><span className="tool-icon"><AppIcon name="settings" /></span><div><span className="tool-kicker">Account protection</span><h2>Account and safety</h2><p>Manage how this device communicates with SafeRoam.</p></div></div><dl><div><dt>Name</dt><dd>{user.name}</dd></div><div><dt>Email</dt><dd>{user.email}</dd></div><div><dt>Emergency number</dt><dd>{config.market.emergencyNumber} · person-initiated only</dd></div><div><dt>Credential storage</dt><dd>Secure HTTP-only cookies</dd></div></dl><div className="settings-actions"><div><strong>Safety notifications</strong><span>Receive journey and trusted-contact updates on this device.</span></div><div className="row"><button onClick={() => void enablePush()}>Enable</button><button onClick={() => void disablePush()}>Disable</button></div></div><button className="signout-button" onClick={() => void onLogout()}>Sign out on this device</button><p className="fine">SafeRoam never calls emergency services unattended. Contacts and operations receive a manual handoff prompt; a person decides whether to dial {config.market.emergencyNumber}.</p></section>;
}
