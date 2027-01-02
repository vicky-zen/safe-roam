import { useEffect, useId, useRef, useState } from 'react';
import { useOverlayHistory } from '../../lib/historyStack';

const FOCUSABLE_SELECTOR = 'button:not([disabled])';

function isElementVisible(el: HTMLElement, container: HTMLElement): boolean {
  let current: HTMLElement | null = el;
  while (current) {
    if (current.hasAttribute('hidden') || current.getAttribute('aria-hidden') === 'true') {
      return false;
    }
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      const style = window.getComputedStyle(current);
      if (style.display === 'none' || style.visibility === 'hidden') {
        return false;
      }
    }
    if (current === container) break;
    current = current.parentElement;
  }
  return true;
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

export function ActionSheet({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel = 'Cancel',
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const titleId = useId();
  const messageId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const desktopCancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const mobileCancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const [rendered, setRendered] = useState(open);
  const [exiting, setExiting] = useState(false);
  const exitTimerRef = useRef<number | null>(null);

  useOverlayHistory(open, 'action-sheet', () => {
    if (!busyRef.current) onCancelRef.current();
  });

  useEffect(() => {
    if (open) {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
      setExiting(false);
      setRendered(true);
      return;
    }
    if (!rendered) return;
    if (prefersReducedMotion()) {
      setExiting(false);
      setRendered(false);
      return;
    }
    setExiting(true);
    exitTimerRef.current = window.setTimeout(() => {
      exitTimerRef.current = null;
      setExiting(false);
      setRendered(false);
    }, 200);
    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
    };
  }, [open, rendered]);

  useEffect(() => {
    if (!open) return;
    triggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!busyRef.current) onCancelRef.current();
        return;
      }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const dialog = dialogRef.current;
      const buttons = Array.from(dialog.querySelectorAll<HTMLButtonElement>(FOCUSABLE_SELECTOR)).filter(
        (btn) => isElementVisible(btn, dialog)
      );
      if (buttons.length === 0) return;
      const first = buttons[0]!;
      const last = buttons[buttons.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      if (triggerRef.current && triggerRef.current.isConnected) {
        triggerRef.current.focus();
      }
    };
  }, [open]);

  useEffect(() => {
    if (!open || !rendered) return;
    const frame = window.requestAnimationFrame(() => {
      const dialog = dialogRef.current;
      if (!dialog) return;
      if (dialog.contains(document.activeElement)) return;
      const candidates = [desktopCancelBtnRef.current, mobileCancelBtnRef.current].filter(
        (btn): btn is HTMLButtonElement => Boolean(btn)
      );
      const visibleCancel = candidates.find((btn) => isElementVisible(btn, dialog));
      (visibleCancel ?? candidates[0])?.focus();
    });
    return () => {
      window.cancelAnimationFrame(frame);
    };
  }, [open, rendered]);

  if (!rendered) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center pt-[max(1rem,env(safe-area-inset-top))] pr-[max(0.75rem,env(safe-area-inset-right))] pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] sm:items-center sm:p-4"
      role="presentation"
    >
      <div
        aria-hidden="true"
        onClick={() => {
          if (!busy) onCancel();
        }}
        className={`absolute inset-0 bg-black/55 ${exiting ? 'sr-backdrop-exit' : 'sr-backdrop-enter'}`}
      />
      <div
        ref={dialogRef}
        role={exiting ? undefined : 'alertdialog'}
        aria-modal={exiting ? undefined : 'true'}
        aria-hidden={exiting ? true : undefined}
        data-state={exiting ? 'exiting' : 'open'}
        aria-labelledby={exiting ? undefined : titleId}
        aria-describedby={exiting ? undefined : messageId}
        className={`relative z-10 w-full max-w-sm space-y-2.5 sm:space-y-0 ${
          exiting ? 'sr-dialog-exit pointer-events-none' : 'sr-dialog-enter'
        }`}
      >
        <div className="overflow-hidden rounded-[14px] border border-sr-border-card bg-sr-surface-elevated shadow-2xl">
          <div className="px-5 pt-5 pb-4 text-center sm:text-left">
            <h2 id={titleId} className="text-base font-bold tracking-tight text-sr-ink [overflow-wrap:anywhere]">
              {title}
            </h2>
            <p id={messageId} className="mt-1.5 text-sm leading-relaxed text-sr-ink-muted [overflow-wrap:anywhere]">
              {message}
            </p>
          </div>
          {/* Plain text-style destructive button — NOT filled red (red reserved for SOS & Call 112) */}
          <div className="border-t border-sr-border-subtle sm:flex sm:flex-row-reverse sm:divide-x-0">
            <button
              type="button"
              disabled={busy}
              onClick={onConfirm}
              className="flex min-h-[48px] w-full items-center justify-center px-5 py-3 text-sm font-bold text-sr-ink underline decoration-sr-border-control underline-offset-4 transition-colors hover:bg-sr-inset disabled:cursor-not-allowed disabled:opacity-50 sm:flex-1"
            >
              {busy ? 'Working…' : confirmLabel}
            </button>
            <button
              ref={desktopCancelBtnRef}
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="hidden min-h-[48px] w-full items-center justify-center border-r border-sr-border-subtle px-5 py-3 text-sm font-bold text-sr-ink-secondary transition-colors hover:bg-sr-inset disabled:opacity-50 sm:flex sm:flex-1"
            >
              {cancelLabel}
            </button>
          </div>
        </div>

        {/* Separated Cancel card on mobile — native action sheet rhythm */}
        <button
          ref={mobileCancelBtnRef}
          type="button"
          disabled={busy}
          onClick={onCancel}
          className="flex min-h-[48px] w-full items-center justify-center rounded-[14px] border-[1.5px] border-sr-border-control bg-sr-surface-elevated px-5 py-3 text-sm font-bold text-sr-ink shadow-xl transition-colors hover:bg-sr-inset disabled:opacity-50 sm:hidden"
        >
          {cancelLabel}
        </button>
      </div>
    </div>
  );
}
