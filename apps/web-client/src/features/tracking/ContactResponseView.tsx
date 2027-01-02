import { useEffect, useState } from 'react';
import { ExternalLink, Phone } from 'lucide-react';
import { api } from '../../lib/api';
import { BTN_EMERGENCY, BTN_PRIMARY, BTN_SECONDARY, BrandMark, StatusTag, message } from '../../lib/ui';
import { formatCoords, hasFiniteCoords } from '../../lib/location';
import type { ClientConfig, EmergencyPage } from '../../types/app';
import { Card } from '../../components/ui/Card';
import { ThemeToggle } from '../../components/ui/ThemeToggle';

export function ContactResponse({ token, config }: { token: string; config: ClientConfig }) {
  const [alert, setAlert] = useState<EmergencyPage | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    void api<EmergencyPage>(`/alerts/emergency/${encodeURIComponent(token)}`)
      .then(setAlert)
      .catch((reason) => setError(message(reason)));
  }, [token]);

  async function acknowledge(outcome: 'acknowledged' | 'called_emergency' = 'acknowledged') {
    try {
      await api(`/alerts/emergency/${encodeURIComponent(token)}/acknowledge`, {
        method: 'POST',
        body: JSON.stringify({ outcome }),
      });
      setDone(true);
    } catch (reason) {
      setError(message(reason));
    }
  }

  const shellPadding =
    'flex min-h-dvh items-center justify-center bg-sr-canvas pt-[max(1rem,env(safe-area-inset-top))] pr-[max(1rem,env(safe-area-inset-right))] pb-[max(1rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] sm:pt-[max(1.5rem,env(safe-area-inset-top))] sm:pr-[max(1.5rem,env(safe-area-inset-right))] sm:pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pl-[max(1.5rem,env(safe-area-inset-left))]';

  if (error) {
    return (
      <main className={shellPadding}>
        <Card as="section" padding="lg" className="w-full max-w-lg space-y-5 text-center sm:p-8">
          <div className="flex items-center justify-between">
            <BrandMark size="md" />
            <ThemeToggle compact />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-bold text-sr-ink">Response link unavailable</h1>
            <p className="text-sm text-sr-emergency-text [overflow-wrap:anywhere]">{error}</p>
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

  if (!alert) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-sr-canvas">
        <BrandMark size="lg" />
        <p className="text-sm text-sr-ink-muted">Verifying secure response link…</p>
      </div>
    );
  }

  const formattedCoords = formatCoords(alert.lastLat, alert.lastLng);
  const mapsUrl = hasFiniteCoords(alert.lastLat, alert.lastLng)
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${alert.lastLat},${alert.lastLng}`)}`
    : null;

  return (
    <main className={shellPadding}>
      <Card
        as="section"
        padding="lg"
        className="w-full max-w-lg space-y-6 border-2 border-sr-emergency-ring sm:p-8"
      >
        <div className="flex items-center justify-between gap-2">
          <BrandMark size="md" />
          <div className="flex items-center gap-2">
            <StatusTag tone="crimson" label={alert.severity} />
            <ThemeToggle compact />
          </div>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-bold text-sr-emergency-text">Trusted Contact Alert</p>
          <h1 className="text-2xl font-bold text-sr-ink [overflow-wrap:anywhere]">
            {alert.userName} may need you.
          </h1>
        </div>

        <dl className="divide-y divide-sr-border-subtle rounded-[12px] border border-sr-border-subtle bg-sr-inset px-4 text-sm">
          <div className="flex flex-wrap justify-between gap-2 py-3">
            <dt className="text-sr-ink-muted">Alert type</dt>
            <dd className="font-semibold capitalize text-sr-ink [overflow-wrap:anywhere]">
              {alert.alertType.replace(/_/g, ' ')}
            </dd>
          </div>
          <div className="flex flex-wrap justify-between gap-2 py-3">
            <dt className="text-sr-ink-muted">Triggered</dt>
            <dd className="font-mono text-xs font-semibold text-sr-ink tabular [overflow-wrap:anywhere]">
              {new Date(alert.triggeredAt).toLocaleString()}
            </dd>
          </div>
          <div className="flex flex-wrap justify-between gap-2 py-3">
            <dt className="text-sr-ink-muted">Coordinates</dt>
            <dd className="font-mono text-xs font-semibold text-sr-ink tabular [overflow-wrap:anywhere]">
              {formattedCoords ?? 'Not attached'}
            </dd>
          </div>
        </dl>

        {mapsUrl ? (
          <a href={mapsUrl} target="_blank" rel="noreferrer" className={`${BTN_SECONDARY} w-full`}>
            <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Open last known coordinates ({formattedCoords})</span>
          </a>
        ) : (
          <Card variant="inset" padding="sm" className="text-sm text-sr-ink-secondary">
            Location unknown — no coordinates were attached to this alert.
          </Card>
        )}

        {done ? (
          <Card variant="success" padding="sm" className="text-sm font-bold">
            Response recorded. Further automated escalation levels have been paused.
          </Card>
        ) : (
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <button type="button" className={`${BTN_PRIMARY} flex-1`} onClick={() => void acknowledge()}>
              I’m responding
            </button>
            <button type="button" className={BTN_SECONDARY} onClick={() => void acknowledge('called_emergency')}>
              I called {config.market.emergencyNumber}
            </button>
          </div>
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

export default ContactResponse;
