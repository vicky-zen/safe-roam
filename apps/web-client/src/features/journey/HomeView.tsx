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
  BTN_EMERGENCY,
  message,
  StatusTag,
} from '../../lib/ui';
import { SosCountdown } from '../../components/SosCountdown';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { InputField } from '../../components/ui/FormField';
import { ListRow } from '../../components/ui/ListRow';
import { SectionHeader } from '../../components/ui/SectionHeader';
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

  const pendingCheckinCount = checkinsSummary.data.filter(
    (c) => c.status === 'pending' || c.status === 'reminded'
  ).length;
  const contactCount = contactsSummary.data.length;

  const contactsTrailing = contactsSummary.loading
    ? 'Checking…'
    : contactsSummary.error
      ? 'Unavailable'
      : String(contactCount);
  const checkinsTrailing = checkinsSummary.loading
    ? 'Checking…'
    : checkinsSummary.error
      ? 'Unavailable'
      : String(pendingCheckinCount);
  const alertsTrailing = alertsSummary.loading
    ? 'Checking…'
    : alertsSummary.error
      ? 'Unavailable'
      : String(alertsSummary.data.length);

  return (
    <div className="space-y-6">
      {/* Status Banner */}
      <Card as="section" padding="lg">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="min-w-0 max-w-xl space-y-2">
            <StatusTag
              tone={active ? 'emerald' : 'neutral'}
              label={active ? 'Journey monitoring active' : 'Ready to start'}
            />
            <h2 className="text-title-2 text-sr-ink [overflow-wrap:anywhere]">
              {active ? 'Active journey in progress' : 'Where are you headed?'}
            </h2>
            <p className="text-subhead text-sr-ink-muted [overflow-wrap:anywhere]">
              {active
                ? `Started at ${new Date(active.startedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}. SafeRoam watches for prolonged stops, late arrival, and missed pings.`
                : 'Send an SOS immediately if you need urgent help, or start a monitored journey.'}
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

        {/* 1-second glance strip when a journey is active */}
        {active && (
          <div
            role="region"
            aria-label="Active journey status at a glance"
            className="mt-5 grid grid-cols-2 gap-3 rounded-[12px] border border-sr-border-subtle bg-sr-inset p-3.5 sm:grid-cols-4"
          >
            <div className="min-w-0">
              <p className="text-xs text-sr-ink-muted">Status</p>
              <p className="mt-0.5 inline-flex items-center gap-1.5 text-sm font-bold text-sr-success-soft-ink">
                <Radio className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Active</span>
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-xs text-sr-ink-muted">Last ping</p>
              <p className="mt-0.5 font-mono text-sm font-bold text-sr-ink tabular [overflow-wrap:anywhere]">
                {lastPingLabel}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-xs text-sr-ink-muted">Location</p>
              <p className="mt-0.5 inline-flex items-center gap-1.5 text-sm font-bold text-sr-ink">
                <ShieldCheck
                  className={`h-4 w-4 shrink-0 ${hasActiveCoords ? 'text-sr-brand-text' : 'text-sr-ink-muted'}`}
                  aria-hidden="true"
                />
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {hasActiveCoords ? 'Sharing on' : 'Location not shared'}
                </span>
              </p>
            </div>
            <div className="min-w-0">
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
      </Card>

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
          {/* SOS + Readiness Column: first in mobile order so Send SOS is above the fold; right column on desktop */}
          <div className="order-first space-y-4 lg:order-last lg:col-span-5">
            <SosCountdown
              onSend={onSos}
              emergencyNumber={config.market.emergencyNumber}
              isOffline={isOffline}
              offlineHint={`Offline — SOS cannot be sent without a connection. Call ${config.market.emergencyNumber} for urgent help.`}
            />

            <Card padding="md" className="space-y-3">
              <SectionHeader
                as="h3"
                eyebrow="Safety readiness"
                title="Circle & activity"
              />
              <div className="space-y-2.5">
                <ListRow
                  chevron
                  onClick={() => onNavigate('contacts')}
                  icon={<Users className="h-4 w-4" aria-hidden="true" />}
                  title="Trusted circle"
                  subtitle={
                    contactsSummary.loading
                      ? 'Checking escalation contacts…'
                      : contactsSummary.error
                        ? 'Could not load contacts right now'
                        : contactCount === 0
                          ? 'No contacts added yet — tap to add'
                          : 'Escalation contacts configured'
                  }
                  trailing={
                    <span
                      className={`font-mono text-sm font-bold tabular ${
                        !contactsSummary.loading && !contactsSummary.error && contactCount === 0
                          ? 'text-sr-warning-soft-ink'
                          : 'text-sr-ink'
                      }`}
                    >
                      {contactsTrailing}
                    </span>
                  }
                />

                <ListRow
                  chevron
                  onClick={() => onNavigate('checkins')}
                  icon={<Clock className="h-4 w-4" aria-hidden="true" />}
                  title="Pending check-ins"
                  subtitle={
                    checkinsSummary.loading
                      ? 'Checking arrival deadlines…'
                      : checkinsSummary.error
                        ? 'Could not load check-ins right now'
                        : 'Active arrival deadlines'
                  }
                  trailing={
                    <span className="font-mono text-sm font-bold text-sr-ink tabular">
                      {checkinsTrailing}
                    </span>
                  }
                />

                <ListRow
                  chevron
                  onClick={() => onNavigate('alerts')}
                  icon={<BellRing className="h-4 w-4" aria-hidden="true" />}
                  title="Safety alerts"
                  subtitle={
                    alertsSummary.loading
                      ? 'Checking recorded activity…'
                      : alertsSummary.error
                        ? 'Could not load alerts right now'
                        : 'Recorded activity and status'
                  }
                  trailing={
                    <span className="font-mono text-sm font-bold text-sr-ink tabular">
                      {alertsTrailing}
                    </span>
                  }
                />
              </div>
            </Card>

            <Card variant="inset" padding="sm">
              <p className="text-sm font-bold text-sr-ink">Browser tracking note</p>
              <p className="mt-1 text-xs leading-relaxed text-sr-ink-muted">
                SafeRoam sends a location ping every 30 seconds while active. Mobile browsers can pause
                background tabs; pair with the Android app for continuous background tracking.
              </p>
            </Card>
          </div>

          <Card as="div" padding="lg" className="lg:col-span-7">
            <form onSubmit={start} noValidate className="space-y-5">
              <SectionHeader
                as="h3"
                title="Start journey"
                description="Choose your destination, expected travel time, and mode of transit."
              />

              <InputField
                label="Destination"
                value={destination}
                error={destinationError}
                onChange={(e) => {
                  setDestination(e.target.value);
                  if (destinationError) setDestinationError(undefined);
                }}
                placeholder="e.g. Indiranagar Metro Station, Bengaluru"
                endAdornment={
                  <MapPin
                    className="pointer-events-none mr-2 h-4 w-4 text-sr-ink-muted"
                    aria-hidden="true"
                  />
                }
              />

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

              {/* Transport Mode Cards */}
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
                        className={`sr-press flex min-h-[68px] flex-col items-center justify-center gap-1.5 rounded-[12px] border-[1.5px] p-3 text-sm font-bold transition-colors ${
                          selected
                            ? 'border-sr-brand-text bg-sr-brand-soft text-sr-brand-soft-ink'
                            : 'border-sr-border-control bg-sr-surface text-sr-ink-secondary hover:bg-sr-inset'
                        }`}
                      >
                        <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                        <span className="min-w-0 [overflow-wrap:anywhere]">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {locationAttempt !== 'idle' && (
                <div
                  className="space-y-3 rounded-[12px] border border-sr-border-card bg-sr-inset p-4 text-sm text-sr-ink"
                  role="status"
                  aria-live="polite"
                >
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
                  <Button
                    variant="secondary"
                    fullWidth
                    onClick={() => void launchSession(null)}
                  >
                    Start without live location
                  </Button>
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
                    <Card variant="warning" padding="sm" className="space-y-3 text-sm">
                      <p className="font-bold">Live location is unavailable</p>
                      <p className="text-xs leading-relaxed">{formatLocationError(locationFailure)}</p>
                      <Button
                        variant="secondary"
                        disabled={busy}
                        onClick={() => void beginLocationStart()}
                      >
                        Try again
                      </Button>
                    </Card>
                  )}

                  <Card variant="inset" padding="sm" className="space-y-2.5 text-sm">
                    <p className="font-bold text-sr-ink">Start without live location?</p>
                    <p className="text-xs leading-relaxed text-sr-ink-secondary">
                      Trusted contacts will not see where I am until live location turns on. Keep SafeRoam open so sharing can start when location turns on. Journey timers and SOS stay available.
                    </p>
                    <Button
                      variant="secondary"
                      fullWidth
                      disabled={busy}
                      onClick={() => void launchSession(null)}
                    >
                      Start without live location
                    </Button>
                  </Card>
                </div>
              )}

              <Button
                type="submit"
                variant="primary"
                size="lg"
                fullWidth
                loading={busy}
                icon={
                  busy ? (
                    <LoaderCircle className="h-5 w-5 animate-spin" aria-hidden="true" />
                  ) : undefined
                }
              >
                {locationAttempt === 'retrying' ? (
                  'Still trying…'
                ) : busy ? (
                  'Starting journey…'
                ) : (
                  <span className="inline-flex items-center gap-2">
                    <span>Start journey</span>
                    <ArrowRight className="h-5 w-5 shrink-0" aria-hidden="true" />
                  </span>
                )}
              </Button>
            </form>
          </Card>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Protected 3-second cancelable SOS countdown: first on mobile, right column on desktop */}
          <div className="order-first lg:order-last lg:col-span-5">
            <SosCountdown
              onSend={onSos}
              emergencyNumber={config.market.emergencyNumber}
              isOffline={isOffline}
            />
          </div>

          {/* Active Journey Controls Card */}
          <Card as="article" padding="lg" className="flex flex-col justify-between gap-6 lg:col-span-7">
            <div className="space-y-4">
              <div>
                <p className="text-caption-1 font-bold uppercase tracking-wider text-sr-ink-muted">
                  Destination
                </p>
                <h3 className="mt-1 text-title-3 text-sr-ink [overflow-wrap:anywhere]">
                  {active.destAddress ?? 'Monitored route'}
                </h3>
              </div>

              <div className="space-y-2 pt-1">
                <p className="text-sm font-bold text-sr-ink">
                  Pause anomaly reminders temporarily
                </p>
                <div className="flex flex-wrap gap-2">
                  {config.snoozeDurations.map((opt) => (
                    <Button
                      key={opt.value}
                      variant="secondary"
                      onClick={() => void snooze(opt.value)}
                    >
                      Snooze {opt.label}
                    </Button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 border-t border-sr-border-subtle pt-5">
              <Button
                variant="primary"
                size="lg"
                className="w-full sm:w-auto sm:flex-1"
                disabled={busy}
                icon={<Check className="h-4 w-4" aria-hidden="true" />}
                onClick={() => void end()}
              >
                I arrived safely · End journey
              </Button>
              <Button
                variant="secondary"
                size="lg"
                className="w-full sm:w-auto"
                icon={<Share2 className="h-4 w-4" aria-hidden="true" />}
                onClick={() => onNavigate('tools')}
              >
                Share live link
              </Button>
            </div>
          </Card>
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
    <Card
      as="section"
      variant="success"
      padding="lg"
      role="status"
      aria-live="polite"
      className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center"
    >
      <div className="flex min-w-0 items-start gap-3.5">
        <span
          aria-hidden="true"
          className="sr-peak-check flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-sr-success text-sr-success-ink"
        >
          <Check className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 space-y-1">
          <h3 className="text-base font-bold tracking-tight text-sr-ink [overflow-wrap:anywhere] sm:text-lg">
            {heading}
          </h3>
          <p className="text-sm leading-relaxed text-sr-ink-secondary [overflow-wrap:anywhere]">
            {detail}
          </p>
        </div>
      </div>
      <div className="flex w-full shrink-0 flex-wrap gap-2.5 sm:w-auto">
        <Button variant="primary" className="w-full sm:w-auto sm:flex-initial" onClick={onDone}>
          Done
        </Button>
        <Button variant="secondary" className="w-full sm:w-auto sm:flex-initial" onClick={onViewHistory}>
          View journey history
        </Button>
      </div>
    </Card>
  );
}

export default Home;
