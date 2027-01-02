import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Check, LoaderCircle, Lock, RefreshCw, ShieldAlert } from 'lucide-react';
import {
  establishPqcSession,
  getPqcState,
  rotatePqcSession,
  subscribePqcState,
  type PqcCipherMode,
} from '../lib/quantumCrypto';

const CIPHER_OPTIONS: Array<{ mode: PqcCipherMode; title: string; subtitle: string }> = [
  {
    mode: 'ML-KEM-768+AES-256-GCM',
    title: 'ML-KEM-768 + AES-256-GCM',
    subtitle: 'NIST FIPS 203 · Level 3 (Balanced)',
  },
  {
    mode: 'ML-KEM-1024+AES-256-GCM',
    title: 'ML-KEM-1024 + AES-256-GCM',
    subtitle: 'NIST FIPS 203 · Level 5 (Maximum)',
  },
];

export function usePqcSession() {
  const pqc = useSyncExternalStore(subscribePqcState, getPqcState, getPqcState);
  useEffect(() => {
    void establishPqcSession();
  }, []);
  return pqc;
}

/**
 * Simplified single-status header control.
 * Shows "Protected" ONLY when the session handshake is verified active with a keyId;
 * falls back to neutral "Standard protection" otherwise. No cluttered hover tooltip.
 */
