import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  CircleAlert,
  Copy,
  Download,
  KeyRound,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  BTN_PRIMARY,
  BTN_SECONDARY,
  FieldError,
  INPUT_CLASS,
  INPUT_ERROR_CLASS,
  LABEL_CLASS,
} from '../lib/ui';

export interface MfaUserSummary {
  id: string;
  email: string;
  role?: 'user' | 'admin';
  mfaEnabled?: boolean;
  mfaEnrollmentRequired?: boolean;
  mfaRecoveryCodesRemaining?: number;
}

interface EnrollmentData {
  secret: string;
  otpauthUri: string;
  recoveryCodes: string[];
}

function formatSecret(secret: string): string {
  return secret.replace(/(.{4})/g, '$1 ').trim();
}

function errorMessage(reason: unknown): string {
  return reason instanceof Error ? reason.message : 'Something went wrong. Please try again.';
}

export function MfaSettingsCard({
  user,
  onUserRefresh,
  setNotice,
}: {
  user: MfaUserSummary;
  onUserRefresh: () => Promise<void>;
  setNotice: (value: string) => void;
}) {
  const isAdmin = user.role === 'admin';
  const mfaEnabled = Boolean(user.mfaEnabled);
  const [busy, setBusy] = useState(false);
  const [enrollment, setEnrollment] = useState<EnrollmentData | null>(null);
  const [confirmedCodes, setConfirmedCodes] = useState<string[] | null>(null);
  const [verifyCode, setVerifyCode] = useState('');
  const [verifyError, setVerifyError] = useState('');
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedCodes, setCopiedCodes] = useState(false);

  const [disablePassword, setDisablePassword] = useState('');
  const [disableMode, setDisableMode] = useState<'totp' | 'recovery'>('totp');
  const [disableCode, setDisableCode] = useState('');
  const [disableError, setDisableError] = useState('');

  const qrCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!enrollment || !qrCanvasRef.current) return;
    void QRCode.toCanvas(qrCanvasRef.current, enrollment.otpauthUri, {
      width: 224,
      margin: 2,
      color: { dark: '#111318', light: '#FFFFFF' },
      errorCorrectionLevel: 'M',
    }).catch(() => {
      setVerifyError('Unable to render QR code locally. Use the setup key below.');
    });
  }, [enrollment]);

  async function startEnrollment() {
    setBusy(true);
    setVerifyError('');
    setVerifyCode('');
    setCopiedSecret(false);
    setCopiedCodes(false);
    try {
      const data = await api<EnrollmentData>('/auth/mfa/enroll', { method: 'POST' });
      setEnrollment(data);
      setConfirmedCodes(null);
    } catch (reason) {
      setVerifyError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  async function confirmEnrollment(event: React.FormEvent) {
    event.preventDefault();
    const cleaned = verifyCode.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleaned)) {
      setVerifyError('Enter the 6-digit code shown in your authenticator app.');
      return;
    }
    setVerifyError('');
    setBusy(true);
    try {
      await api<{ mfaEnabled: true; mfaRecoveryCodesRemaining: number }>('/auth/mfa/confirm', {
        method: 'POST',
        body: JSON.stringify({ totpCode: cleaned }),
      });
      setConfirmedCodes(enrollment?.recoveryCodes ?? null);
      setEnrollment(null);
      setVerifyCode('');
      await onUserRefresh();
      setNotice('Two-factor authentication is now enabled on your account.');
    } catch (reason) {
      setVerifyError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  async function disableMfa(event: React.FormEvent) {
    event.preventDefault();
    setDisableError('');
    if (!disablePassword) {
      setDisableError('Enter your current primary password to disable MFA.');
      return;
    }
    const cleaned = disableCode.trim();
    if (disableMode === 'totp' && !/^\d{6}$/.test(cleaned.replace(/\s+/g, ''))) {
      setDisableError('Enter the 6-digit code from your authenticator app.');
      return;
    }
    if (disableMode === 'recovery' && cleaned.length < 4) {
      setDisableError('Enter one of your unused recovery codes.');
      return;
    }

    setBusy(true);
    try {
      await api<{ mfaEnabled: false }>('/auth/mfa/disable', {
        method: 'POST',
        body: JSON.stringify(
          disableMode === 'totp'
            ? { currentPassword: disablePassword, totpCode: cleaned.replace(/\s+/g, '') }
            : { currentPassword: disablePassword, recoveryCode: cleaned.toUpperCase() }
        ),
      });
      setDisablePassword('');
      setDisableCode('');
      setConfirmedCodes(null);
      await onUserRefresh();
      setNotice('Two-factor authentication has been disabled.');
    } catch (reason) {
      setDisableError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  async function copyText(text: string, kind: 'secret' | 'codes') {
    if (!navigator.clipboard) {
      setNotice('Clipboard unavailable. Select and copy manually.');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      if (kind === 'secret') setCopiedSecret(true);
      else setCopiedCodes(true);
      setNotice(kind === 'secret' ? 'Setup key copied.' : 'Recovery codes copied.');
    } catch {
      setNotice('Unable to copy automatically. Select and copy manually.');
    }
  }

  function downloadCodes(codes: string[]) {
    const content = [
      'SafeRoam Two-Factor Recovery Codes',
      `Account: ${user.email}`,
      'Each code can be used once to sign in if you lose access to your authenticator app.',
      '',
      ...codes,
      '',
    ].join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'saferoam-recovery-codes.txt';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  const activeCodes = enrollment?.recoveryCodes ?? confirmedCodes;

  return (
    <section className="space-y-4 rounded-2xl border border-sr-border-card bg-sr-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${
              mfaEnabled
                ? 'border-sr-success bg-sr-success-soft text-sr-success-soft-ink'
                : isAdmin
                ? 'border-sr-emergency-ring bg-sr-emergency-soft text-sr-emergency-soft-ink'
                : 'border-sr-border-control bg-sr-inset text-sr-ink'
            }`}
          >
            {mfaEnabled ? (
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            ) : isAdmin ? (
              <ShieldAlert className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Lock className="h-5 w-5" aria-hidden="true" />
            )}
          </span>
          <div>
            <h3 className="text-base font-bold text-sr-ink">Two-Factor Authentication (MFA)</h3>
            <p className="mt-0.5 text-sm leading-relaxed text-sr-ink-muted">
              Protect your account with a time-based authenticator app and single-use backup recovery codes.
            </p>
          </div>
        </div>
        <span
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold tracking-wide uppercase ${
            mfaEnabled
              ? 'border-sr-success bg-sr-success-soft text-sr-success-soft-ink'
              : isAdmin
              ? 'border-sr-emergency-ring bg-sr-emergency-soft text-sr-emergency-soft-ink'
              : 'border-sr-border-control bg-sr-inset text-sr-ink-secondary'
          }`}
        >
          {mfaEnabled ? (
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : isAdmin ? (
            <CircleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>{mfaEnabled ? 'Enabled' : isAdmin ? 'Required for admin' : 'Not enabled'}</span>
        </span>
      </div>

      {isAdmin && !mfaEnabled && !enrollment && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-[10px] border-[1.5px] border-sr-emergency-ring bg-sr-emergency-soft px-3.5 py-2.5 text-xs font-bold text-sr-emergency-soft-ink"
        >
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Administrator endpoints remain blocked until you enroll and verify an authenticator app.</span>
        </div>
      )}

      {/* Not enrolled & not enrolling */}
      {!mfaEnabled && !enrollment && (
        <div className="space-y-3">
          <FieldError message={verifyError} />
          <button
            type="button"
            className={BTN_PRIMARY}
            disabled={busy}
            onClick={() => void startEnrollment()}
          >
            <KeyRound className="h-4 w-4" aria-hidden="true" />
            {busy ? 'Preparing setup…' : 'Set up authenticator app'}
          </button>
        </div>
      )}

      {/* Active enrollment flow: QR code + manual key + recovery codes + verify */}
      {enrollment && (
        <div className="space-y-5 border-t border-sr-border-subtle pt-4">
          <div className="grid gap-5 sm:grid-cols-[auto_1fr] sm:items-start">
            <div className="flex flex-col items-center gap-2 rounded-xl border-[1.5px] border-sr-border-card bg-white p-3.5">
              <canvas
                ref={qrCanvasRef}
                width={224}
                height={224}
                aria-label="Two-factor authentication QR code"
                className="h-[224px] w-[224px] max-w-full"
              />
              <span className="text-xs font-bold text-[#44403C]">Scan in your authenticator app</span>
            </div>

            <div className="space-y-3">
              <p className="text-sm font-bold text-sr-ink">
                Step 1: Scan the QR code or enter the setup key manually
              </p>
              <p className="text-xs leading-relaxed text-sr-ink-muted">
                Generated locally on this device. Your setup key is never sent to any external QR service.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <code className="break-all rounded-[10px] border border-sr-border-control bg-sr-inset px-3 py-2.5 font-mono text-sm font-semibold tracking-wider text-sr-ink">
                  {formatSecret(enrollment.secret)}
                </code>
                <button
                  type="button"
                  className={BTN_SECONDARY}
                  onClick={() => void copyText(enrollment.secret, 'secret')}
                >
                  {copiedSecret ? (
                    <Check className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Copy className="h-4 w-4" aria-hidden="true" />
                  )}
                  {copiedSecret ? 'Copied' : 'Copy key'}
                </button>
              </div>
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-sr-warning bg-sr-warning-soft p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-bold text-sr-warning-soft-ink">
                Save your 8 one-time recovery codes
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void copyText(enrollment.recoveryCodes.join('\n'), 'codes')}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] border-[1.5px] border-sr-warning bg-sr-surface px-3 py-2 text-xs font-bold text-sr-warning-soft-ink hover:opacity-90"
                >
                  {copiedCodes ? (
                    <Check className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Copy className="h-4 w-4" aria-hidden="true" />
                  )}
                  {copiedCodes ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={() => downloadCodes(enrollment.recoveryCodes)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] border-[1.5px] border-sr-warning bg-sr-surface px-3 py-2 text-xs font-bold text-sr-warning-soft-ink hover:opacity-90"
                >
                  <Download className="h-4 w-4" aria-hidden="true" /> Download
                </button>
              </div>
            </div>
            <p className="text-xs leading-relaxed text-sr-warning-soft-ink">
              Store these offline. Each code works once if you lose access to your authenticator app. They will not be shown again after setup.
            </p>
            <div className="grid grid-cols-2 gap-2 pt-1 font-mono text-xs font-semibold text-sr-ink sm:grid-cols-4">
              {enrollment.recoveryCodes.map((code) => (
                <div
                  key={code}
                  className="rounded-lg border border-sr-warning bg-sr-surface px-2.5 py-2 text-center tabular"
                >
                  {code}
                </div>
              ))}
            </div>
          </div>

          <form onSubmit={(e) => void confirmEnrollment(e)} className="space-y-3" noValidate>
            <label className={LABEL_CLASS}>
              Step 2: Enter the 6-digit code from your authenticator app
              <input
                className={`${verifyError ? INPUT_ERROR_CLASS : INPUT_CLASS} max-w-xs font-mono tracking-[0.2em] tabular`}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={8}
                placeholder="123456"
                value={verifyCode}
                aria-invalid={Boolean(verifyError)}
                onChange={(e) => {
                  setVerifyCode(e.target.value);
                  if (verifyError) setVerifyError('');
                }}
              />
              <FieldError message={verifyError} />
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="submit" className={BTN_PRIMARY} disabled={busy}>
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                {busy ? 'Verifying…' : 'Verify & enable MFA'}
              </button>
              <button
                type="button"
                className={BTN_SECONDARY}
                disabled={busy}
                onClick={() => {
                  setEnrollment(null);
                  setVerifyCode('');
                  setVerifyError('');
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Post-confirmation recovery code reminder */}
      {mfaEnabled && confirmedCodes && activeCodes && (
        <div className="space-y-3 rounded-xl border border-sr-success bg-sr-success-soft p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-bold text-sr-success-soft-ink">
              MFA enabled — keep your recovery codes safe
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void copyText(activeCodes.join('\n'), 'codes')}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] border-[1.5px] border-sr-success bg-sr-surface px-3 py-2 text-xs font-bold text-sr-success-soft-ink hover:opacity-90"
              >
                <Copy className="h-4 w-4" aria-hidden="true" /> Copy
              </button>
              <button
                type="button"
                onClick={() => downloadCodes(activeCodes)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] border-[1.5px] border-sr-success bg-sr-surface px-3 py-2 text-xs font-bold text-sr-success-soft-ink hover:opacity-90"
              >
                <Download className="h-4 w-4" aria-hidden="true" /> Download
              </button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 font-mono text-xs font-semibold text-sr-ink sm:grid-cols-4">
            {activeCodes.map((code) => (
              <div
                key={code}
                className="rounded-lg border border-sr-success bg-sr-surface px-2.5 py-2 text-center tabular"
              >
                {code}
              </div>
            ))}
          </div>
          <button type="button" className={BTN_SECONDARY} onClick={() => setConfirmedCodes(null)}>
            Done, I saved my codes
          </button>
        </div>
      )}

      {/* Enrolled state: remaining recovery count + disable with re-authentication */}
      {mfaEnabled && (
        <div className="space-y-4 border-t border-sr-border-subtle pt-4">
          <p className="text-sm text-sr-ink-secondary">
            Backup recovery codes remaining:{' '}
            <strong className="font-mono text-sr-ink tabular">
              {user.mfaRecoveryCodesRemaining ?? 0}
            </strong>
          </p>

          {isAdmin ? (
            <div className="rounded-[10px] border border-sr-border-card bg-sr-inset px-3.5 py-2.5 text-xs text-sr-ink-secondary">
              Administrator policy requires two-factor authentication to remain enabled on this account.
            </div>
          ) : (
            <form onSubmit={(e) => void disableMfa(e)} className="space-y-3" noValidate>
              <p className="text-sm font-bold text-sr-ink">Disable two-factor authentication</p>
              <div className="flex flex-wrap gap-2" role="tablist" aria-label="Disable MFA method">
                <button
                  type="button"
                  role="tab"
                  aria-selected={disableMode === 'totp'}
                  onClick={() => {
                    setDisableMode('totp');
                    setDisableCode('');
                    setDisableError('');
                  }}
                  className={`min-h-[44px] rounded-[10px] border-[1.5px] px-3.5 py-2 text-xs font-bold transition-colors ${
                    disableMode === 'totp'
                      ? 'border-sr-brand bg-sr-brand text-sr-brand-ink'
                      : 'border-sr-border-control bg-sr-inset text-sr-ink-secondary hover:text-sr-ink'
                  }`}
                >
                  Authenticator code
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={disableMode === 'recovery'}
                  onClick={() => {
                    setDisableMode('recovery');
                    setDisableCode('');
                    setDisableError('');
                  }}
                  className={`min-h-[44px] rounded-[10px] border-[1.5px] px-3.5 py-2 text-xs font-bold transition-colors ${
                    disableMode === 'recovery'
                      ? 'border-sr-brand bg-sr-brand text-sr-brand-ink'
                      : 'border-sr-border-control bg-sr-inset text-sr-ink-secondary hover:text-sr-ink'
                  }`}
                >
                  Recovery code
                </button>
              </div>
              <div className="grid gap-3.5 sm:grid-cols-2">
                <label className={LABEL_CLASS}>
                  Current primary password
                  <input
                    className={disableError ? INPUT_ERROR_CLASS : INPUT_CLASS}
                    type="password"
                    autoComplete="current-password"
                    aria-invalid={Boolean(disableError)}
                    value={disablePassword}
                    onChange={(e) => {
                      setDisablePassword(e.target.value);
                      if (disableError) setDisableError('');
                    }}
                  />
                </label>
                <label className={LABEL_CLASS}>
                  {disableMode === 'totp' ? '6-digit authenticator code' : 'Unused recovery code'}
                  <input
                    className={`${disableError ? INPUT_ERROR_CLASS : INPUT_CLASS} font-mono tracking-wider tabular`}
                    inputMode={disableMode === 'totp' ? 'numeric' : 'text'}
                    autoComplete={disableMode === 'totp' ? 'one-time-code' : 'off'}
                    aria-invalid={Boolean(disableError)}
                    placeholder={disableMode === 'totp' ? '123456' : 'A1B2-C3D4'}
                    value={disableCode}
                    onChange={(e) => {
                      setDisableCode(e.target.value);
                      if (disableError) setDisableError('');
                    }}
                  />
                </label>
              </div>
              <FieldError message={disableError} />
              <button type="submit" className={BTN_SECONDARY} disabled={busy}>
                {busy ? 'Disabling…' : 'Disable MFA'}
              </button>
            </form>
          )}
        </div>
      )}
    </section>
  );
}
