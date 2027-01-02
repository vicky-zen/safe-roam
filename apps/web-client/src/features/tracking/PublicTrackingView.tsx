import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, ExternalLink, Phone } from 'lucide-react';
import { api } from '../../lib/api';
import { BTN_EMERGENCY, BTN_PRIMARY, BrandMark, StatusTag, message } from '../../lib/ui';
import { formatCoords, hasFiniteCoords } from '../../lib/location';
import type { ClientConfig, TrackingPage } from '../../types/app';
import { Card } from '../../components/ui/Card';
import { ThemeToggle } from '../../components/ui/ThemeToggle';

export function formatRelativeAge(timestampMs: number, nowMs: number = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  if (diffSec < 60) {
    return diffSec === 1 ? '1 second ago' : `${diffSec} seconds ago`;
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return diffMin === 1 ? '1 minute ago' : `${diffMin} minutes ago`;
  }
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs < 24) {
    return diffHrs === 1 ? '1 hour ago' : `${diffHrs} hours ago`;
  }
  const diffDays = Math.floor(diffHrs / 24);
  return diffDays === 1 ? '1 day ago' : `${diffDays} days ago`;
}

export function PublicTracking({ token, config }: { token: string; config: ClientConfig }) {
  const [tracking, setTracking] = useState<TrackingPage | null>(null);
  const [error, setError] = useState('');
  const [refreshError, setRefreshError] = useState('');
  const [lastReceivedAt, setLastReceivedAt] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const hasLoadedRef = useRef(false);

  const timerRef = useRef<number | null>(null);

  const stopPolling = useCallback(() => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const data = await api<TrackingPage>(`/sessions/track/${encodeURIComponent(token)}`);
      hasLoadedRef.current = true;
      setTracking(data);
      if (data.status === 'completed') {
        stopPolling();
        setNowMs(Date.now());
        setError('');
        setRefreshError('');
        return;
      }
      const pingMs = data.lastPingAt ? Date.parse(data.lastPingAt) : NaN;
      setLastReceivedAt(Number.isFinite(pingMs) ? pingMs : Date.now());
      setNowMs(Date.now());
      setError('');
      setRefreshError('');
    } catch (reason) {
      const msg = message(reason);
      setNowMs(Date.now());
      if (hasLoadedRef.current) {
        setRefreshError(msg);
      } else {
        setError(msg);
      }
    }
  }, [token, stopPolling]);

  useEffect(() => {
    hasLoadedRef.current = false;
    void load();
    timerRef.current = window.setInterval(() => void load(), 15_000);
    return () => stopPolling();
  }, [load, stopPolling]);

  const shellPadding =
    'flex min-h-dvh items-center justify-center bg-sr-canvas pt-[max(1rem,env(safe-area-inset-top))] pr-[max(1rem,env(safe-area-inset-right))] pb-[max(1rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] sm:pt-[max(1.5rem,env(safe-area-inset-top))] sm:pr-[max(1.5rem,env(safe-area-inset-right))] sm:pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pl-[max(1.5rem,env(safe-area-inset-left))]';

  if (!tracking && error) {
    return (
      <main className={shellPadding}>
        <Card as="section" padding="lg" className="w-full max-w-lg space-y-5 text-center sm:p-8">
          <div className="flex items-center justify-between">
            <BrandMark size="md" />
            <ThemeToggle compact />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-bold text-sr-ink">Journey link unavailable</h1>
            <p className="text-sm text-sr-emergency-text [overflow-wrap:anywhere]">{error}</p>
            <p className="text-xs text-sr-ink-muted">
              Links expire automatically the moment a journey ends.
            </p>
          </div>
          <div className="border-t border-sr-border-subtle pt-4">
            <a
              href={`tel:${config.market.emergencyNumber}`}
              className={`${BTN_EMERGENCY} min-h-[48px] w-full text-base`}
            >
              <Phone className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>Call {config.market.emergencyNumber}</span>
            </a>
          </div>
        </Card>
      </main>
    );
  }

  if (!tracking) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-sr-canvas">
        <BrandMark size="lg" />
        <p className="text-sm text-sr-ink-muted">Opening live journey…</p>
      </div>
    );
  }

  if (tracking.status === 'completed') {
    const personLabel = tracking.userName?.trim() || 'the person';
    const endedTimeLabel = tracking.endedAt ? new Date(tracking.endedAt).toLocaleString() : null;

    if (tracking.hasAlert) {
      return (
        <main className={shellPadding}>
          <Card as="section" padding="lg" className="w-full max-w-lg space-y-5 text-center sm:p-8">
            <div className="flex items-center justify-between">
              <BrandMark size="md" />
              <div className="flex items-center gap-2">
                <StatusTag tone="crimson" label="ended" />
                <ThemeToggle compact />
              </div>
            </div>
            <div className="space-y-2">
              <h1 className="text-xl font-bold text-sr-ink">This journey has ended</h1>
              <p className="text-sm text-sr-ink-muted [overflow-wrap:anywhere]">
                This journey has ended. If you&apos;re worried, call {personLabel} or {config.market.emergencyNumber}.
              </p>
              {endedTimeLabel && (
                <p className="font-mono text-xs text-sr-ink-muted tabular">Ended {endedTimeLabel}</p>
              )}
            </div>
            <div className="border-t border-sr-border-subtle pt-4">
              <a
                href={`tel:${config.market.emergencyNumber}`}
                className={`${BTN_EMERGENCY} min-h-[48px] w-full text-base`}
              >
                <Phone className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>Call {config.market.emergencyNumber}</span>
              </a>
            </div>
          </Card>
        </main>
      );
    }

    return (
      <main className={shellPadding}>
        <Card as="section" padding="lg" className="w-full max-w-lg space-y-5 text-center sm:p-8">
          <div className="flex items-center justify-between">
            <BrandMark size="md" />
            <div className="flex items-center gap-2">
              <StatusTag tone="neutral" label="ended" />
              <ThemeToggle compact />
            </div>
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-bold text-sr-ink">This journey has ended</h1>
            <p className="text-sm text-sr-ink-muted">
              Live sharing has stopped. Location data is no longer available on this link.
            </p>
            {endedTimeLabel && (
              <p className="font-mono text-xs text-sr-ink-muted tabular">Ended {endedTimeLabel}</p>
            )}
          </div>
        </Card>
      </main>
    );
  }

  const lat = tracking.lastLat ?? null;
  const lng = tracking.lastLng ?? null;
  const formattedCoords = formatCoords(lat, lng);
  const mapsUrl = hasFiniteCoords(lat, lng)
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`
    : null;
  const staleLabel = lastReceivedAt != null ? formatRelativeAge(lastReceivedAt, nowMs) : 'unknown time ago';

  return (
    <main className={shellPadding}>
      <Card as="section" padding="lg" className="w-full max-w-lg space-y-6 sm:p-8">
        <div className="flex items-center justify-between gap-2">
          <BrandMark size="md" />
          <div className="flex items-center gap-2">
            <StatusTag tone={tracking.hasAlert ? 'crimson' : 'emerald'} label={tracking.status} />
            <ThemeToggle compact />
          </div>
        </div>

        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-sr-ink [overflow-wrap:anywhere]">
            {tracking.userName} is sharing a journey
          </h1>
          <p className="text-sm text-sr-ink-muted [overflow-wrap:anywhere]">
            Destination: {tracking.destAddress ?? 'Not specified'}
          </p>
        </div>

        {refreshError && (
          <Card variant="warning" padding="sm" role="alert" className="flex items-start gap-2.5 text-sm">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="min-w-0 space-y-0.5">
              <p className="font-bold">Could not refresh — showing last-known location</p>
              <p className="text-xs [overflow-wrap:anywhere]">
                Last received {staleLabel}. Retrying every 15 seconds. ({refreshError})
              </p>
            </div>
          </Card>
        )}

        <dl className="divide-y divide-sr-border-subtle rounded-[12px] border border-sr-border-subtle bg-sr-inset px-4 text-sm">
          <div className="flex flex-wrap justify-between gap-2 py-3">
            <dt className="text-sr-ink-muted">Last update</dt>
            <dd className="min-w-0 font-mono text-xs font-semibold text-sr-ink tabular [overflow-wrap:anywhere]">
              {tracking.lastPingAt
                ? new Date(tracking.lastPingAt).toLocaleString()
                : 'No location update received'}
            </dd>
          </div>
          <div className="flex flex-wrap justify-between gap-2 py-3">
            <dt className="text-sr-ink-muted">Coordinates</dt>
            <dd className="min-w-0 font-mono text-xs font-semibold text-sr-ink tabular [overflow-wrap:anywhere]">
              {formattedCoords ?? 'Location not shared'}
            </dd>
          </div>
        </dl>

        {mapsUrl && (
          <a href={mapsUrl} target="_blank" rel="noreferrer" className={`${BTN_PRIMARY} w-full`}>
            <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Open on map</span>
          </a>
        )}

        <div className="border-t border-sr-border-subtle pt-4">
          <a
            href={`tel:${config.market.emergencyNumber}`}
            className={`${BTN_EMERGENCY} min-h-[48px] w-full text-base`}
          >
            <Phone className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>Call {config.market.emergencyNumber}</span>
          </a>
        </div>
      </Card>
    </main>
  );
}

export default PublicTracking;
