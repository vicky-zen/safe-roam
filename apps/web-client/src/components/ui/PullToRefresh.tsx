import { useRef, useState, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';

const EDGE_GUARD_PX = 20;
const TRIGGER_DISTANCE_PX = 64;
const MAX_PULL_PX = 88;

/**
 * Safe top-of-scroll PullToRefresh container.
 * Only activates when window.scrollY <= 0 and dragging downward outside the leading 20px edge.
 * Never attach on Home active journey/SOS, Auth forms, or modal sheets.
 */
export function PullToRefresh({
  onRefresh,
  children,
}: {
  onRefresh: () => Promise<void> | void;
  children: ReactNode;
}) {
  const [pullPx, setPullPx] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const startRef = useRef<{ y: number; x: number; active: boolean } | null>(null);

  const onTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    if (refreshing || window.scrollY > 0) return;
    const touch = event.touches[0];
    if (!touch || touch.clientX <= EDGE_GUARD_PX) return;
    startRef.current = { y: touch.clientY, x: touch.clientX, active: true };
  };

  const onTouchMove = (event: React.TouchEvent<HTMLDivElement>) => {
    const state = startRef.current;
    const touch = event.touches[0];
    if (!state || !state.active || !touch || refreshing) return;
    if (window.scrollY > 0) {
      startRef.current = null;
      setPullPx(0);
      return;
    }
    const dy = touch.clientY - state.y;
    const dx = touch.clientX - state.x;
    if (dy <= 0 || Math.abs(dx) > Math.abs(dy)) {
      if (pullPx > 0) setPullPx(0);
      return;
    }
    setPullPx(Math.min(MAX_PULL_PX, Math.round(dy * 0.55)));
  };

  const onTouchEnd = () => {
    const state = startRef.current;
    startRef.current = null;
    if (!state || refreshing) {
      setPullPx(0);
      return;
    }
    if (pullPx >= TRIGGER_DISTANCE_PX) {
      setRefreshing(true);
      setPullPx(44);
      Promise.resolve(onRefresh())
        .catch(() => undefined)
        .finally(() => {
          setRefreshing(false);
          setPullPx(0);
        });
    } else {
      setPullPx(0);
    }
  };

  const visible = pullPx > 4 || refreshing;
  const ready = pullPx >= TRIGGER_DISTANCE_PX;

  return (
    <div
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onTouchEnd}
      className="relative"
    >
      <div
        aria-live="polite"
        style={{
          opacity: visible ? Math.min(1, pullPx / 44) : 0,
          transform: `translateY(${visible ? Math.max(0, pullPx - 40) : -24}px)`,
          transition: startRef.current ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease',
        }}
        className="pointer-events-none flex h-0 items-start justify-center overflow-visible"
      >
        <div className="inline-flex items-center gap-2 rounded-full border border-sr-border-control bg-sr-surface px-3 py-1.5 text-xs font-bold text-sr-ink shadow-sm">
          <RefreshCw
            className={`h-3.5 w-3.5 text-sr-ink-secondary ${refreshing ? 'animate-spin' : ''}`}
            style={{
              transform: !refreshing ? `rotate(${Math.min(180, pullPx * 2.6)}deg)` : undefined,
            }}
            aria-hidden="true"
          />
          <span>
            {refreshing ? 'Refreshing…' : ready ? 'Release to refresh' : 'Pull to refresh'}
          </span>
        </div>
      </div>

      <div
        style={{
          transform: pullPx > 0 ? `translateY(${pullPx}px)` : undefined,
          transition: startRef.current ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        {children}
      </div>
    </div>
  );
}
