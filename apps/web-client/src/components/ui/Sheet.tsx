import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useOverlayHistory } from '../../lib/historyStack';

export type SheetDetent = 'medium' | 'large';

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const EDGE_GUARD_PX = 20;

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

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.hasAttribute('disabled') && isElementVisible(el, container)
  );
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

export function Sheet({
  open,
  onClose,
  title,
  ariaLabel,
  initialDetent = 'medium',
  enableDetents = true,
  desktopCentered = false,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  ariaLabel?: string;
  initialDetent?: SheetDetent;
  enableDetents?: boolean;
  desktopCentered?: boolean;
  children: ReactNode;
}) {
  const headingId = useId();
  const sheetRef = useRef<HTMLElement | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const initialDetentRef = useRef(initialDetent);
  initialDetentRef.current = initialDetent;
  const [detent, setDetent] = useState<SheetDetent>(initialDetent);
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [rendered, setRendered] = useState(open);
  const [exiting, setExiting] = useState(false);
  const exitTimerRef = useRef<number | null>(null);
  const dragStartRef = useRef<{ pointerId: number; startY: number; startX: number; active: boolean } | null>(null);

  useOverlayHistory(open, 'sheet', () => onCloseRef.current());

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
    setDetent(initialDetentRef.current);
    setDragY(0);
    setIsDragging(false);
    triggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !sheetRef.current) return;
      const focusables = getFocusableElements(sheetRef.current);
      if (focusables.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      const activeEl = document.activeElement;
      if (event.shiftKey && (activeEl === first || activeEl === sheetRef.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && activeEl === last) {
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
      const sheet = sheetRef.current;
      if (!sheet) return;
      if (sheet.contains(document.activeElement)) return;
      const focusables = getFocusableElements(sheet);
      (focusables[0] ?? sheet).focus();
    });
    return () => {
      window.cancelAnimationFrame(frame);
    };
  }, [open, rendered]);

  if (!rendered) return null;

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    // Never capture drags inside the leading 20px edge (protects iOS swipe-back)
    if (event.clientX <= EDGE_GUARD_PX) return;
    dragStartRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startX: event.clientX,
      active: true,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setIsDragging(true);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = dragStartRef.current;
    if (!state || !state.active || state.pointerId !== event.pointerId) return;
    const deltaY = event.clientY - state.startY;
    // Rubber-band slightly upward, 1:1 downward
    setDragY(deltaY < 0 ? Math.max(-44, deltaY * 0.28) : deltaY);
  };

  const finishDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = dragStartRef.current;
    if (!state || state.pointerId !== event.pointerId) return;
    const deltaY = event.clientY - state.startY;
    dragStartRef.current = null;
    setIsDragging(false);

    if (deltaY > 110) {
      if (enableDetents && detent === 'large') {
        setDetent('medium');
        setDragY(0);
      } else {
        setDragY(0);
        onClose();
      }
      return;
    }
    if (enableDetents && deltaY < -70 && detent === 'medium') {
      setDetent('large');
      setDragY(0);
      return;
    }
    setDragY(0);
  };

  const maxHeightClass = enableDetents
    ? detent === 'large'
      ? 'max-h-[90dvh]'
      : 'max-h-[62dvh]'
    : 'max-h-[85dvh]';

  const transitionStyle =
    isDragging || prefersReducedMotion()
      ? 'none'
      : 'transform var(--motion-sheet, 280ms) var(--ease-spring, cubic-bezier(0.22, 1, 0.36, 1)), opacity var(--motion-sheet, 280ms) var(--ease-spring, cubic-bezier(0.22, 1, 0.36, 1))';

  return (
    <div
      className={`fixed inset-0 z-50 flex items-end justify-center ${desktopCentered ? 'sm:items-center sm:p-4' : 'lg:hidden'}`}
      role="presentation"
    >
      <div
        aria-hidden="true"
        onClick={onClose}
        className={`absolute inset-0 bg-black/55 ${exiting ? 'sr-backdrop-exit' : 'sr-backdrop-enter'}`}
      />
      <section
        ref={sheetRef}
        role={exiting ? undefined : 'dialog'}
        aria-modal={exiting ? undefined : 'true'}
        aria-hidden={exiting ? true : undefined}
        data-state={exiting ? 'exiting' : 'open'}
        aria-labelledby={!exiting && title ? headingId : undefined}
        aria-label={!exiting && !title ? ariaLabel : undefined}
        tabIndex={-1}
        style={{
          transform: dragY !== 0 ? `translateY(${dragY}px)` : undefined,
          transition: transitionStyle,
        }}
        className={`sr-material-sheet relative z-10 flex w-full flex-col overflow-hidden rounded-t-[14px] border-t border-sr-border-card shadow-2xl outline-none ${maxHeightClass} ${
          exiting ? 'sr-sheet-exit pointer-events-none' : 'sr-sheet-enter'
        } ${desktopCentered ? 'sm:max-w-md sm:rounded-[14px] sm:border' : ''}`}
      >
        {/* Drag grabber header — toggles medium/large detent on tap or drags to resize/dismiss */}
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          className={`shrink-0 cursor-grab select-none touch-none px-5 pt-2.5 ${title ? 'pb-3' : 'pb-1'} ${
            desktopCentered ? 'sm:cursor-default sm:touch-auto' : ''
          }`}
        >
          <div
            className={`mx-auto mb-2.5 flex justify-center ${desktopCentered ? 'sm:hidden' : ''}`}
          >
            {enableDetents ? (
              <button
                type="button"
                aria-label={detent === 'large' ? 'Shrink sheet' : 'Expand sheet'}
                onClick={() => setDetent((cur) => (cur === 'large' ? 'medium' : 'large'))}
                className="-my-2.5 flex min-h-[44px] min-w-[72px] items-center justify-center rounded-full focus-visible:outline-2"
              >
                <span className="block h-1.5 w-10 rounded-full bg-sr-border-subtle dark:bg-sr-border-card" />
              </button>
            ) : (
              <span
                aria-hidden="true"
                className="block h-1.5 w-10 rounded-full bg-sr-border-subtle dark:bg-sr-border-card"
              />
            )}
          </div>
          {title && (
            <div className="flex items-center justify-between gap-3">
              <h2 id={headingId} className="text-base font-bold tracking-tight text-sr-ink [overflow-wrap:anywhere]">
                {title}
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={onClose}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] border-[1.5px] border-sr-border-control bg-sr-inset text-sr-ink hover:bg-sr-surface"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        <div className="overscroll-contain-sheet flex-1 overflow-y-auto pr-[max(1.25rem,env(safe-area-inset-right))] pb-[max(1.5rem,env(safe-area-inset-bottom))] pl-[max(1.25rem,env(safe-area-inset-left))]">
          {children}
        </div>
      </section>
    </div>
  );
}
