import { MessageSquare, Phone, RefreshCw, ShieldAlert, Wifi, WifiOff, X } from 'lucide-react';
import {
  buildEmergencySmsUri,
  buildEmergencyTelUri,
  formatOfflineSosSmsBody,
} from '../../lib/pingQueue';
import { BTN_EMERGENCY } from '../../lib/ui';
import { useOnlineStatus, useServiceWorkerUpdate } from './usePWA';

export function PWABanners({
  emergencyNumber = '112',
  userName,
}: {
  emergencyNumber?: string;
  userName?: string | null;
}) {
  const {
    isOnline,
    justReconnected,
    queuedCount,
    pendingSos,
    failedSos,
    emergencyContacts,
    retrying,
    retryNow,
    dismissFailedSos,
  } = useOnlineStatus();
  const { updateAvailable, applyUpdate, dismissUpdate } = useServiceWorkerUpdate();

  const hasUnsentSos = pendingSos.length > 0 || failedSos.length > 0;
  if (isOnline && !justReconnected && !updateAvailable && !hasUnsentSos) return null;

  const latestSos = pendingSos[pendingSos.length - 1] ?? failedSos[failedSos.length - 1] ?? null;
  const smsBody = formatOfflineSosSmsBody({
    lastLat: latestSos?.lastLat ?? null,
    lastLng: latestSos?.lastLng ?? null,
    userName,
    note: latestSos?.message ?? null,
  });
  const emergencyTelHref = buildEmergencyTelUri(emergencyNumber);
  const emergencySmsHref = buildEmergencySmsUri(emergencyNumber, smsBody);

  return (
    <div className="mb-4 space-y-3">
      {hasUnsentSos && (
        <div
          role="alert"
          aria-live="assertive"
          className="animate-fade-up rounded-[14px] border-2 border-sr-emergency-ring bg-sr-emergency-soft p-4 text-sr-emergency-soft-ink"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-start gap-2.5">
              <ShieldAlert className="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
              <div className="min-w-0 space-y-1">
                <p className="text-base font-bold tracking-tight [overflow-wrap:anywhere]">
                  {pendingSos.length > 0
                    ? 'SOS has NOT been sent'
                    : 'SOS could NOT be delivered'}
                </p>
                <p className="text-sm leading-snug [overflow-wrap:anywhere]">
                  {pendingSos.length > 0 && !isOnline
                    ? `You are offline. ${pendingSos.length === 1 ? 'Your SOS is' : `${pendingSos.length} SOS alerts are`} saved on this device and will send automatically when signal returns — trusted contacts have NOT been notified yet.`
                    : pendingSos.length > 0
                      ? `${pendingSos.length} SOS alert${pendingSos.length === 1 ? '' : 's'} still waiting to reach SafeRoam. Trusted contacts have NOT been notified yet.`
                      : failedSos[0]?.lastError || 'The server rejected the queued SOS (the journey may have ended). Contact help directly below.'}
                </p>
              </div>
            </div>

            {pendingSos.length > 0 && isOnline && (
              <button
                type="button"
                disabled={retrying}
                onClick={() => void retryNow()}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-[10px] border-[1.5px] border-sr-emergency-ring bg-sr-surface px-3.5 py-2 text-xs font-bold text-sr-emergency-soft-ink transition-colors hover:bg-sr-inset disabled:opacity-60"
              >
                <RefreshCw className={`h-4 w-4 ${retrying ? 'animate-spin' : ''}`} aria-hidden="true" />
                {retrying ? 'Retrying…' : 'Retry now'}
              </button>
            )}

            {pendingSos.length === 0 && failedSos.length > 0 && (
              <button
                type="button"
                aria-label="Dismiss failed SOS notice"
                onClick={() => {
                  for (const item of failedSos) {
                    void dismissFailedSos(item.id);
                  }
                }}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] border-[1.5px] border-sr-emergency-ring/40 text-sr-emergency-soft-ink hover:bg-sr-surface/60"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="mt-3.5 flex flex-wrap gap-2">
            <a href={emergencyTelHref} className={`${BTN_EMERGENCY} text-sm`}>
              <Phone className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Call {emergencyNumber} now</span>
            </a>
            <a
              href={emergencySmsHref}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] border-[1.5px] border-sr-emergency-ring bg-sr-surface px-3.5 py-2 text-sm font-bold text-sr-emergency-soft-ink transition-colors hover:bg-sr-inset"
            >
              <MessageSquare className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Text {emergencyNumber}</span>
            </a>

            {emergencyContacts.slice(0, 2).map((contact) => (
              <div key={contact.id} className="inline-flex flex-wrap items-center gap-2">
                <a
                  href={buildEmergencyTelUri(contact.contactPhone)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] border-[1.5px] border-sr-border-control bg-sr-surface px-3.5 py-2 text-sm font-bold text-sr-ink transition-colors hover:bg-sr-inset"
                >
                  <Phone className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Call {contact.contactName.split(' ')[0]}</span>
                </a>
                <a
                  href={buildEmergencySmsUri(contact.contactPhone, smsBody)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] border-[1.5px] border-sr-border-control bg-sr-surface px-3.5 py-2 text-sm font-bold text-sr-ink transition-colors hover:bg-sr-inset"
                >
                  <MessageSquare className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Text {contact.contactName.split(' ')[0]}</span>
                </a>
              </div>
            ))}
          </div>
        </div>
      )}

      {!isOnline && !hasUnsentSos && (
        <div
          role="status"
          aria-live="polite"
          className="animate-fade-up flex flex-wrap items-center justify-between gap-3 rounded-[14px] border-[1.5px] border-sr-warning bg-sr-warning-soft px-4 py-3 text-sm text-sr-warning-soft-ink"
        >
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <WifiOff className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <p className="leading-snug [overflow-wrap:anywhere]">
              <strong className="font-bold">Offline mode — in-app SOS cannot be sent.</strong>{' '}
              {queuedCount > 0
                ? `${queuedCount} location ping${queuedCount === 1 ? '' : 's'} queued for sync when signal returns.`
                : 'Location pings will queue locally. Call or text directly in an emergency.'}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <a href={emergencyTelHref} className={`${BTN_EMERGENCY} text-xs`}>
              <Phone className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Call {emergencyNumber}</span>
            </a>
            <a
              href={emergencySmsHref}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] border-[1.5px] border-sr-warning bg-sr-surface px-3.5 py-2 text-xs font-bold text-sr-warning-soft-ink hover:bg-sr-inset"
            >
              <MessageSquare className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Text {emergencyNumber}</span>
            </a>
          </div>
        </div>
      )}

      {isOnline && justReconnected && !hasUnsentSos && (
        <div
          role="status"
          aria-live="polite"
          className="animate-fade-up flex items-center gap-2.5 rounded-[14px] border border-sr-success bg-sr-success-soft px-4 py-3 text-sm font-medium text-sr-success-soft-ink"
        >
          <Wifi className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="[overflow-wrap:anywhere]">
            Connection restored
            {queuedCount > 0 ? ` — syncing ${queuedCount} queued update${queuedCount === 1 ? '' : 's'}.` : ' — all updates are up to date.'}
          </span>
        </div>
      )}

      {updateAvailable && (
        <div
          role="status"
          aria-live="polite"
          className="animate-fade-up flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-sr-border-card bg-sr-surface px-4 py-3 text-sm text-sr-ink"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <RefreshCw className="h-4 w-4 shrink-0 text-sr-brand-text" aria-hidden="true" />
            <span className="[overflow-wrap:anywhere]">
              <strong className="font-bold">Update available.</strong> A newer version of SafeRoam is ready.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={applyUpdate}
              className="inline-flex min-h-[44px] items-center rounded-[10px] bg-sr-brand px-3.5 py-2 text-xs font-bold text-sr-brand-ink transition-colors hover:bg-sr-brand-hover"
            >
              Update now
            </button>
            <button
              type="button"
              aria-label="Dismiss update notification"
              onClick={dismissUpdate}
              className="flex h-11 w-11 items-center justify-center rounded-[10px] border-[1.5px] border-sr-border-control text-sr-ink-muted hover:bg-sr-inset hover:text-sr-ink"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
