import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal, type LucideIcon } from 'lucide-react';

export interface ContextMenuItem {
  label: string;
  icon?: LucideIcon;
  onSelect: () => void;
  disabled?: boolean;
}

export function ContextMenu({
  ariaLabel,
  items,
  disabled = false,
}: {
  ariaLabel: string;
  items: ContextMenuItem[];
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; placeAbove: boolean } | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const updatePosition = () => {
    const btn = buttonRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const menuWidth = 196;
    const estimatedHeight = items.length * 44 + 12;
    const spaceBelow = window.innerHeight - rect.bottom;
    const placeAbove = spaceBelow < estimatedHeight && rect.top > estimatedHeight;
    const left = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8));
    const top = placeAbove ? rect.top - 6 : rect.bottom + 6;
    setPos({ top, left, placeAbove });
  };

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    updatePosition();
  }, [open, items.length]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      if (
        buttonRef.current &&
        !buttonRef.current.contains(target) &&
        menuRef.current &&
        !menuRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    const handleScrollOrResize = () => {
      setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    const frame = window.requestAnimationFrame(() => {
      itemRefs.current.find((el) => el && !el.disabled)?.focus();
    });
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [open]);

  const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      for (let i = 1; i <= items.length; i += 1) {
        const candidate = itemRefs.current[(idx + i) % items.length];
        if (candidate && !candidate.disabled) {
          candidate.focus();
          break;
        }
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      for (let i = 1; i <= items.length; i += 1) {
        const candidate = itemRefs.current[(idx - i + items.length) % items.length];
        if (candidate && !candidate.disabled) {
          candidate.focus();
          break;
        }
      }
    }
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((cur) => !cur)}
        className="sr-press flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] border-[1.5px] border-sr-border-control bg-sr-surface text-sr-ink transition-[background-color,transform] hover:bg-sr-inset disabled:opacity-50"
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
      </button>

      {open &&
        pos &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{
              position: 'fixed',
              top: `${pos.top}px`,
              left: `${pos.left}px`,
              transform: pos.placeAbove ? 'translateY(-100%)' : undefined,
              transformOrigin: pos.placeAbove ? 'bottom right' : 'top right',
              width: '196px',
            }}
            className="sr-menu-enter z-50 overflow-hidden rounded-[14px] border border-sr-border-card bg-sr-surface-elevated p-1 shadow-xl"
          >
            {items.map((item, idx) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.label}
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  onKeyDown={(e) => handleMenuKeyDown(e, idx)}
                  onClick={() => {
                    setOpen(false);
                    item.onSelect();
                  }}
                  className="flex min-h-[44px] w-full items-center gap-2.5 rounded-[10px] px-3 py-2 text-left text-sm font-semibold text-sr-ink transition-colors hover:bg-sr-inset disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {Icon && <Icon className="h-4 w-4 shrink-0 text-sr-ink-secondary" aria-hidden="true" />}
                  <span className="min-w-0 [overflow-wrap:anywhere]">{item.label}</span>
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}
