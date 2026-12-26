import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import type { LiveLocation } from '../../lib/tracking';
import { BTN_PRIMARY, BTN_BRAND, message, BrandMark, StatusTag } from '../../lib/ui';
import type { TrackingPage, ClientConfig } from '../../types/app';
import { ThemeToggle } from '../../components/ui/ThemeToggle';

export function PublicTracking({ token, config }: { token: string; config: ClientConfig }) {
  const [tracking, setTracking] = useState<TrackingPage | null>(null);
  const [live, setLive] = useState<LiveLocation | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setTracking(await api<TrackingPage>(`/sessions/track/${encodeURIComponent(token)}`));
      setError('');
    } catch (reason) {
      setError(message(reason));
    }
  }, [token]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 15_000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    let stop: () => void = () => {};
    void import('../../lib/tracking')
      .then(({ connectLiveTracking }) => connectLiveTracking(token, setLive))
      .then((cleanup) => {
        stop = cleanup;
      })
      .catch(() => undefined);
    return () => stop();
  }, [token]);

  if (error) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-[#FAF9F7] p-6 dark:bg-[#0D0F14]">
        <div className="w-full max-w-md rounded-3xl border border-[#E8E3DC] bg-white p-8 text-center dark:border-[#252A36] dark:bg-[#14171F]">
          <BrandMark size="lg" />
          <h2 className="mt-4 text-xl font-extrabold text-[#111318] dark:text-[#F5F3EF]">Journey link unavailable</h2>
          <p className="mt-2 text-sm text-[#D92D4B] dark:text-[#FDA4AF]">{error}</p>
          <p className="mt-2 text-xs text-[#5C6270] dark:text-[#949BA8]">
            Links expire automatically the moment a journey ends.
          </p>
        </div>
      </main>
    );
  }
  if (!tracking) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-[#FAF9F7] dark:bg-[#0D0F14]">
        <BrandMark size="lg" />
        <p className="text-sm text-[#5C6270] dark:text-[#949BA8]">Opening live journey…</p>
      </div>
    );
  }
  const lat = live?.lat ?? tracking.lastLat;
  const lng = live?.lng ?? tracking.lastLng;
  const mapsUrl = lat && lng ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}` : null;

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[#FAF9F7] p-4 sm:p-6 dark:bg-[#0D0F14]">
      <section className="w-full max-w-lg space-y-6 rounded-3xl border border-[#E8E3DC] bg-white p-6 shadow-sm sm:p-8 dark:border-[#252A36] dark:bg-[#14171F]">
        <div className="flex items-center justify-between">
          <BrandMark size="md" />
          <div className="flex items-center gap-2">
            <StatusTag tone={tracking.hasAlert ? 'crimson' : 'emerald'} label={tracking.status} />
            <ThemeToggle compact />
          </div>
        </div>
        <div>
          <h1 className="text-2xl font-extrabold text-[#111318] dark:text-[#F5F3EF]">
            {tracking.userName} is sharing a journey
          </h1>
          <p className="mt-1 text-sm text-[#5C6270] dark:text-[#949BA8]">
            Destination: {tracking.destAddress ?? 'Not specified'}
          </p>
        </div>
        <dl className="divide-y divide-[#EFECE7] rounded-2xl border border-[#EFECE7] bg-[#FAF9F7] px-4 text-sm dark:divide-[#252A36] dark:border-[#252A36] dark:bg-[#1C202B]">
          <div className="flex flex-wrap justify-between gap-2 py-3">
            <dt className="text-[#5C6270] dark:text-[#949BA8]">Last update</dt>
            <dd className="font-mono text-xs font-semibold text-[#111318] dark:text-[#F5F3EF] tabular">
              {live?.pingedAt ?? tracking.lastPingAt
                ? new Date(live?.pingedAt ?? tracking.lastPingAt!).toLocaleString()
                : 'Waiting…'}
            </dd>
          </div>
          <div className="flex flex-wrap justify-between gap-2 py-3">
            <dt className="text-[#5C6270] dark:text-[#949BA8]">Coordinates</dt>
            <dd className="font-mono text-xs font-semibold text-[#111318] dark:text-[#F5F3EF] tabular">
              {lat && lng ? `${Number(lat).toFixed(5)}, ${Number(lng).toFixed(5)}` : 'Acquiring…'}
            </dd>
          </div>
        </dl>
        <div className="flex flex-wrap gap-3">
          {mapsUrl && (
            <a href={mapsUrl} target="_blank" rel="noreferrer" className={`${BTN_PRIMARY} flex-1`}>
              Open on map
            </a>
          )}
          <a href={`tel:${config.market.emergencyNumber}`} className={BTN_BRAND}>
            Call {config.market.emergencyNumber}
          </a>
        </div>
      </section>
    </main>
  );
}

export default PublicTracking;
