import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { api } from '../../lib/api';
import { BTN_PRIMARY, BTN_BRAND, BTN_SECONDARY, message, BrandMark, StatusTag } from '../../lib/ui';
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
      <main className="flex min-h-dvh items-center justify-center bg-[#FAF9F7] p-6 dark:bg-[#0D0F14]">
        <div className="w-full max-w-md rounded-3xl border border-[#E8E3DC] bg-white p-8 text-center dark:border-[#252A36] dark:bg-[#14171F]">
          <BrandMark size="lg" />
          <h2 className="mt-4 text-xl font-extrabold text-[#111318] dark:text-[#F5F3EF]">Response link unavailable</h2>
          <p className="mt-2 text-sm text-[#D92D4B] dark:text-[#FDA4AF]">{error}</p>
        </div>
      </main>
    );
  }
  if (!alert) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-[#FAF9F7] dark:bg-[#0D0F14]">
        <BrandMark size="lg" />
        <p className="text-sm text-[#5C6270] dark:text-[#949BA8]">Verifying secure response link…</p>
      </div>
    );
  }
  const mapsUrl =
    alert.lastLat && alert.lastLng
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${alert.lastLat},${alert.lastLng}`)}`
      : null;

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[#FAF9F7] p-4 sm:p-6 dark:bg-[#0D0F14]">
      <section className="w-full max-w-lg space-y-6 rounded-3xl border border-[#FECDD3] bg-white p-6 shadow-lg sm:p-8 dark:border-[#F04462]/40 dark:bg-[#14171F]">
        <div className="flex items-center justify-between">
          <BrandMark size="md" />
          <div className="flex items-center gap-2">
            <StatusTag tone="crimson" label={alert.severity} />
            <ThemeToggle compact />
          </div>
        </div>
        <div>
          <p className="text-xs font-bold tracking-[0.16em] uppercase text-[#D92D4B] dark:text-[#F04462]">
            Trusted Contact Alert
          </p>
          <h1 className="mt-1 text-2xl font-extrabold text-[#111318] dark:text-[#F5F3EF]">
            {alert.userName} may need you.
          </h1>
          <p className="mt-1 text-sm text-[#5C6270] dark:text-[#949BA8]">
            {alert.alertType.replace(/_/g, ' ')} · triggered{' '}
            <span className="font-mono tabular">{new Date(alert.triggeredAt).toLocaleString()}</span>
          </p>
        </div>
        {mapsUrl && (
          <a href={mapsUrl} target="_blank" rel="noreferrer" className={`${BTN_SECONDARY} w-full`}>
            <ExternalLink className="h-4 w-4" /> Open last known coordinates
          </a>
        )}
        {done ? (
          <div className="rounded-2xl border border-[#A7F3D0] bg-[#ECFDF5] p-4 text-sm font-semibold text-[#065F46] dark:border-[#22C58B]/30 dark:bg-[#22C58B]/12 dark:text-[#6EE7B7]">
            Response recorded. Further automated escalation levels have been paused.
          </div>
        ) : (
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <button type="button" className={`${BTN_PRIMARY} flex-1`} onClick={() => void acknowledge()}>
              I’m responding
            </button>
            <button type="button" className={BTN_BRAND} onClick={() => void acknowledge('called_emergency')}>
              I called {config.market.emergencyNumber}
            </button>
          </div>
        )}
      </section>
    </main>
  );
}

export default ContactResponse;
