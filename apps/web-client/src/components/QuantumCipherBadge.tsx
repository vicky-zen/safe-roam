import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Check, ChevronDown, LoaderCircle, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';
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
    subtitle: 'NIST FIPS 203 · Security Level 3 (Balanced)',
  },
  {
    mode: 'ML-KEM-1024+AES-256-GCM',
    title: 'ML-KEM-1024 + AES-256-GCM',
    subtitle: 'NIST FIPS 203 · Security Level 5 (Maximum)',
  },
];

const CIPHER_SPECS: Record<
  PqcCipherMode | 'fallback',
  {
    kem: string;
    keySizes: string;
    kdf: string;
    aead: string;
    securityLevel: string;
    forwardSecrecy: string;
  }
> = {
  'ML-KEM-768+AES-256-GCM': {
    kem: 'ML-KEM-768 (NIST FIPS 203)',
    keySizes: '1,184 B key · 1,088 B ciphertext',
    kdf: 'HKDF-SHA-256 (256-bit)',
    aead: 'AES-256-GCM (96-bit IV · 128-bit tag)',
    securityLevel: 'NIST Level 3 (192-bit eq.)',
    forwardSecrecy: 'Ephemeral one-time ML-KEM',
  },
  'ML-KEM-1024+AES-256-GCM': {
    kem: 'ML-KEM-1024 (NIST FIPS 203)',
    keySizes: '1,568 B key · 1,568 B ciphertext',
    kdf: 'HKDF-SHA-256 (256-bit)',
    aead: 'AES-256-GCM (96-bit IV · 128-bit tag)',
    securityLevel: 'NIST Level 5 (256-bit eq.)',
    forwardSecrecy: 'Ephemeral one-time ML-KEM',
  },
  fallback: {
    kem: 'Classical TLS 1.3 transport',
    keySizes: 'Standard ECDHE key exchange',
    kdf: 'WebCrypto session key',
    aead: 'AES-256-GCM (128-bit auth tag)',
    securityLevel: 'Classical fallback mode',
    forwardSecrecy: 'Transport-level ephemeral',
  },
};

export function usePqcSession() {
  const pqc = useSyncExternalStore(subscribePqcState, getPqcState, getPqcState);
  useEffect(() => {
    void establishPqcSession();
  }, []);
  return pqc;
}

