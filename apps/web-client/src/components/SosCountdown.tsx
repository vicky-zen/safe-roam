import { useCallback, useEffect, useRef, useState } from 'react';
import { Phone, ShieldAlert, X } from 'lucide-react';
import sosButtonMark from '../assets/sos-button-mark.svg';
import { BTN_EMERGENCY } from '../lib/ui';
import { registerBackGuard } from '../lib/historyStack';

export const SOS_COUNTDOWN_SECONDS = 3;

export interface SosCountdownProps {
  onSend: () => void | Promise<void>;
  onCancel?: () => void;
  emergencyNumber?: string;
  countdownSeconds?: number;
  isOffline?: boolean;
  offlineHint?: string;
  disabled?: boolean;
}

/**
 * Protected deadline-based cancelable SOS trigger.
 * - Stores an absolute deadline timestamp (Date.now() + durationMs) so background
 *   timer throttling cannot stall or lengthen the countdown.
 * - Checks deadline on every tick, visibilitychange, and window focus; if the
 *   deadline has passed, SOS dispatches immediately.
 * - "Send SOS now" bypasses the deadline synchronously so a real emergency is never delayed.
 * - "Cancel" clears the deadline before dispatch and restores focus to the trigger.
 * - A firedRef guard guarantees at most one dispatch per activation.
 */
