import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, login, logout } from './lib/api';
import { queuePing, queuedPings, removePing } from './lib/pingQueue';

type View = 'home' | 'journeys' | 'contacts' | 'alerts' | 'tools' | 'settings';
type User = { id: string; name: string; email: string; phone?: string };
type Session = { sessionId: string; status: string; startedAt: string; expectedEndAt: string | null; destAddress?: string | null; lastPingAt?: string | null };
type Contact = { id: string; contactName: string; contactPhone: string | null; contactEmail: string | null; priorityLevel: number };
type Alert = { id: string; alertType: string; severity: string; status: string; createdAt: string; isRead?: boolean };

const nav: Array<{ id: View; label: string; glyph: string }> = [
  { id: 'home', label: 'Home', glyph: '⌂' }, { id: 'journeys', label: 'Journeys', glyph: '↗' },
  { id: 'contacts', label: 'Contacts', glyph: '♢' }, { id: 'alerts', label: 'Alerts', glyph: '!' },
  { id: 'tools', label: 'Tools', glyph: '+' },
];

function message(error: unknown): string { return error instanceof Error ? error.message : 'Something went wrong.'; }

function Auth({ onReady }: { onReady: () => void }) {
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try { await login(email.trim(), password); onReady(); } catch (reason) { setError(message(reason)); } finally { setBusy(false); }
  }
  return <main className="auth-shell">
    <section className="brand-panel"><div className="mark">SR</div><p className="eyebrow">INDIA-FIRST PERSONAL SAFETY</p><h1>Move freely.<br />Stay connected.</h1><p>SafeRoam watches the journey you choose to share and brings trusted people in when something looks wrong.</p></section>
    <form className="auth-card" onSubmit={submit}><span className="status-dot" /> Secure sign in<h2>Welcome back</h2>
      <label>Email<input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <label>Password<input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
      {error && <p className="error" role="alert">{error}</p>}<button className="primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in safely'}</button>
      <p className="fine">Credentials are exchanged only through secure, HTTP-only cookies and never stored by this app.</p>
    </form>
  </main>;
}

function Empty({ title, detail }: { title: string; detail: string }) { return <div className="empty"><span>◇</span><h3>{title}</h3><p>{detail}</p></div>; }

