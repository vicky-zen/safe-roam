import { useEffect, useState } from 'react';
import { ExternalLink, Phone } from 'lucide-react';
import { api } from '../../lib/api';
import { BTN_PRIMARY, BTN_EMERGENCY, BTN_SECONDARY, message, BrandMark, StatusTag } from '../../lib/ui';
import { formatCoords, hasFiniteCoords } from '../../lib/location';
import type { EmergencyPage, ClientConfig } from '../../types/app';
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

  if (error) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-sr-canvas pt-[max(1.5rem,env(safe-area-inset-top))] pr-[max(1.5rem,env(safe-area-inset-right))] pb-[max(1.5rem,env(safe-area-inset-bottom))] pl-[max(1.5rem,env(safe-area-inset-left))]">
        <div className="w-full max-w-md space-y-4 rounded-2xl border border-sr-border-card bg-sr-surface p-8 text-center">
          <BrandMark size="lg" />
          <h2 className="text-xl font-bold text-sr-ink">Response link unavailable</h2>
          <p className="text-sm text-sr-emergency-text">{error}</p>
          <div className="border-t border-sr-border-subtle pt-4">
            <a
              href={`tel:${config.market.emergencyNumber}`}
              className={`${BTN_EMERGENCY} min-h-[48px] w-full text-base`}
            >
              <Phone className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>Call {config.market.emergencyNumber}</span>
            </a>
          </div>
        </div>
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
    <main className="flex min-h-dvh items-center justify-center bg-sr-canvas pt-[max(1rem,env(safe-area-inset-top))] pr-[max(1rem,env(safe-area-inset-right))] pb-[max(1rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] sm:pt-[max(1.5rem,env(safe-area-inset-top))] sm:pr-[max(1.5rem,env(safe-area-inset-right))] sm:pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pl-[max(1.5rem,env(safe-area-inset-left))]">
      <section className="w-full max-w-lg space-y-6 rounded-2xl border-2 border-sr-emergency-ring bg-sr-surface p-6 shadow-lg sm:p-8">
        <div className="flex items-center justify-between">
          <BrandMark size="md" />
          <div className="flex items-center gap-2">
            <StatusTag tone="crimson" label={alert.severity} />
            <ThemeToggle compact />
          </div>
        </div>
        <div>
          <p className="text-xs font-bold text-sr-emergency-text">
            Trusted Contact Alert
          </p>
          <h1 className="mt-1 text-2xl font-bold text-sr-ink">
            {alert.userName} may need you.
          </h1>
          <p className="mt-1 text-sm text-sr-ink-muted">
            {alert.alertType.replace(/_/g, ' ')} · triggered{' '}
            <span className="font-mono tabular">{new Date(alert.triggeredAt).toLocaleString()}</span>
          </p>
        </div>
        {mapsUrl ? (
          <a href={mapsUrl} target="_blank" rel="noreferrer" className={`${BTN_SECONDARY} w-full`}>
            <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" /> Open last known coordinates ({formattedCoords})
          </a>
        ) : (
          <p className="rounded-xl border border-sr-border-card bg-sr-inset px-4 py-3 text-sm text-sr-ink-secondary">
            Location unknown — no coordinates were attached to this alert.
          </p>
        )}
        {done ? (
          <div className="rounded-xl border border-sr-success bg-sr-success-soft p-4 text-sm font-bold text-sr-success-soft-ink">
            Response recorded. Further automated escalation levels have been paused.
          </div>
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
      </section>
    </main>
  );
}

export default ContactResponse;