export function QuantumCipherBadge({ compact = false }: { compact?: boolean }) {
  const pqc = usePqcSession();
  const [open, setOpen] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const updatePosition = useCallback(() => {
    const btn = btnRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 16;
    const popoverWidth = Math.max(240, Math.min(vw >= 640 ? 340 : 320, vw - margin * 2));
    const measuredHeight = popoverRef.current?.offsetHeight ?? 380;
    const clampedHeight = Math.min(measuredHeight, Math.max(220, vh - margin * 2));
    const spaceBelow = vh - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const placeAbove = spaceBelow < clampedHeight && spaceAbove > spaceBelow;
    const left = Math.max(margin, Math.min(rect.right - popoverWidth, vw - popoverWidth - margin));
    const rawTop = placeAbove ? rect.top - 8 - clampedHeight : rect.bottom + 8;
    const top = Math.max(margin, Math.min(rawTop, vh - clampedHeight - margin));
    setPos((prev) =>
      prev && prev.top === top && prev.left === left && prev.width === popoverWidth
        ? prev
        : { top, left, width: popoverWidth }
    );
  }, []);

  const hasPos = pos !== null;
  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    updatePosition();
  }, [open, hasPos, updatePosition, pqc.error, pqc.status]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent | TouchEvent) {
      const target = event.target as Node;
      const inBtn = btnRef.current?.contains(target) ?? false;
      const inPopover = popoverRef.current?.contains(target) ?? false;
      if (!inBtn && !inPopover) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
        btnRef.current?.focus();
      }
    }
    function onViewportChange() {
      updatePosition();
    }
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [open, updatePosition]);

  async function handleSelectMode(mode: PqcCipherMode) {
    setRotating(true);
    try {
      await rotatePqcSession(mode);
    } finally {
      setRotating(false);
    }
  }

  async function handleRotate() {
    setRotating(true);
    try {
      await rotatePqcSession(pqc.mode);
    } finally {
      setRotating(false);
    }
  }

  const isActive = pqc.status === 'active' && Boolean(pqc.keyId) && Boolean(pqc.establishedAt);
  const isNegotiating = pqc.status === 'negotiating' || rotating;
  const statusLabel = isNegotiating ? 'Checking…' : isActive ? 'Protected' : 'Standard protection';

  const popover =
    open && pos ? (
      <div
        ref={popoverRef}
        role="dialog"
        aria-label="Session encryption details"
        style={{ top: pos.top, left: pos.left, width: pos.width }}
        className="sr-menu-enter fixed z-50 max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-[14px] border border-sr-border-card bg-sr-surface-elevated p-4 shadow-xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-sr-border-subtle pb-3">
          <div className="min-w-0">
            <p className="text-sm font-bold text-sr-ink [overflow-wrap:anywhere]">Connection security</p>
            <p className="mt-0.5 text-xs text-sr-ink-muted [overflow-wrap:anywhere]">
              {isActive
                ? 'Quantum Encrypted · Verified session key active'
                : 'Standard protection · Not Quantum-Safe'}
            </p>
          </div>
          <span
            className={`shrink-0 text-xs font-bold ${
              isActive ? 'text-sr-success-soft-ink' : 'text-sr-ink-secondary'
            }`}
          >
            {isActive ? 'Verified' : isNegotiating ? 'Syncing' : 'Standard'}
          </span>
        </div>

        <dl className="mt-3 space-y-2 text-xs">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <dt className="text-sr-ink-muted">Active mode</dt>
            <dd className="min-w-0 text-right font-mono font-semibold text-sr-ink [overflow-wrap:anywhere]">
              {isActive ? pqc.cipherLabel : 'Standard protection'}
            </dd>
          </div>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <dt className="text-sr-ink-muted">Key fingerprint</dt>
            <dd className="min-w-0 text-right font-mono font-semibold text-sr-ink tabular [overflow-wrap:anywhere]">
              {pqc.fingerprint ?? 'Not active'}
            </dd>
          </div>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <dt className="text-sr-ink-muted">Session key ID</dt>
            <dd className="min-w-0 text-right font-mono text-sr-ink-secondary tabular [overflow-wrap:anywhere]">{pqc.keyId ?? '—'}</dd>
          </div>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <dt className="text-sr-ink-muted">Protected payloads</dt>
            <dd className="font-mono font-semibold text-sr-ink tabular">{pqc.encryptedCount}</dd>
          </div>
        </dl>

        {pqc.error && (
          <p className="mt-3 rounded-[10px] border border-sr-emergency-ring bg-sr-emergency-soft px-3 py-2 text-xs text-sr-emergency-soft-ink [overflow-wrap:anywhere]">
            {pqc.error}
          </p>
        )}

        <div className="mt-3.5 space-y-2 border-t border-sr-border-subtle pt-3">
          <p className="text-xs font-bold text-sr-ink-secondary">Key mode</p>
          {CIPHER_OPTIONS.map((option) => {
            const selected = pqc.mode === option.mode && isActive;
            return (
              <button
                key={option.mode}
                type="button"
                disabled={rotating}
                onClick={() => void handleSelectMode(option.mode)}
                className={`sr-press flex min-h-[44px] w-full items-center justify-between gap-2 rounded-[10px] border-[1.5px] px-3 py-2 text-left transition-colors ${
                  selected
                    ? 'border-sr-success bg-sr-success-soft text-sr-success-soft-ink'
                    : 'border-sr-border-control bg-sr-canvas text-sr-ink hover:bg-sr-inset'
                }`}
              >
                <div className="min-w-0">
                  <p className="font-mono text-xs font-bold [overflow-wrap:anywhere]">{option.title}</p>
                  <p className="text-xs text-sr-ink-muted [overflow-wrap:anywhere]">{option.subtitle}</p>
                </div>
                {selected && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          disabled={rotating}
          onClick={() => void handleRotate()}
          className="sr-press mt-3 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[10px] border-[1.5px] border-sr-border-control bg-sr-surface px-3 py-2 text-xs font-bold text-sr-ink transition-colors hover:bg-sr-inset disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${rotating ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>{rotating ? 'Rotating session key…' : 'Rotate session key'}</span>
        </button>
      </div>
    ) : null;

  return (
    <div className="relative">
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`Connection security status: ${statusLabel}. Open encryption details.`}
        className={`sr-press inline-flex min-h-[44px] items-center gap-1.5 rounded-full border-[1.5px] px-3 py-1.5 text-center text-xs font-bold leading-tight transition-colors ${
          isActive
            ? 'border-sr-success bg-sr-success-soft text-sr-success-soft-ink hover:opacity-90'
            : 'border-sr-border-control bg-sr-inset text-sr-ink-secondary hover:bg-sr-surface'
        }`}
      >
        {isNegotiating ? (
          <LoaderCircle className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
        ) : isActive ? (
          <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        )}
        <span className="[overflow-wrap:anywhere]">
          {compact && statusLabel === 'Standard protection' ? 'Standard' : statusLabel}
        </span>
      </button>

      {popover && (typeof document !== 'undefined' ? createPortal(popover, document.body) : popover)}
    </div>
  );
}