export default function App() {
  const [user, setUser] = useState<User | null>(null); const [booting, setBooting] = useState(true);
  const [view, setView] = useState<View>((new URLSearchParams(location.search).get('view') as View) || 'home');
  const [active, setActive] = useState<Session | null>(null); const [online, setOnline] = useState(navigator.onLine);
  const [notice, setNotice] = useState(''); const [error, setError] = useState(''); const [installEvent, setInstallEvent] = useState<any>(null);
  const [pendingSos, setPendingSos] = useState<number | null>(null); const [fakeCall, setFakeCall] = useState(false);
  const worker = useRef<Worker | null>(null); const spikes = useRef<number[]>([]);

  const loadSession = useCallback(async () => {
    try { setActive(await api<Session | null>('/sessions/active')); } catch (reason) { if (!(reason instanceof ApiError && reason.status === 401)) setError(message(reason)); }
  }, []);
  const bootstrap = useCallback(async () => {
    setBooting(true); try { setUser(await api<User>('/users/me')); await loadSession(); } catch (reason) { if (!(reason instanceof ApiError && reason.status === 401)) setError(message(reason)); setUser(null); } finally { setBooting(false); }
  }, [loadSession]);
  useEffect(() => { void bootstrap(); }, [bootstrap]);
  useEffect(() => {
    const onOnline = () => { setOnline(true); void flushPings(); }; const onOffline = () => setOnline(false);
    const beforeInstall = (event: Event) => { event.preventDefault(); setInstallEvent(event); };
    addEventListener('online', onOnline); addEventListener('offline', onOffline); addEventListener('beforeinstallprompt', beforeInstall);
    return () => { removeEventListener('online', onOnline); removeEventListener('offline', onOffline); removeEventListener('beforeinstallprompt', beforeInstall); };
  }, []);

  async function flushPings() {
    if (!navigator.onLine) return;
    for (const item of await queuedPings()) {
      try { await api(`/sessions/${item.sessionId}/ping`, { method: 'POST', headers: { 'x-idempotency-key': item.id }, body: JSON.stringify(item.payload) }); await removePing(item.id); }
      catch { break; }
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
    void batteryApi().then((battery) => { const check = () => { if (battery.level <= .08) setNotice('Battery critical (8%). Connect power now; tracking may stop.'); else if (battery.level <= .15) setNotice('Battery low (15%). Connect power to keep monitoring reliable.'); }; check(); battery.addEventListener('levelchange', check); });
  }, []);

  async function triggerSos(source = 'manual') {
    if (!active) { setNotice('Start a journey before triggering journey SOS.'); return; }
    try { await api(`/sessions/${active.sessionId}/sos`, { method: 'POST', body: JSON.stringify({ message: `${source === 'shake' ? 'Shake' : 'Manual'} SOS from the SafeRoam PWA.` }) }); setNotice('SOS sent to all active trusted contacts.'); await loadSession(); }
    catch (reason) { setError(message(reason)); }
  }
  function scheduleShakeSos() { if (pendingSos) return; const timeout = window.setTimeout(() => { setPendingSos(null); void triggerSos('shake'); }, 2_000); setPendingSos(timeout); }
  async function enableShake() {
    const Motion = DeviceMotionEvent as typeof DeviceMotionEvent & { requestPermission?: () => Promise<'granted' | 'denied'> };
    if (Motion.requestPermission && await Motion.requestPermission() !== 'granted') { setNotice('Motion permission was not granted.'); return; }
    addEventListener('devicemotion', (event) => {
      const a = event.accelerationIncludingGravity; const magnitude = Math.hypot(a?.x ?? 0, a?.y ?? 0, a?.z ?? 0);
      if (magnitude > 25) { const now = Date.now(); spikes.current = [...spikes.current.filter((time) => now - time <= 1_500), now]; if (spikes.current.length >= 3) { spikes.current = []; scheduleShakeSos(); } }
    }); setNotice('Shake SOS armed: three strong movements in 1.5 seconds.');
  }

  if (booting) return <div className="splash"><div className="mark">SR</div><p>Opening your secure space…</p></div>;
  if (!user) return <Auth onReady={() => void bootstrap()} />;
  return <div className="app-shell">
    <aside><div className="logo"><div className="mark small">SR</div><strong>SafeRoam</strong></div><nav>{nav.map((item) => <button key={item.id} className={view === item.id ? 'active' : ''} onClick={() => setView(item.id)}><span>{item.glyph}</span>{item.label}</button>)}</nav>
      <div className="sidebar-bottom"><button onClick={() => setView('settings')}>⚙ Settings</button><div className="profile"><span>{user.name?.[0] ?? 'S'}</span><div><strong>{user.name}</strong><small>{user.email}</small></div></div></div>
    </aside>
    <main className="content"><header><div><p className="eyebrow">{online ? '● CONNECTED' : '○ OFFLINE — PINGS WILL QUEUE'}</p><h1>{view === 'home' ? `Good ${new Date().getHours() < 12 ? 'morning' : 'evening'}, ${user.name?.split(' ')[0]}` : view[0].toUpperCase() + view.slice(1)}</h1></div><div className="header-actions">{installEvent && <button onClick={() => void installEvent.prompt()}>Install app</button>}<a className="dial" href="tel:112">Call 112</a></div></header>
      {(notice || error) && <div className={error ? 'banner danger' : 'banner'} role="status">{error || notice}<button onClick={() => { setError(''); setNotice(''); }}>×</button></div>}
      {pendingSos && <div className="sos-cancel"><strong>Shake SOS detected</strong><span>Sending in two seconds…</span><button onClick={() => { clearTimeout(pendingSos); setPendingSos(null); }}>Cancel SOS</button></div>}
      {view === 'home' && <Home active={active} onChanged={loadSession} onSos={() => void triggerSos()} setNotice={setNotice} />}
      {view === 'journeys' && <Journeys />}
      {view === 'contacts' && <Contacts />}
      {view === 'alerts' && <Alerts />}
      {view === 'tools' && <Tools active={active} enableShake={enableShake} setFakeCall={setFakeCall} setNotice={setNotice} />}
      {view === 'settings' && <Settings user={user} onLogout={async () => { await logout(); setUser(null); }} />}
    </main>
    {fakeCall && <div className="call-screen"><p>Incoming call</p><h2>Home</h2><div><button className="decline" onClick={() => setFakeCall(false)}>✕</button><button className="accept" onClick={() => setFakeCall(false)}>●</button></div></div>}
  </div>;
}

