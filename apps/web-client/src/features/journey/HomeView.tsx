import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BellRing,
  Check,
  Clock,
  Compass,
  LoaderCircle,
  MapPin,
  Phone,
  Radio,
  Share2,
  ShieldCheck,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { api } from '../../lib/api';
import { cacheEmergencyContacts } from '../../lib/pingQueue';
import { validateDestination } from '../../lib/validation';
import { useResource } from '../../hooks/useResources';
import {
  TRANSPORT_ICONS,
  LABEL_CLASS,
  inputClass,
  FieldError,
  BTN_PRIMARY,
  BTN_EMERGENCY,
  BTN_SECONDARY,
  message,
  StatusTag,
} from '../../lib/ui';
import { SosCountdown } from '../../components/SosCountdown';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { ActionSheet } from '../../components/ui/ActionSheet';
import { PermissionRecovery } from '../../components/ui/PermissionRecovery';
import {
  formatLocationError,
  getLocationWithRetry,
  hasFiniteCoords,
  type LocationFailureReason,
} from '../../lib/location';
import type { View, Session, Contact, Alert, Checkin, ClientConfig } from '../../types/app';

export function Home({
  config,
  active,
  isOffline = false,
  onChanged,
  onShareToken,
  onSos,
  onNavigate,
  setNotice,
}: {
  config: ClientConfig;
  active: Session | null;
  isOffline?: boolean;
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
  const [geoPromptOpen, setGeoPromptOpen] = useState(false);
  const [locationFailure, setLocationFailure] = useState<LocationFailureReason | null>(null);
  const [endedSummary, setEndedSummary] = useState<{
    mode: 'arrived-confirmed' | 'ended';
    endedAtIso: string;
    locationShared: boolean;
  } | null>(null);
  const prevActiveRef = useRef<Session | null>(active);
  const endingByUserRef = useRef(false);

  useEffect(() => {
    const prev = prevActiveRef.current;
    prevActiveRef.current = active;
    if (prev && !active && !endingByUserRef.current) {
      setEndedSummary({
        mode: 'ended',
        endedAtIso: new Date().toISOString(),
        locationShared: hasFiniteCoords(prev.lastLat, prev.lastLng),
      });
    }
    if (active) {
      setEndedSummary(null);
    }
  }, [active]);
  const [locationAttempt, setLocationAttempt] = useState<'idle' | 'searching' | 'retrying'>('idle');
  const locationAttemptIdRef = useRef(0);

  const contactsSummary = useResource<Contact[]>('/contacts', []);
  useEffect(() => {
    if (contactsSummary.data.length > 0) {
      cacheEmergencyContacts(contactsSummary.data);
    }
  }, [contactsSummary.data]);
  const checkinsSummary = useResource<Checkin[]>('/checkins', []);
  const alertsSummary = useResource<Alert[]>('/alerts', []);

  async function launchSession(coords: { lat: number; lng: number } | null) {
    if (coords === null) {
      locationAttemptIdRef.current += 1;
      setLocationAttempt('idle');
    }
    setBusy(true);
    try {
      const candidates = await api<Array<{ name: string; lat: number; lon: number; displayName: string | null }>>(
        `/geocode/search?q=${encodeURIComponent(destination)}&countrycodes=in&limit=1`
      );
      const match = candidates[0];
      const destAddress = match?.displayName || match?.name || destination.trim();
      const payload: Record<string, unknown> = {
        destAddress,
        transportMode,
        expectedDurationS: duration * 60,
        metadata: { clientPlatform: /iPad|iPhone|iPod/.test(navigator.userAgent) ? 'ios_pwa' : 'web' },
      };
      if (coords !== null) {
        payload.originLat = coords.lat;
        payload.originLng = coords.lng;
        payload.originAddress = 'Current location';
      }
      if (match && hasFiniteCoords(match.lat, match.lon)) {
        payload.destLat = match.lat;
        payload.destLng = match.lon;
      }
      const created = await api<{ shareToken: string }>('/sessions/start', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      onShareToken(created.shareToken);
      setDestination('');
      setDestinationError(undefined);
      setLocationFailure(null);
      setLocationAttempt('idle');
      setNotice(
        coords === null
          ? 'Journey started without live location. Trusted contacts will not see where you are until live location turns on.'
          : 'Journey monitoring is now active.'
      );
      await onChanged();
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setBusy(false);
    }
  }

  async function beginLocationStart() {
    const attemptId = ++locationAttemptIdRef.current;
    setBusy(true);
    setLocationFailure(null);
    setLocationAttempt('searching');
    const result = await getLocationWithRetry({
      onRetry: () => {
        if (locationAttemptIdRef.current === attemptId) {
          setLocationAttempt('retrying');
        }
      },
    });
    if (locationAttemptIdRef.current !== attemptId) {
      return;
    }
    setLocationAttempt('idle');
    if (result.ok) {
      await launchSession({ lat: result.lat, lng: result.lng });
      return;
    }
    setBusy(false);
    setLocationFailure(result.reason);
    setNotice(formatLocationError(result.reason));
  }

  function start(event: React.FormEvent) {
    event.preventDefault();
    const err = validateDestination(destination);
    if (err) {
      setDestinationError(err);
      return;
    }
    setDestinationError(undefined);
    setLocationFailure(null);
    let seen = false;
    try {
      seen = sessionStorage.getItem('sr_geo_preprompt_seen') === '1';
    } catch {
      seen = false;
    }
    if (typeof navigator !== 'undefined' && navigator.geolocation && !seen) {
      setGeoPromptOpen(true);
      return;
    }
    void beginLocationStart();
  }

  async function end() {
    if (!active) return;
    const hadSharedLocation = hasFiniteCoords(active.lastLat, active.lastLng);
    setBusy(true);
    endingByUserRef.current = true;
    try {
      await api(`/sessions/${active.sessionId}/end`, { method: 'POST' });
      onShareToken(null);
      setEndedSummary({
        mode: 'arrived-confirmed',
        endedAtIso: new Date().toISOString(),
        locationShared: hadSharedLocation,
      });
      setNotice('You confirmed you arrived safely. Live sharing has stopped.');
      await onChanged();
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      endingByUserRef.current = false;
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

  const hasActiveCoords = Boolean(active && hasFiniteCoords(active.lastLat, active.lastLng));
  const lastPingLabel = active?.lastPingAt
    ? new Date(active.lastPingAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : 'No ping yet';

  return (
    <div className="space-y-6">
      {/* Status Banner — SafeRoam warm light / neutral near-black */}
      <section className="rounded-2xl border border-sr-border-card bg-sr-surface p-5 text-sr-ink sm:p-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="min-w-0 max-w-xl space-y-2">
            <StatusTag
              tone={active ? 'emerald' : 'neutral'}
              label={active ? 'Journey monitoring active' : 'Ready to start'}
            />
            <h2 className="text-xl font-bold tracking-tight sm:text-2xl">
              {active ? 'Active journey in progress' : 'Where are you headed?'}
            </h2>
            <p className="text-sm leading-relaxed text-sr-ink-muted">
              {active
                ? `Started at ${new Date(active.startedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}. SafeRoam watches for prolonged stops, late arrival, and missed pings.`
                : 'Call 112 right away in an emergency, or start a monitored journey to share updates with your trusted contacts.'}
            </p>
          </div>

          {!active && (
            <div className="flex shrink-0 flex-wrap gap-2.5">
              <a
                href={`tel:${config.market.emergencyNumber}`}
                className={`${BTN_EMERGENCY} min-h-[48px] px-5 text-base`}
              >
                <Phone className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>Call {config.market.emergencyNumber}</span>
              </a>
            </div>
          )}
        </div>

        {/* 1-second glance bar when a journey is active */}
        {active && (
          <div
            role="region"
            aria-label="Active journey status at a glance"
            className="mt-5 grid grid-cols-2 gap-3 rounded-xl border border-sr-border-control bg-sr-inset p-3.5 sm:grid-cols-4"
          >
            <div>
              <p className="text-xs text-sr-ink-muted">Status</p>
              <p className="mt-0.5 inline-flex items-center gap-1.5 text-sm font-bold text-sr-success-soft-ink">
                <Radio className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Active</span>
              </p>
            </div>
            <div>
              <p className="text-xs text-sr-ink-muted">Last ping</p>
              <p className="mt-0.5 font-mono text-sm font-bold text-sr-ink tabular">
                {lastPingLabel}
              </p>
            </div>
            <div>
              <p className="text-xs text-sr-ink-muted">Location</p>
              <p className="mt-0.5 inline-flex items-center gap-1.5 text-sm font-bold text-sr-ink">
                <ShieldCheck
                  className={`h-4 w-4 shrink-0 ${hasActiveCoords ? 'text-sr-brand-text' : 'text-sr-ink-muted'}`}
                  aria-hidden="true"
                />
                <span>{hasActiveCoords ? 'Sharing on' : 'Location not shared'}</span>
              </p>
            </div>
            <div>
              <p className="text-xs text-sr-ink-muted">Connection</p>
              <p
                className={`mt-0.5 inline-flex items-center gap-1.5 text-sm font-bold ${
                  isOffline
                    ? 'text-sr-warning-soft-ink'
                    : 'text-sr-success-soft-ink'
                }`}
              >
                {isOffline ? (
                  <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <Wifi className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>{isOffline ? 'Offline' : 'Online'}</span>
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Truthful Peak-End card — shown only after server confirms end (never while queued/pending) */}
      {!active && endedSummary && (
        <PeakEndCard
          mode={endedSummary.mode}
          endedAtIso={endedSummary.endedAtIso}
          locationShared={endedSummary.locationShared}
          onDone={() => setEndedSummary(null)}
          onViewHistory={() => {
            setEndedSummary(null);
            onNavigate('journeys');
          }}
        />
      )}

      {/* Primary Action Grid */}
      {!active ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={start}
            noValidate
            className="space-y-5 rounded-2xl border border-sr-border-card bg-sr-surface p-5 sm:p-6 lg:col-span-7"
          >
            <div>
              <h3 className="text-lg font-bold tracking-tight text-sr-ink">
                Start journey
              </h3>
              <p className="mt-1 text-sm text-sr-ink-muted">
                Choose your destination, expected travel time, and mode of transit.
              </p>
            </div>

            <label className={LABEL_CLASS}>
              Destination
              <div className="relative">
                <MapPin className="pointer-events-none absolute top-3.5 left-3.5 h-4 w-4 text-sr-ink-muted" aria-hidden="true" />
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
              <span className="block text-sm font-bold text-sr-ink">
                Expected duration
              </span>
              <SegmentedControl
                ariaLabel="Expected journey duration"
                value={duration}
                onChange={setDuration}
                options={config.journeyDurations}
              />
            </div>

            {/* Transport Mode Cards — subtle red accent border/ink, never solid SOS red */}
            <div className="space-y-2">
              <span className="block text-sm font-bold text-sr-ink">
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
                      aria-pressed={selected}
                      onClick={() => setTransportMode(opt.value)}
                      className={`flex min-h-[68px] flex-col items-center justify-center gap-1.5 rounded-xl border-[1.5px] p-3 text-sm font-bold transition-colors ${
                        selected
                          ? 'border-sr-brand-text bg-sr-brand-soft text-sr-brand-soft-ink'
                          : 'border-sr-border-control bg-sr-canvas text-sr-ink-secondary hover:bg-sr-inset'
                      }`}
                    >
                      <Icon className="h-5 w-5" aria-hidden="true" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {locationAttempt !== 'idle' && (
              <div className="space-y-3 rounded-xl border border-sr-border-card bg-sr-inset p-4 text-sm text-sr-ink" role="status" aria-live="polite">
                <p className="font-bold">
                  {locationAttempt === 'retrying' ? 'Still trying…' : 'Finding your location…'}
                </p>
                <p className="text-xs leading-relaxed text-sr-ink-secondary">
                  {locationAttempt === 'retrying'
                    ? 'High-accuracy GPS took too long. Trying a faster location search now — or you can start right away without live location.'
                    : 'Waiting for your device location. You can also start right away without live location.'}
                </p>
                <p className="text-xs leading-relaxed text-sr-ink-secondary">
                  Trusted contacts will not see where I am until live location turns on. Keep SafeRoam open so sharing can start when location turns on.
                </p>
                <button
                  type="button"
                  className={`${BTN_SECONDARY} w-full`}
                  onClick={() => void launchSession(null)}
                >
                  Start without live location
                </button>
              </div>
            )}

            {locationFailure && locationAttempt === 'idle' && (
              <div className="space-y-3" role="alert">
                {locationFailure === 'denied' ? (
                  <PermissionRecovery
                    permission="location"
                    onRetry={() => void beginLocationStart()}
                    busy={busy}
                    reason={formatLocationError(locationFailure)}
                  />
                ) : (
                  <div className="space-y-3 rounded-xl border border-sr-warning bg-sr-warning-soft p-4 text-sm text-sr-warning-soft-ink">
                    <p className="font-bold">Live location is unavailable</p>
                    <p className="text-xs leading-relaxed">{formatLocationError(locationFailure)}</p>
                    <button
                      type="button"
                      className={BTN_SECONDARY}
                      disabled={busy}
                      onClick={() => void beginLocationStart()}
                    >
                      Try again
                    </button>
                  </div>
                )}

                <div className="space-y-2.5 rounded-xl border border-sr-border-card bg-sr-inset p-4 text-sm text-sr-ink">
                  <p className="font-bold">Start without live location?</p>
                  <p className="text-xs leading-relaxed text-sr-ink-secondary">
                    Trusted contacts will not see where I am until live location turns on. Keep SafeRoam open so sharing can start when location turns on. Journey timers and SOS stay available.
                  </p>
                  <button
                    type="button"
                    className={`${BTN_SECONDARY} w-full`}
                    disabled={busy}
                    onClick={() => void launchSession(null)}
                  >
                    Start without live location
                  </button>
                </div>
              </div>
            )}

            <button className={`${BTN_PRIMARY} min-h-[48px] w-full text-base`} disabled={busy}>
              {locationAttempt === 'retrying' ? (
                <>
                  <LoaderCircle className="h-5 w-5 animate-spin" aria-hidden="true" /> Still trying…
                </>
              ) : busy ? (
                <>
                  <LoaderCircle className="h-5 w-5 animate-spin" aria-hidden="true" /> Starting journey…
                </>
              ) : (
                <>
                  Start journey <ArrowRight className="h-5 w-5" aria-hidden="true" />
                </>
              )}
            </button>
          </form>

          {/* Right Summary Column */}
          <div className="space-y-4 lg:col-span-5">
            <SosCountdown
              onSend={onSos}
              emergencyNumber={config.market.emergencyNumber}
              isOffline={isOffline}
              offlineHint={`Offline — SOS cannot be sent without a connection. Call ${config.market.emergencyNumber} for urgent help.`}
            />

            <div className="rounded-2xl border border-sr-border-card bg-sr-surface p-5 sm:p-6">
              <p className="text-xs font-bold tracking-wide text-sr-ink-muted">
                Safety readiness
              </p>
              <div className="mt-3 divide-y divide-sr-border-subtle">
                <button
                  type="button"
                  onClick={() => onNavigate('contacts')}
                  className="flex min-h-[56px] w-full items-center justify-between gap-3 py-3.5 text-left transition-colors hover:text-sr-brand-text"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-sr-border-subtle bg-sr-inset text-sr-ink">
                      <Users className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <strong className="block break-words text-sm font-bold leading-snug">Trusted circle</strong>
                      <span className="block break-words text-xs leading-snug text-sr-ink-muted">
                        Escalation contacts configured
                      </span>
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-lg font-bold tabular">{contactsSummary.data.length}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate('checkins')}
                  className="flex min-h-[56px] w-full items-center justify-between gap-3 py-3.5 text-left transition-colors hover:text-sr-brand-text"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-sr-border-subtle bg-sr-inset text-sr-ink">
                      <Clock className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <strong className="block break-words text-sm font-bold leading-snug">Pending check-ins</strong>
                      <span className="block break-words text-xs leading-snug text-sr-ink-muted">
                        Active arrival deadlines
                      </span>
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-lg font-bold tabular">
                    {checkinsSummary.data.filter((c) => c.status === 'pending').length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate('alerts')}
                  className="flex min-h-[56px] w-full items-center justify-between gap-3 py-3.5 text-left transition-colors hover:text-sr-brand-text"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-sr-border-subtle bg-sr-inset text-sr-ink">
                      <BellRing className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <strong className="block break-words text-sm font-bold leading-snug">Safety alerts</strong>
                      <span className="block break-words text-xs leading-snug text-sr-ink-muted">
                        Recorded activity and status
                      </span>
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-lg font-bold tabular">{alertsSummary.data.length}</span>
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-sr-border-card bg-sr-inset p-4 text-sm leading-relaxed text-sr-ink-secondary">
              <strong className="block font-bold text-sr-ink">Browser tracking note</strong>
              <p className="mt-1 text-xs leading-relaxed text-sr-ink-muted">
                SafeRoam sends a location ping every 30 seconds while active. Mobile browsers can pause
                background tabs; pair with the Android app for continuous background tracking.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Active Journey Controls Card */}
          <article className="flex flex-col justify-between gap-6 rounded-2xl border border-sr-border-card bg-sr-surface p-5 sm:p-6 lg:col-span-7">
            <div className="space-y-4">
              <div>
                <p className="text-xs font-bold tracking-wide text-sr-ink-muted">
                  Destination
                </p>
                <h3 className="mt-1 text-xl font-bold text-sr-ink">
                  {active.destAddress ?? 'Monitored route'}
                </h3>
              </div>

              <div className="space-y-2 pt-1">
                <p className="text-sm font-bold text-sr-ink">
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

            <div className="flex flex-wrap items-center gap-3 border-t border-sr-border-subtle pt-5">
              <button type="button" className={`${BTN_PRIMARY} flex-1`} disabled={busy} onClick={() => void end()}>
                <Check className="h-4 w-4" aria-hidden="true" /> I arrived safely · End journey
              </button>
              <button type="button" className={BTN_SECONDARY} onClick={() => onNavigate('tools')}>
                <Share2 className="h-4 w-4" aria-hidden="true" /> Share live link
              </button>
            </div>
          </article>

          {/* Protected 3-second cancelable SOS countdown */}
          <div className="lg:col-span-5">
            <SosCountdown
              onSend={onSos}
              emergencyNumber={config.market.emergencyNumber}
              isOffline={isOffline}
            />
          </div>
        </div>
      )}

      <ActionSheet
        open={geoPromptOpen}
        title="Share your location for this journey?"
        message="SafeRoam uses your location while this trip is active so it can detect unexpected stops and alert your trusted circle. Your browser will ask next."
        confirmLabel="Continue"
        cancelLabel="Not now"
        onConfirm={() => {
          try {
            sessionStorage.setItem('sr_geo_preprompt_seen', '1');
          } catch {
            // Ignore storage restrictions
          }
          setGeoPromptOpen(false);
          void beginLocationStart();
        }}
        onCancel={() => setGeoPromptOpen(false)}
      />
    </div>
  );
}

export function PeakEndCard({
  mode,
  endedAtIso,
  locationShared,
  onDone,
  onViewHistory,
}: {
  mode: 'arrived-confirmed' | 'ended';
  endedAtIso: string;
  locationShared: boolean;
  onDone: () => void;
  onViewHistory: () => void;
}) {
  const timeLabel = new Date(endedAtIso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const heading = mode === 'arrived-confirmed' ? 'You confirmed you arrived safely' : 'Journey ended';
  const detail = `Journey ended at ${timeLabel}. Live sharing has stopped.${
    locationShared ? '' : ' Location was not shared during this journey.'
  }`;

  return (
    <section
      role="status"
      aria-live="polite"
      className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-sr-success bg-sr-success-soft p-5 text-sr-success-soft-ink sm:flex-row sm:items-center sm:p-6"
    >
      <div className="flex min-w-0 items-start gap-3.5">
        <span
          aria-hidden="true"
          className="sr-peak-check flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-sr-success text-sr-success-ink"
        >
          <Check className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 space-y-1">
          <h3 className="text-base font-bold tracking-tight text-sr-ink sm:text-lg">{heading}</h3>
          <p className="text-sm leading-relaxed text-sr-ink-secondary">{detail}</p>
        </div>
      </div>
      <div className="flex w-full shrink-0 flex-wrap gap-2.5 sm:w-auto">
        <button type="button" className={`${BTN_PRIMARY} flex-1 sm:flex-initial`} onClick={onDone}>
          Done
        </button>
        <button type="button" className={`${BTN_SECONDARY} flex-1 sm:flex-initial`} onClick={onViewHistory}>
          View journey history
        </button>
      </div>
    </section>
  );
}

export default Home;
