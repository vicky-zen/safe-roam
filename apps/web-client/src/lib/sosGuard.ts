import { registerBackGuard } from './historyStack';

export const SOS_SEND_TIMEOUT_MS = 8_000;

export interface RunSosWithGuardOptions<T> {
  send: () => Promise<T>;
  onTimeoutQueue: () => Promise<void>;
  onTimeoutUi: () => void;
  onLateSuccess?: (result: T) => void;
  onLateFailure?: (reason: unknown) => void;
  onInFlightChange?: (inFlight: boolean) => void;
  timeoutMs?: number;
  guardId?: string;
}

export type RunSosWithGuardResult<T> =
  | { outcome: 'sent'; value: T }
  | { outcome: 'timed_out' }
  | { outcome: 'failed'; reason: unknown };

/**
 * Guards Back navigation while an SOS send is in flight, but releases the guard
 * after `timeoutMs` (default 8 s) so the user is never trapped. On timeout the
 * SOS is queued for retry and the UI surfaces "Not sent yet. Call 112".
 */
export async function runSosWithGuardTimeout<T>({
  send,
  onTimeoutQueue,
  onTimeoutUi,
  onLateSuccess,
  onLateFailure,
  onInFlightChange,
  timeoutMs = SOS_SEND_TIMEOUT_MS,
  guardId = 'sos-sending',
}: RunSosWithGuardOptions<T>): Promise<RunSosWithGuardResult<T>> {
  let inFlight = true;
  let settled = false;
  let timedOut = false;

  onInFlightChange?.(true);
  const releaseGuard = registerBackGuard(guardId, () => inFlight);

  const releaseOnce = () => {
    if (!inFlight) return;
    inFlight = false;
    onInFlightChange?.(false);
    releaseGuard();
  };

  return new Promise<RunSosWithGuardResult<T>>((resolve) => {
    const timer = window.setTimeout(() => {
      if (settled) return;
      timedOut = true;
      settled = true;
      releaseOnce();
      onTimeoutUi();
      void onTimeoutQueue()
        .catch(() => undefined)
        .finally(() => {
          resolve({ outcome: 'timed_out' });
        });
    }, timeoutMs);

    Promise.resolve()
      .then(() => send())
      .then(
        (value) => {
          window.clearTimeout(timer);
          if (timedOut) {
            onLateSuccess?.(value);
            return;
          }
          if (settled) return;
          settled = true;
          releaseOnce();
          resolve({ outcome: 'sent', value });
        },
        (reason) => {
          window.clearTimeout(timer);
          if (timedOut) {
            onLateFailure?.(reason);
            return;
          }
          if (settled) return;
          settled = true;
          releaseOnce();
          resolve({ outcome: 'failed', reason });
        }
      );
  });
}