function Home({ active, onChanged, onSos, setNotice }: { active: Session | null; onChanged: () => Promise<void>; onSos: () => void; setNotice: (v: string) => void }) {
  const [destination, setDestination] = useState(''); const [duration, setDuration] = useState(30); const [busy, setBusy] = useState(false);
  async function start(event: React.FormEvent) {
    event.preventDefault(); setBusy(true);
    navigator.geolocation.getCurrentPosition(async (position) => {
      try { await api('/sessions/start', { method: 'POST', body: JSON.stringify({ originLat: position.coords.latitude, originLng: position.coords.longitude, originAddress: 'Current location', destLat: position.coords.latitude + .01, destLng: position.coords.longitude + .01, destAddress: destination, transportMode: 'car', expectedDurationS: duration * 60, metadata: { clientPlatform: /iPad|iPhone|iPod/.test(navigator.userAgent) ? 'ios_pwa' : 'web' } }) }); await onChanged(); }
      catch (reason) { setNotice(message(reason)); } finally { setBusy(false); }
    }, () => { setBusy(false); setNotice('Allow precise location to start monitoring.'); }, { enableHighAccuracy: true });
  }
  async function end() { if (!active) return; setBusy(true); try { await api(`/sessions/${active.sessionId}/end`, { method: 'POST' }); await onChanged(); } catch (reason) { setNotice(message(reason)); } finally { setBusy(false); } }
  async function snooze(minutes: number) { if (!active) return; await api(`/sessions/${active.sessionId}/snooze`, { method: 'POST', body: JSON.stringify({ durationMinutes: minutes }) }); setNotice(`Monitoring alerts snoozed for ${minutes} minutes.`); }
  return <><section className="hero-card"><div><p className="eyebrow">JOURNEY STATUS</p><h2>{active ? 'You’re being looked after.' : 'Where are you headed?'}</h2><p>{active ? `Monitoring began ${new Date(active.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. Keep this app open for best browser tracking.` : 'Start a monitored journey and SafeRoam will watch for silence, route deviation, and delays.'}</p></div><div className={`pulse ${active ? 'live' : ''}`}><span>{active ? 'LIVE' : 'READY'}</span></div></section>
    {!active ? <form className="start-card" onSubmit={start}><label>Destination<input required value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="e.g. Bengaluru City railway station" /></label><label>Expected journey<select value={duration} onChange={(e) => setDuration(Number(e.target.value))}><option value={15}>15 minutes</option><option value={30}>30 minutes</option><option value={60}>1 hour</option><option value={120}>2 hours</option></select></label><button className="primary" disabled={busy}>{busy ? 'Getting location…' : 'Start monitored journey'}</button></form>
      : <div className="active-grid"><article><p className="eyebrow">ACTIVE DESTINATION</p><h3>{active.destAddress ?? 'Journey in progress'}</h3><p>Last ping {active.lastPingAt ? new Date(active.lastPingAt).toLocaleTimeString() : 'pending'}</p><div className="row"><button onClick={() => void snooze(15)}>Snooze 15m</button><button onClick={() => void snooze(30)}>30m</button><button onClick={() => void snooze(60)}>60m</button></div><button disabled={busy} onClick={() => void end()}>End journey safely</button></article><button className="sos" onClick={onSos}><strong>SOS</strong><span>Notify every trusted contact now</span></button></div>}
    <section className="disclosure"><strong>Browser tracking has limits.</strong><p>SafeRoam sends a location about every 30 seconds while the browser is active. iOS and other browsers can suspend web apps, so continuous GPS cannot be guaranteed. Use the Android app for reliable background monitoring.</p></section></>;
}