export function QuantumCipherBadge({ compact = false }: { compact?: boolean }) {
  const pqc = usePqcSession();
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [rotating, setRotating] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const tooltipId = compact ? 'pqc-spec-tooltip-compact' : 'pqc-spec-tooltip';

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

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

  const isActive = pqc.status === 'active';
  const isNegotiating = pqc.status === 'negotiating' || rotating;
  const showTooltip = hovered && !open;
  const activeSpecs = pqc.status === 'fallback' ? CIPHER_SPECS.fallback : CIPHER_SPECS[pqc.mode];

  const shortCipher =
    pqc.status === 'fallback'
      ? 'AES-256-GCM'
      : pqc.mode === 'ML-KEM-1024+AES-256-GCM'
      ? 'ML-KEM-1024 · AES-256-GCM'
      : 'ML-KEM-768 · AES-256-GCM';

  return (
    <div
      ref={containerRef}
      className="relative"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        type="button"
        onClick={() => {
          setOpen((prev) => !prev);
          setHovered(false);
        }}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-describedby={showTooltip ? tooltipId : undefined}
        aria-label={`Quantum-resistant encryption status: ${isActive ? 'Active' : isNegotiating ? 'Negotiating' : 'Fallback'}, cipher mode ${pqc.cipherLabel}`}
        className={`inline-flex min-h-[38px] items-center gap-2 rounded-xl border px-3 py-1.5 text-left transition-all ${
          isActive
            ? 'animate-pqc-breathe border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46] hover:bg-[#D1FAE5]'
            : isNegotiating
            ? 'border-[#E4DFD7] bg-white text-[#4C5260] hover:bg-[#F5F2EE]'
            : 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E] hover:bg-[#FEF3C7]'
        }`}
      >
        <span className="relative flex h-5 w-5 shrink-0 items-center justify-center">
          {isActive && (
            <span
              aria-hidden="true"
              className="animate-pulse-ring pointer-events-none absolute inset-0 rounded-full border border-[#0F9D68]/55 bg-[#0F9D68]/15"
            />
          )}
          {isNegotiating ? (
            <LoaderCircle className="relative h-3.5 w-3.5 shrink-0 animate-spin text-[#4C5260]" />
          ) : isActive ? (
            <ShieldCheck className="relative h-3.5 w-3.5 shrink-0 text-[#0F9D68]" />
          ) : (
            <ShieldAlert className="relative h-3.5 w-3.5 shrink-0 text-[#D97706]" />
          )}
        </span>

        <span className="flex flex-col leading-tight">
          <span className="flex items-center gap-1.5 text-[11px] font-bold tracking-tight">
            <span>{isNegotiating ? 'Negotiating PQC…' : isActive ? 'Quantum-Resistant' : 'Classical Fallback'}</span>
            {isActive && (
              <span className="relative flex h-1.5 w-1.5" aria-hidden="true">
                <span className="animate-pulse-ring absolute inline-flex h-full w-full rounded-full bg-[#0F9D68]/70" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-[#0F9D68]" />
              </span>
            )}
          </span>
          {!compact && (
            <span className="hidden font-mono text-[10px] font-medium opacity-85 md:inline tabular">
              {shortCipher}
            </span>
          )}
        </span>
        <ChevronDown className={`h-3.5 w-3.5 shrink-0 opacity-70 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {showTooltip && (
        <div
          id={tooltipId}
          role="tooltip"
          className="animate-fade-up pointer-events-none absolute right-0 top-[calc(100%+10px)] z-50 w-[290px] rounded-xl border border-white/10 bg-[#111318] p-3.5 text-white shadow-[0_18px_40px_-12px_rgba(17,19,24,0.45)] sm:w-[310px]"
        >
          <span
            aria-hidden="true"
            className="absolute -top-1.5 right-6 h-3 w-3 rotate-45 border-l border-t border-white/10 bg-[#111318]"
          />
          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
            <span className="text-[11px] font-bold tracking-tight text-white">Active Cipher Specifications</span>
            <span
              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${
                isActive
                  ? 'bg-[#0F9D68]/20 text-[#6EE7B7]'
                  : isNegotiating
                  ? 'bg-white/10 text-[#D1D5DB]'
                  : 'bg-[#D97706]/20 text-[#FCD34D]'
              }`}
            >
              {isActive ? 'PQC Active' : isNegotiating ? 'Syncing' : 'Fallback'}
            </span>
          </div>

          <dl className="mt-2.5 space-y-1.5 text-[11px]">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="shrink-0 text-[#9CA3AF]">KEM</dt>
              <dd className="text-right font-mono text-[10.5px] font-semibold text-white">{activeSpecs.kem}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="shrink-0 text-[#9CA3AF]">Cipher</dt>
              <dd className="text-right font-mono text-[10.5px] font-semibold text-white">{activeSpecs.aead}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="shrink-0 text-[#9CA3AF]">Key Derivation</dt>
              <dd className="text-right font-mono text-[10.5px] text-[#E5E7EB]">{activeSpecs.kdf}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="shrink-0 text-[#9CA3AF]">Parameters</dt>
              <dd className="text-right font-mono text-[10.5px] text-[#E5E7EB]">{activeSpecs.keySizes}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="shrink-0 text-[#9CA3AF]">Strength</dt>
              <dd className="text-right text-[10.5px] font-medium text-[#6EE7B7]">{activeSpecs.securityLevel}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="shrink-0 text-[#9CA3AF]">Secrecy</dt>
              <dd className="text-right text-[10.5px] text-[#E5E7EB]">{activeSpecs.forwardSecrecy}</dd>
            </div>
            {pqc.fingerprint && (
              <div className="flex items-baseline justify-between gap-3 border-t border-white/10 pt-1.5">
                <dt className="shrink-0 text-[#9CA3AF]">Fingerprint</dt>
                <dd className="text-right font-mono text-[10.5px] font-semibold text-white tabular">
                  {pqc.fingerprint}
                </dd>
              </div>
            )}
          </dl>

          <p className="mt-2.5 border-t border-white/10 pt-2 text-[10px] text-[#9CA3AF]">
            Click to switch ML-KEM level or rotate ephemeral session key.
          </p>
        </div>
      )}

      {open && (
        <div
          role="dialog"
          aria-label="Session post-quantum encryption details"
          className="absolute right-0 top-[calc(100%+8px)] z-50 w-[310px] rounded-2xl border border-[#E8E3DC] bg-white p-4 shadow-[0_20px_50px_-16px_rgba(17,19,24,0.18)] sm:w-[340px]"
        >
          <div className="flex items-start justify-between gap-3 border-b border-[#EFECE7] pb-3">
            <div>
              <p className="text-xs font-extrabold text-[#111318]">Post-Quantum Session Cipher</p>
              <p className="mt-0.5 text-[11px] text-[#5C6270]">{pqc.nistStandard}</p>
            </div>
            <span
              className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                isActive
                  ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]'
                  : 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]'
              }`}
            >
              {isActive ? 'Verified' : isNegotiating ? 'Syncing' : 'Fallback'}
            </span>
          </div>

          <dl className="mt-3 space-y-2 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[#5C6270]">Active cipher</dt>
              <dd className="font-mono font-semibold text-[#111318]">{pqc.cipherLabel}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[#5C6270]">Key fingerprint</dt>
              <dd className="font-mono font-semibold text-[#111318] tabular">
                {pqc.fingerprint ?? 'Pending handshake'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[#5C6270]">Session key ID</dt>
              <dd className="font-mono text-[#4C5260] tabular">{pqc.keyId ?? '—'}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[#5C6270]">Protected payloads</dt>
              <dd className="font-mono font-semibold text-[#111318] tabular">{pqc.encryptedCount}</dd>
            </div>
          </dl>

          {pqc.error && (
            <p className="mt-2.5 rounded-lg border border-[#FECDD3] bg-[#FFF1F2] px-2.5 py-1.5 text-[11px] text-[#9F1239]">
              {pqc.error}
            </p>
          )}

          <div className="mt-3.5 space-y-1.5 border-t border-[#EFECE7] pt-3">
            <p className="text-[10px] font-bold tracking-wider uppercase text-[#7A818F]">Cipher mode</p>
            {CIPHER_OPTIONS.map((option) => {
              const selected = pqc.mode === option.mode && isActive;
              return (
                <button
                  key={option.mode}
                  type="button"
                  disabled={rotating}
                  onClick={() => void handleSelectMode(option.mode)}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors ${
                    selected
                      ? 'border-[#0F9D68] bg-[#ECFDF5]/70 text-[#065F46]'
                      : 'border-[#E8E3DC] bg-[#FAF9F7] text-[#111318] hover:border-[#D4CEC6]'
                  }`}
                >
                  <div>
                    <p className="font-mono text-[11px] font-bold">{option.title}</p>
                    <p className="text-[10px] text-[#5C6270]">{option.subtitle}</p>
                  </div>
                  {selected && <Check className="h-3.5 w-3.5 shrink-0 text-[#0F9D68]" />}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={rotating}
            onClick={() => void handleRotate()}
            className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#E4DFD7] bg-white px-3 py-2 text-xs font-semibold text-[#111318] transition-colors hover:bg-[#F5F2EE] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${rotating ? 'animate-spin' : ''}`} />
            {rotating ? 'Rotating ephemeral key…' : 'Rotate ephemeral ML-KEM key'}
          </button>
        </div>
      )}
    </div>
  );
}