export function SosCountdown({
  onSend,
  onCancel,
  emergencyNumber = '112',
  countdownSeconds = SOS_COUNTDOWN_SECONDS,
  isOffline = false,
  offlineHint,
  disabled = false,
}: SosCountdownProps) {
  const [remainingMs, setRemainingMs] = useState<number | null>(null);
  const deadlineMsRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const firedRef = useRef(false);
  const triggerBtnRef = useRef<HTMLButtonElement | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const onSendRef = useRef(onSend);
  onSendRef.current = onSend;

  const clearCountdownTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const dispatchOnce = useCallback(() => {
    clearCountdownTimer();
    deadlineMsRef.current = null;
    if (firedRef.current) return;
    firedRef.current = true;
    setRemainingMs(null);
    void onSendRef.current();
  }, [clearCountdownTimer]);

  const evaluateDeadline = useCallback(() => {
    const deadline = deadlineMsRef.current;
    if (deadline === null || firedRef.current) return;
    const left = deadline - Date.now();
    if (left <= 0) {
      dispatchOnce();
    } else {
      setRemainingMs(left);
    }
  }, [dispatchOnce]);

  const startCountdown = useCallback(() => {
    if (disabled || deadlineMsRef.current !== null) return;
    const totalMs = Math.max(0, countdownSeconds * 1000);
    firedRef.current = false;
    if (totalMs === 0) {
      dispatchOnce();
      return;
    }
    deadlineMsRef.current = Date.now() + totalMs;
    setRemainingMs(totalMs);
    clearCountdownTimer();
    timerRef.current = window.setInterval(evaluateDeadline, 200);
  }, [clearCountdownTimer, countdownSeconds, disabled, dispatchOnce, evaluateDeadline]);

  const cancelCountdown = useCallback(() => {
    clearCountdownTimer();
    deadlineMsRef.current = null;
    firedRef.current = true;
    setRemainingMs(null);
    onCancel?.();
    window.setTimeout(() => triggerBtnRef.current?.focus(), 0);
  }, [clearCountdownTimer, onCancel]);

  useEffect(() => {
    if (remainingMs !== null && deadlineMsRef.current !== null) {
      const onWake = () => evaluateDeadline();
      const onBeforeUnload = (event: BeforeUnloadEvent) => {
        if (deadlineMsRef.current !== null && !firedRef.current) {
          event.preventDefault();
          event.returnValue = '';
        }
      };
      const releaseGuard = registerBackGuard(
        'sos-countdown',
        () => deadlineMsRef.current !== null && !firedRef.current
      );
      document.addEventListener('visibilitychange', onWake);
      window.addEventListener('focus', onWake);
      window.addEventListener('beforeunload', onBeforeUnload);
      return () => {
        releaseGuard();
        document.removeEventListener('visibilitychange', onWake);
        window.removeEventListener('focus', onWake);
        window.removeEventListener('beforeunload', onBeforeUnload);
      };
    }
    return undefined;
  }, [evaluateDeadline, remainingMs]);

  useEffect(() => {
    if (remainingMs !== null && remainingMs > (countdownSeconds - 0.35) * 1000) {
      cancelBtnRef.current?.focus();
    }
  }, [countdownSeconds, remainingMs]);

  useEffect(
    () => () => {
      clearCountdownTimer();
      deadlineMsRef.current = null;
    },
    [clearCountdownTimer]
  );

  if (remainingMs !== null) {
    const remainingSec = Math.max(1, Math.ceil(remainingMs / 1000));
    const scale = Math.max(0, Math.min(1, remainingMs / (countdownSeconds * 1000)));
    return (
      <div
        role="alert"
        aria-live="assertive"
        className="flex flex-col justify-between gap-4 rounded-[14px] border-2 border-sr-emergency-ring bg-sr-emergency-soft p-5 text-sr-emergency-soft-ink"
      >
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <ShieldAlert className="h-6 w-6 shrink-0" aria-hidden="true" />
              <p className="text-base font-bold [overflow-wrap:anywhere]">
                Sending SOS in <span className="font-mono text-2xl font-bold tabular">{remainingSec}</span>s…
              </p>
            </div>
          </div>
          <p className="text-sm leading-snug [overflow-wrap:anywhere]">
            {isOffline
              ? offlineHint ??
                'You are offline — this SOS will be saved locally to send when signal returns. Call 112 right now for immediate help.'
              : 'Tap "Send SOS now" to alert immediately, or cancel if tapped by mistake.'}
          </p>
          <div
            className="h-2.5 w-full overflow-hidden rounded-full border border-sr-emergency-ring bg-sr-surface"
            aria-hidden="true"
          >
            <div
              className="h-full w-full origin-left bg-sr-emergency"
              style={{ transform: `scaleX(${scale})` }}
            />
          </div>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row">
          <button
            type="button"
            onClick={dispatchOnce}
            className={`${BTN_EMERGENCY} min-h-[52px] flex-1 text-base font-bold`}
          >
            <ShieldAlert className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>Send SOS now</span>
          </button>
          <button
            ref={cancelBtnRef}
            type="button"
            onClick={cancelCountdown}
            className="inline-flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-[10px] border-[1.5px] border-sr-border-control bg-sr-surface px-3.5 py-2 text-sm font-bold text-sr-ink hover:bg-sr-inset"
          >
            <X className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Cancel</span>
          </button>
        </div>

        <a
          href={`tel:${emergencyNumber}`}
          className={`${BTN_EMERGENCY} min-h-[48px] w-full text-sm`}
        >
          <Phone className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Call {emergencyNumber}</span>
        </a>
      </div>
    );
  }

  return (
    <button
      ref={triggerBtnRef}
      type="button"
      disabled={disabled}
      onClick={startCountdown}
      aria-label={`Send SOS alert (${countdownSeconds}-second cancelable countdown)`}
      className="flex min-h-[184px] w-full flex-col items-center justify-center gap-3 rounded-[14px] border-2 border-sr-emergency-ring bg-sr-emergency p-6 text-center text-sr-emergency-ink ring-2 ring-inset ring-white hover:bg-sr-emergency-hover disabled:cursor-not-allowed disabled:opacity-60 dark:ring-0"
    >
      <img
        src={sosButtonMark}
        alt=""
        width={56}
        height={56}
        decoding="async"
        className="h-14 w-14 shrink-0"
      />
      <strong className="text-2xl font-bold tracking-wide">Send SOS</strong>
      <span className="max-w-xs text-sm font-medium text-sr-emergency-ink/95 [overflow-wrap:anywhere]">
        {isOffline
          ? offlineHint ??
            'Offline — saves SOS locally for retry when signal returns. Call 112 for urgent help.'
          : `Starts a ${countdownSeconds}-second countdown. You can cancel or tap Send SOS now immediately.`}
      </span>
    </button>
  );
}