function useResource<T>(path: string, initial: T) {
  const [data, setData] = useState(initial); const [loading, setLoading] = useState(true); const [error, setError] = useState('');
  const reload = useCallback(async () => { setLoading(true); setError(''); try { setData(await api<T>(path)); } catch (reason) { setError(message(reason)); } finally { setLoading(false); } }, [path]);
  useEffect(() => { void reload(); }, [reload]); return { data, loading, error, reload };
}
function Journeys() { const resource = useResource<any[]>('/sessions/history', []); if (resource.loading) return <Empty title="Loading journeys…" detail="Retrieving your private journey history." />; if (resource.error) return <p className="error">{resource.error}</p>; return <section className="list">{resource.data.length ? resource.data.map((item) => <article key={item.id}><span className={`tag ${item.status}`}>{item.status}</span><h3>{item.destAddress ?? 'Monitored journey'}</h3><p>{new Date(item.startedAt).toLocaleString()} · {item.pingCount ?? 0} pings</p></article>) : <Empty title="No journeys yet" detail="Your completed journeys will appear here." />}</section>; }
function Contacts() {
  const resource = useResource<Contact[]>('/contacts', []); const [name, setName] = useState(''); const [phone, setPhone] = useState('+91');
  async function add(event: React.FormEvent) { event.preventDefault(); await api('/contacts', { method: 'POST', body: JSON.stringify({ contactName: name, contactPhone: phone, priorityLevel: resource.data.length + 1, notifyVia: ['fcm', 'sms'] }) }); setName(''); setPhone('+91'); await resource.reload(); }
  return <div className="two-col"><section className="list">{resource.loading ? <p>Loading…</p> : resource.data.length ? resource.data.map((contact) => <article key={contact.id}><span className="avatar">{contact.contactName[0]}</span><div><h3>{contact.contactName}</h3><p>Priority {contact.priorityLevel} · {contact.contactPhone ?? contact.contactEmail}</p></div></article>) : <Empty title="No trusted contacts" detail="Add someone who can respond when you need help." />}</section><form className="panel" onSubmit={add}><h2>Add a trusted person</h2><label>Name<input required value={name} onChange={(e) => setName(e.target.value)} /></label><label>Mobile number<input required value={phone} onChange={(e) => setPhone(e.target.value)} /></label><button className="primary">Add contact</button></form></div>;
}
function Alerts() { const resource = useResource<Alert[]>('/alerts', []); return <section className="list">{resource.loading ? <p>Loading alerts…</p> : resource.data.length ? resource.data.map((alert) => <article key={alert.id}><span className={`tag ${alert.severity}`}>{alert.severity}</span><h3>{alert.alertType.replace(/_/g, ' ')}</h3><p>{new Date(alert.createdAt).toLocaleString()} · {alert.status}</p></article>) : <Empty title="All clear" detail="No safety alerts have been recorded." />}</section>; }
function Tools({ active, enableShake, setFakeCall, setNotice }: { active: Session | null; enableShake: () => Promise<void>; setFakeCall: (v: boolean) => void; setNotice: (v: string) => void }) {
  const [evidence, setEvidence] = useState(''); const [callDelay, setCallDelay] = useState(10);
  async function saveEvidence() { if (!evidence.trim()) return; await api('/evidence', { method: 'POST', body: JSON.stringify({ type: 'text', title: 'Safety note', content: evidence, sessionId: active?.sessionId ?? null }) }); setEvidence(''); setNotice('Encrypted evidence note saved.'); }
  function scheduleCall() { setNotice(`Fake call scheduled in ${callDelay} seconds.`); setTimeout(() => setFakeCall(true), callDelay * 1_000); }
  return <div className="tool-grid"><article><span className="tool-icon">≈</span><h3>Shake SOS</h3><p>Three acceleration spikes over 25 m/s² within 1.5 seconds. A two-second cancellation window prevents mistakes.</p><button onClick={() => void enableShake()}>Enable from this gesture</button></article><article><span className="tool-icon">☎</span><h3>Fake call</h3><p>Create a discreet reason to step away. This stays on your device.</p><select value={callDelay} onChange={(e) => setCallDelay(Number(e.target.value))}><option value={5}>In 5 seconds</option><option value={10}>In 10 seconds</option><option value={30}>In 30 seconds</option></select><button onClick={scheduleCall}>Schedule fake call</button></article><article className="wide"><span className="tool-icon">□</span><h3>Private evidence note</h3><p>Text is encrypted with AES-256-GCM before durable storage.</p><textarea value={evidence} onChange={(e) => setEvidence(e.target.value)} placeholder="Record dates, details, vehicle information, or anything you may need later." /><button onClick={() => void saveEvidence()}>Save encrypted note</button></article><article><span className="tool-icon">↗</span><h3>Share</h3><p>Share SafeRoam with someone you trust.</p><button onClick={() => void navigator.share?.({ title: 'SafeRoam', text: 'Stay connected on your journey.', url: location.origin })}>Open Web Share</button></article></div>;
}
function Settings({ user, onLogout }: { user: User; onLogout: () => Promise<void> }) { return <section className="panel settings"><h2>Account and safety</h2><dl><div><dt>Name</dt><dd>{user.name}</dd></div><div><dt>Email</dt><dd>{user.email}</dd></div><div><dt>Emergency number</dt><dd>112 · person-initiated only</dd></div><div><dt>Credential storage</dt><dd>Secure HTTP-only cookies</dd></div></dl><button onClick={() => void onLogout()}>Sign out on this device</button><p className="fine">SafeRoam never calls emergency services unattended. Contacts and operations receive a manual handoff prompt; a person decides whether to dial 112.</p></section>; }
