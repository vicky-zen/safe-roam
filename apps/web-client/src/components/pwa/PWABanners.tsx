import { RefreshCw, Wifi, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, useServiceWorkerUpdate } from './usePWA';

export function PWABanners({ emergencyNumber = '112' }: { emergencyNumber?: string }) {
  const { isOnline, justReconnected, queuedCount } = useOnlineStatus();
  const { updateAvailable, applyUpdate, dismissUpdate } = useServiceWorkerUpdate();

  if (isOnline && !justReconnected && !updateAvailable) return null;

  return (
    <div className="space-y-2.5 mb-4">
      {!isOnline && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-xs text-[#92400E] animate-fade-up dark:border-[#FBBF24]/30 dark:bg-[#FBBF24]/10 dark:text-[#FDE68A]"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <WifiOff className="h-4 w-4 shrink-0" />
            <p className="leading-snug">
              <strong className="font-semibold">Offline mode.</strong>{' '}
              {queuedCount > 0
                ? `${queuedCount} location ping${queuedCount === 1 ? '' : 's'} queued for sync when signal returns.`
                : 'Location pings will queue automatically until your connection returns.'}
            </p>
          </div>
          <a
            href={`tel:${emergencyNumber}`}
            className="inline-flex min-h-[34px] shrink-0 items-center rounded-lg bg-[#92400E] px-3 py-1 text-[11px] font-bold text-white dark:bg-[#FBBF24] dark:text-[#111318]"
          >
            Call {emergencyNumber}
          </a>
        </div>
      )}

      {isOnline && justReconnected && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-2.5 rounded-2xl border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-2.5 text-xs font-medium text-[#065F46] animate-fade-up dark:border-[#22C58B]/30 dark:bg-[#22C58B]/10 dark:text-[#6EE7B7]"
        >
          <Wifi className="h-4 w-4 shrink-0" />
          <span>Connection restored — syncing any queued location updates.</span>
        </div>
      )}

      {updateAvailable && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E8E3DC] bg-white px-4 py-3 text-xs text-[#111318] shadow-xs animate-fade-up dark:border-[#252A36] dark:bg-[#14171F] dark:text-[#F5F3EF]"
        >
          <div className="flex items-center gap-2.5">
            <RefreshCw className="h-4 w-4 shrink-0 text-[#D92D4B] dark:text-[#F04462]" />
            <span>
              <strong className="font-semibold">Update available.</strong> A newer version of SafeRoam is ready.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={applyUpdate}
              className="inline-flex min-h-[34px] items-center rounded-lg bg-[#111318] px-3 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-[#232733] dark:bg-[#F5F3EF] dark:text-[#111318]"
            >
              Update now
            </button>
            <button
              type="button"
              aria-label="Dismiss update notification"
              onClick={dismissUpdate}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#5C6270] hover:bg-[#F3F0EC] dark:text-[#949BA8] dark:hover:bg-[#1C202B]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
