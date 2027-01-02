import { useRef, useState, type ReactNode } from 'react';

const EDGE_GUARD_PX = 20;
const ACTION_WIDTH_PX = 88;

export interface SwipeAction {
  label: string;
  onAction: () => void;
  ariaLabel?: string;
}

/**
 * Opt-in horizontal swipe-to-reveal trailing actions.
 * - Ignores drags starting inside the leading 20px edge to preserve iOS swipe-back.
 * - Always keep visible button / ContextMenu alternatives inside `children` for keyboard & SR users.
 */
export function SwipeRow({
  actions,
  disabled = false,
  className = '',
  children,
}: {
  actions: SwipeAction[];
  disabled?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const [offsetX, setOffsetX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    baseOffset: number;
    locked: 'horizontal' | 'vertical' | null;
  } | null>(null);

  const maxReveal = actions.length * ACTION_WIDTH_PX;
  if (actions.length === 0 || disabled) {
    return <div className={className}>{children}</div>;
  }

  const onTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    const touch = event.touches[0];
    if (!touch) return;
    // Never intercept leading edge gesture (protects iOS swipe-back)
    if (touch.clientX <= EDGE_GUARD_PX) return;
    dragRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      baseOffset: offsetX,
      locked: null,
    };
  };

  const onTouchMove = (event: React.TouchEvent<HTMLDivElement>) => {
    const state = dragRef.current;
    const touch = event.touches[0];
    if (!state || !touch) return;
    const dx = touch.clientX - state.startX;
    const dy = touch.clientY - state.startY;

    if (!state.locked) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      state.locked = Math.abs(dx) > Math.abs(dy) * 1.25 ? 'horizontal' : 'vertical';
      if (state.locked === 'horizontal') {
        setDragging(true);
      }
    }

    if (state.locked !== 'horizontal') return;
    const raw = state.baseOffset + dx;
    // Allow trailing swipe (negative X) up to maxReveal with slight rubber-band
    const clamped = raw > 0 ? 0 : Math.max(-(maxReveal + 24), raw);
    setOffsetX(clamped);
  };

  const onTouchEnd = () => {
    const state = dragRef.current;
    dragRef.current = null;
    setDragging(false);
    if (!state || state.locked !== 'horizontal') return;
    if (Math.abs(offsetX) >= Math.min(56, maxReveal * 0.45)) {
      setOffsetX(-maxReveal);
    } else {
      setOffsetX(0);
    }
  };

  return (
    <div className={`relative overflow-hidden ${className}`}>
      {/* Trailing actions tray */}
      <div
        className="absolute inset-y-0 right-0 flex items-stretch"
        aria-hidden={offsetX === 0}
      >
        {actions.map((action) => (
          <button
            key={action.label}
            type="button"
            tabIndex={offsetX === 0 ? -1 : 0}
            aria-label={action.ariaLabel ?? action.label}
            onClick={() => {
              setOffsetX(0);
              action.onAction();
            }}
            style={{ width: `${ACTION_WIDTH_PX}px` }}
            className="flex min-h-[44px] flex-col items-center justify-center border-l border-sr-border-control bg-sr-inset px-2 text-xs font-bold text-sr-ink transition-colors hover:bg-sr-border-subtle"
          >
            <span>{action.label}</span>
          </button>
        ))}
      </div>

      {/* Foreground content slides left via compositor transform */}
      <div
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchEnd}
        style={{
          transform: offsetX !== 0 ? `translateX(${offsetX}px)` : undefined,
          transition: dragging ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        className="relative z-10 bg-sr-surface"
      >
        {children}
      </div>
    </div>
  );
}
