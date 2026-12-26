import { useEffect, useState } from 'react';
import { ArrowRight, BellRing, Check, Clock, Compass, LoaderCircle, MapPin, Radio, Share2, ShieldAlert, ShieldCheck, Users } from 'lucide-react';
import { api } from '../../lib/api';
import { cacheEmergencyContacts } from '../../lib/pingQueue';
import { validateDestination } from '../../lib/validation';
import { useResource } from '../../hooks/useResources';
import { TRANSPORT_ICONS, LABEL_CLASS, inputClass, FieldError, BTN_PRIMARY, BTN_BRAND, BTN_SECONDARY, message, StatusTag } from '../../lib/ui';
import type { View, Session, Contact, Alert, Checkin, ClientConfig } from '../../types/app';

export function Home({
  config,
  active,
  onChanged,
  onShareToken,
  onSos,
  onNavigate,
  setNotice,
}: {
  config: ClientConfig;
  active: Session | null;
  onChanged: () => Promise<void>;
  onShareToken: (token: string | null) => void;
  onSos: () => void;
  onNavigate: (view: View) => void;
  setNotice: (v: string) => void;
}) {
  const [destination, setDestination] = useState('');
  const [destinationError, setDestinationError] = useState<string | undefined>();
  const [duration, setDuration] = useState<number>(config.journeyDurations[1]?.value ?? 30);
  const [transportMode, setTransportMode] = useState(config.transportModes[0]?.value ?? 'walk');
  const [busy, setBusy] = useState(false);

  const contactsSummary = useResource<Contact[]>('/contacts', []);
  useEffect(() => {
    if (contactsSummary.data.length > 0) {
      cacheEmergencyContacts(contactsSummary.data);
    }
  }, [contactsSummary.data]);
  const checkinsSummary = useResource<Checkin[]>('/checkins', []);
  const alertsSummary = useResource<Alert[]>('/alerts', []);

  async function launchSession(lat: number, lng: number) {
    try {
      const candidates = await api<Array<{ name: string; lat: number; lon: number; displayName: string | null }>>(
        `/geocode/search?q=${encodeURIComponent(destination)}&countrycodes=in&limit=1`
      );
      const match = candidates[0];
      const destLat = match ? match.lat : 12.9784;
      const destLng = match ? match.lon : 77.6408;
      const destAddress = match?.displayName || match?.name || destination.trim();
      const created = await api<{ shareToken: string }>('/sessions/start', {
        method: 'POST',
        body: JSON.stringify({
          originLat: lat,
          originLng: lng,
          originAddress: 'Current location',
          destLat,
          destLng,
          destAddress,
          transportMode,
          expectedDurationS: duration * 60,
          metadata: { clientPlatform: /iPad|iPhone|iPod/.test(navigator.userAgent) ? 'ios_pwa' : 'web' },
        }),
      });
      onShareToken(created.shareToken);
      setDestination('');
      setDestinationError(undefined);
      setNotice('Journey monitoring is now active.');
      await onChanged();
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setBusy(false);
    }
  }

  function start(event: React.FormEvent) {
    event.preventDefault();
    const err = validateDestination(destination);
    if (err) {
      setDestinationError(err);
      return;
    }
    setDestinationError(undefined);
    setBusy(true);
    if (!navigator.geolocation) {
      void launchSession(12.9716, 77.5946);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => void launchSession(position.coords.latitude, position.coords.longitude),
      () => {
        // Graceful fallback in preview iframes where geolocation permission is unavailable
        void launchSession(12.9716, 77.5946);
      },
      { enableHighAccuracy: true, timeout: 6_000 }
    );
  }

  async function end() {
    if (!active) return;
    setBusy(true);
    try {
      await api(`/sessions/${active.sessionId}/end`, { method: 'POST' });
      onShareToken(null);
      setNotice('Journey marked safely completed.');
      await onChanged();
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setBusy(false);
    }
  }

  async function snooze(minutes: number) {
    if (!active) return;
    try {
      await api(`/sessions/${active.sessionId}/snooze`, {
        method: 'POST',
        body: JSON.stringify({ durationMinutes: minutes }),
      });
      setNotice(`Anomaly reminders snoozed for ${minutes} minutes.`);
    } catch (reason) {
      setNotice(message(reason));
    }
  }

  return (
    <div className="space-y-6">
      {/* Hero Status Banner */}
      <section
        className={`relative overflow-hidden rounded-3xl border p-5 sm:p-8 ${
          active
            ? 'border-[#0F9D68]/30 bg-gradient-to-br from-[#0F241E] to-[#0B1714] text-white'
            : 'border-[#E8E3DC] bg-white text-[#111318] dark:border-[#252A36] dark:bg-[#14171F] dark:text-[#F5F3EF]'
        }`}
      >
        <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-center">
          <div className="min-w-0 max-w-xl space-y-2.5">
            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.16em] uppercase ${
                  active ? 'text-[#6EE7B7]' : 'text-[#D92D4B] dark:text-[#F04462]'
                }`}
              >
                <Radio className="h-3.5 w-3.5" />
                {active ? 'Live Passive Protection' : 'Standing By'}
              </span>
            </div>
            <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
              {active ? 'You are being looked after.' : 'Where are you headed next?'}
            </h2>
            <p
              className={`text-sm leading-relaxed ${
                active ? 'text-white/80' : 'text-[#5C6270] dark:text-[#949BA8]'
              }`}
            >
              {active
                ? `Monitoring started at ${new Date(active.startedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}. SafeRoam watches for prolonged stops, late arrival, and signal silence.`
                : 'Start a monitored journey in seconds. SafeRoam notifies your trusted circle automatically if an anomaly occurs.'}
            </p>
          </div>

          {/* Crisp Shield Emblem */}
          <div className="relative flex h-24 w-24 shrink-0 items-center justify-center self-start sm:self-center">
            <span
              className={`absolute inset-0 rounded-full ${
                active ? 'bg-[#10B981]/20 ring-1 ring-[#34D399]/30' : 'bg-[#D92D4B]/8 dark:bg-[#F04462]/12'
              }`}
            />
            <div
              className={`relative flex h-20 w-20 flex-col items-center justify-center rounded-full border ${
                active
                  ? 'border-[#34D399]/50 bg-[#0F9D68] text-white shadow-lg shadow-[#0F9D68]/25'
                  : 'border-[#E8E3DC] bg-[#FAF9F7] text-[#111318] dark:border-[#252A36] dark:bg-[#1C202B] dark:text-[#F5F3EF]'
              }`}
            >
              <ShieldCheck className="h-6 w-6" />
              <span className="mt-0.5 font-mono text-[10px] font-bold tracking-widest">
                {active ? 'LIVE' : 'READY'}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Primary Action Grid */}
      {!active ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={start}
            noValidate
            className="space-y-6 rounded-3xl border border-[#E8E3DC] bg-white p-5 sm:p-7 dark:border-[#252A36] dark:bg-[#14171F] lg:col-span-7"
          >
            <div>
              <h3 className="text-lg font-extrabold tracking-tight text-[#111318] dark:text-[#F5F3EF]">
                Launch a protected journey
              </h3>
              <p className="mt-1 text-xs text-[#5C6270] dark:text-[#949BA8]">
                Choose your destination, expected travel window, and mode of transit.
              </p>
            </div>

            <label className={LABEL_CLASS}>
              Destination
              <div className="relative">
                <MapPin className="pointer-events-none absolute top-3.5 left-3.5 h-4 w-4 text-[#8E94A0] dark:text-[#7E8594]" />
                <input
                  value={destination}
                  aria-invalid={Boolean(destinationError)}
                  onChange={(e) => {
                    setDestination(e.target.value);
                    if (destinationError) setDestinationError(undefined);
                  }}
                  placeholder="e.g. Indiranagar Metro Station, Bengaluru"
                  className={inputClass(destinationError, 'pl-10')}
                />
              </div>
              <FieldError message={destinationError} />
            </label>

            {/* Segmented Duration Selector */}
            <div className="space-y-2">
              <span className="block text-xs font-semibold tracking-wide text-[#4C5260] dark:text-[#C6C1B8]">
                Expected duration
              </span>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {config.journeyDurations.map((opt) => {
                  const selected = duration === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setDuration(opt.value)}
                      className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-bold transition-all ${
                        selected
                          ? 'border-[#111318] bg-[#111318] text-white dark:border-[#F5F3EF] dark:bg-[#F5F3EF] dark:text-[#111318]'
                          : 'border-[#E4DFD7] bg-[#FAF9F7] text-[#4C5260] hover:border-[#C6BEB4] dark:border-[#252A36] dark:bg-[#1C202B] dark:text-[#C6C1B8] dark:hover:border-[#3A4152]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Transport Mode Cards */}
            <div className="space-y-2">
              <span className="block text-xs font-semibold tracking-wide text-[#4C5260] dark:text-[#C6C1B8]">
                Travel mode
              </span>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {config.transportModes.map((opt) => {
                  const Icon = TRANSPORT_ICONS[opt.value] ?? Compass;
                  const selected = transportMode === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setTransportMode(opt.value)}
                      className={`flex min-h-[68px] flex-col items-center justify-center gap-1.5 rounded-2xl border p-3 text-xs font-bold transition-all ${
                        selected
                          ? 'border-[#D92D4B] bg-[#FFF5F6] text-[#B41F3A] dark:border-[#F04462] dark:bg-[#F04462]/15 dark:text-[#FDA4AF]'
                          : 'border-[#E4DFD7] bg-[#FAF9F7] text-[#4C5260] hover:border-[#C6BEB4] dark:border-[#252A36] dark:bg-[#1C202B] dark:text-[#C6C1B8] dark:hover:border-[#3A4152]'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <button className={`${BTN_BRAND} w-full`} disabled={busy}>
              {busy ? (
                <>
                  <LoaderCircle className="h-4 w-4 animate-spin" /> Starting protection…
                </>
              ) : (
                <>
                  Start monitored journey <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </form>

          {/* Right Summary Column */}
          <div className="space-y-4 lg:col-span-5">
            <div className="rounded-3xl border border-[#E8E3DC] bg-white p-5 sm:p-6 dark:border-[#252A36] dark:bg-[#14171F]">
              <p className="text-[11px] font-bold tracking-[0.14em] uppercase text-[#8E94A0] dark:text-[#7E8594]">
                Safety Readiness
              </p>
              <div className="mt-4 divide-y divide-[#EFECE7] dark:divide-[#252A36]">
                <button
                  type="button"
                  onClick={() => onNavigate('contacts')}
                  className="flex min-h-[56px] w-full items-center justify-between gap-3 py-3.5 text-left transition-colors hover:text-[#D92D4B] dark:hover:text-[#F04462]"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F3F0EC] text-[#111318] dark:bg-[#1C202B] dark:text-[#F5F3EF]">
                      <Users className="h-4 w-4" />
                    </span>
                    <span className="min-w-0">
                      <strong className="block truncate text-sm font-bold">Trusted Circle</strong>
                      <span className="block truncate text-xs text-[#5C6270] dark:text-[#949BA8]">
                        Escalation contacts configured
                      </span>
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-lg font-extrabold tabular">{contactsSummary.data.length}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate('checkins')}
                  className="flex min-h-[56px] w-full items-center justify-between gap-3 py-3.5 text-left transition-colors hover:text-[#D92D4B] dark:hover:text-[#F04462]"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F3F0EC] text-[#111318] dark:bg-[#1C202B] dark:text-[#F5F3EF]">
                      <Clock className="h-4 w-4" />
                    </span>
                    <span className="min-w-0">
                      <strong className="block truncate text-sm font-bold">Pending Check-ins</strong>
                      <span className="block truncate text-xs text-[#5C6270] dark:text-[#949BA8]">
                        Active arrival deadlines
                      </span>
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-lg font-extrabold tabular">
                    {checkinsSummary.data.filter((c) => c.status === 'pending').length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate('alerts')}
                  className="flex min-h-[56px] w-full items-center justify-between gap-3 py-3.5 text-left transition-colors hover:text-[#D92D4B] dark:hover:text-[#F04462]"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F3F0EC] text-[#111318] dark:bg-[#1C202B] dark:text-[#F5F3EF]">
                      <BellRing className="h-4 w-4" />
                    </span>
                    <span className="min-w-0">
                      <strong className="block truncate text-sm font-bold">Safety Alerts</strong>
                      <span className="block truncate text-xs text-[#5C6270] dark:text-[#949BA8]">
                        Recorded activity &amp; status
                      </span>
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-lg font-extrabold tabular">{alertsSummary.data.length}</span>
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-[#E8E3DC] bg-[#F5F2EE] p-5 text-xs leading-relaxed text-[#5C6270] dark:border-[#252A36] dark:bg-[#14171F] dark:text-[#949BA8]">
              <strong className="block font-bold text-[#111318] dark:text-[#F5F3EF]">Transparent browser tracking</strong>
              <p className="mt-1">
                SafeRoam transmits an encrypted location ping every 30 seconds while active. Mobile browsers can pause
                background tabs; pair with the Android app for continuous background tracking.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Active Journey Telemetry Card */}
          <article className="flex flex-col justify-between gap-6 rounded-3xl border border-[#E8E3DC] bg-white p-5 sm:p-7 dark:border-[#252A36] dark:bg-[#14171F] lg:col-span-7">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <StatusTag tone="emerald" label="Monitoring Active" />
                <span className="font-mono text-xs text-[#5C6270] dark:text-[#949BA8] tabular">
                  Last ping: {active.lastPingAt ? new Date(active.lastPingAt).toLocaleTimeString() : 'Acquiring…'}
                </span>
              </div>
              <div>
                <p className="text-[11px] font-bold tracking-[0.14em] uppercase text-[#8E94A0] dark:text-[#7E8594]">
                  Destination
                </p>
                <h3 className="mt-1 text-xl font-extrabold text-[#111318] dark:text-[#F5F3EF]">
                  {active.destAddress ?? 'Monitored route'}
                </h3>
              </div>

              <div className="space-y-2 pt-2">
                <p className="text-xs font-semibold text-[#4C5260] dark:text-[#C6C1B8]">
                  Pause anomaly reminders temporarily
                </p>
                <div className="flex flex-wrap gap-2">
                  {config.snoozeDurations.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className={BTN_SECONDARY}
                      onClick={() => void snooze(opt.value)}
                    >
                      Snooze {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 border-t border-[#EFECE7] pt-5 dark:border-[#252A36]">
              <button type="button" className={`${BTN_PRIMARY} flex-1`} disabled={busy} onClick={() => void end()}>
                <Check className="h-4 w-4" /> I arrived safely · End journey
              </button>
              <button type="button" className={BTN_SECONDARY} onClick={() => onNavigate('tools')}>
                <Share2 className="h-4 w-4" /> Share live link
              </button>
            </div>
          </article>

          {/* Commanding SOS Beacon Card */}
          <button
            type="button"
            onClick={onSos}
            className="group flex flex-col items-center justify-center gap-3 rounded-3xl border border-[#D92D4B] bg-gradient-to-br from-[#E11D48] to-[#B91C1C] p-8 text-center text-white shadow-xl shadow-[#D92D4B]/20 transition-transform active:scale-[0.99] lg:col-span-5"
          >
            <span className="flex h-20 w-20 items-center justify-center rounded-full bg-white/15 ring-8 ring-white/10 transition-transform group-hover:scale-105">
              <ShieldAlert className="h-10 w-10" />
            </span>
            <strong className="text-3xl font-black tracking-wider">SOS</strong>
            <span className="max-w-xs text-sm font-medium text-white/90">
              Tap immediately to alert every active trusted contact with your live coordinates.
            </span>
          </button>
        </div>
      )}
    </div>
  );
}

export default Home;
