import { MessageSquare, Phone, RefreshCw, ShieldAlert, Wifi, WifiOff, X } from 'lucide-react';
import {
  buildEmergencySmsUri,
  buildEmergencyTelUri,
  formatOfflineSosSmsBody,
} from '../../lib/pingQueue';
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
    <div className="space-y-2.5 mb-4">
      {hasUnsentSos && (
        <div
          role="alert"
          aria-live="assertive"
          className="rounded-2xl border-2 border-[#D92D4B] bg-[#FFF1F2] p-4 text-[#881337] shadow-sm animate-fade-up dark:border-[#F04462] dark:bg-[#2A1019] dark:text-[#FECDD3]"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#D92D4B] dark:text-[#F04462]" />
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-extrabold tracking-tight text-[#9F1239] dark:text-[#FDA4AF]">
                  {pendingSos.length > 0
                    ? 'SOS has NOT been sent'
                    : 'SOS could NOT be delivered'}
                </p>
                <p className="text-xs leading-relaxed">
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
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-[#D92D4B]/40 bg-white px-3 py-1.5 text-xs font-bold text-[#9F1239] transition-colors hover:bg-[#FFE4E6] disabled:opacity-60 dark:border-[#F04462]/40 dark:bg-[#1C0B11] dark:text-[#FDA4AF]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${retrying ? 'animate-spin' : ''}`} />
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
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#9F1239] hover:bg-[#FECDD3]/50 dark:text-[#FDA4AF] dark:hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            <a
              href={emergencyTelHref}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#D92D4B] px-3.5 py-2 text-xs font-bold text-white transition-colors hover:bg-[#B8203B] dark:bg-[#F04462] dark:hover:bg-[#D92D4B]"
            >
              <Phone className="h-3.5 w-3.5 shrink-0" />
              Call {emergencyNumber} now
            </a>
            <a
              href={emergencySmsHref}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#D92D4B] bg-white px-3.5 py-2 text-xs font-bold text-[#9F1239] transition-colors hover:bg-[#FFE4E6] dark:border-[#F04462] dark:bg-[#1C0B11] dark:text-[#FECDD3] dark:hover:bg-[#3A1622]"
            >
              <MessageSquare className="h-3.5 w-3.5 shrink-0" />
              Text {emergencyNumber}
            </a>

            {emergencyContacts.slice(0, 2).map((contact) => (
              <div key={contact.id} className="inline-flex items-center gap-1.5">
                <a
                  href={buildEmergencyTelUri(contact.contactPhone)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#E4B4BE] bg-white px-3 py-2 text-xs font-semibold text-[#881337] transition-colors hover:bg-[#FFE4E6] dark:border-[#F04462]/30 dark:bg-[#1C0B11] dark:text-[#FECDD3]"
                >
                  <Phone className="h-3.5 w-3.5 shrink-0" />
                  Call {contact.contactName.split(' ')[0]}
                </a>
                <a
                  href={buildEmergencySmsUri(contact.contactPhone, smsBody)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#E4B4BE] bg-white px-3 py-2 text-xs font-semibold text-[#881337] transition-colors hover:bg-[#FFE4E6] dark:border-[#F04462]/30 dark:bg-[#1C0B11] dark:text-[#FECDD3]"
                >
                  <MessageSquare className="h-3.5 w-3.5 shrink-0" />
                  Text {contact.contactName.split(' ')[0]}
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
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-xs text-[#92400E] animate-fade-up dark:border-[#FBBF24]/30 dark:bg-[#FBBF24]/10 dark:text-[#FDE68A]"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <WifiOff className="h-4 w-4 shrink-0" />
            <p className="leading-snug">
              <strong className="font-semibold">Offline mode — in-app SOS cannot be sent.</strong>{' '}
              {queuedCount > 0
                ? `${queuedCount} location ping${queuedCount === 1 ? '' : 's'} queued for sync when signal returns.`
                : 'Location pings will queue locally. Call or text directly in an emergency.'}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <a
              href={emergencyTelHref}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#92400E] px-3 py-1 text-[11px] font-bold text-white dark:bg-[#FBBF24] dark:text-[#111318]"
            >
              <Phone className="h-3 w-3 shrink-0" />
              Call {emergencyNumber}
            </a>
            <a
              href={emergencySmsHref}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#92400E]/40 bg-white px-3 py-1 text-[11px] font-bold text-[#92400E] dark:border-[#FBBF24]/40 dark:bg-transparent dark:text-[#FDE68A]"
            >
              <MessageSquare className="h-3 w-3 shrink-0" />
              Text {emergencyNumber}
            </a>
          </div>
        </div>
      )}

      {isOnline && justReconnected && !hasUnsentSos && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-2.5 rounded-2xl border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-2.5 text-xs font-medium text-[#065F46] animate-fade-up dark:border-[#22C58B]/30 dark:bg-[#22C58B]/10 dark:text-[#6EE7B7]"
        >
          <Wifi className="h-4 w-4 shrink-0" />
          <span>
            Connection restored
            {queuedCount > 0 ? ` — syncing ${queuedCount} queued update${queuedCount === 1 ? '' : 's'}.` : ' — all updates are up to date.'}
          </span>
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
