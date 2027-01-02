import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  KeyRound,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { api } from '../lib/api';
import { FieldError, StatusTag } from '../lib/ui';
import { ActionSheet } from './ui/ActionSheet';
import { Button } from './ui/Button';
import { Card } from './ui/Card';
import { InputField } from './ui/FormField';
import { SectionHeader } from './ui/SectionHeader';
import { SegmentedControl } from './ui/SegmentedControl';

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
  const [confirmDisableOpen, setConfirmDisableOpen] = useState(false);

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

  function requestDisableMfa(event: React.FormEvent) {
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
    setConfirmDisableOpen(true);
  }

  async function confirmDisableMfa() {
    const cleaned = disableCode.trim();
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
      setConfirmDisableOpen(false);
      setDisablePassword('');
      setDisableCode('');
      setConfirmedCodes(null);
      await onUserRefresh();
      setNotice('Two-factor authentication has been disabled.');
    } catch (reason) {
      setConfirmDisableOpen(false);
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
    <Card as="section" padding="lg" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] border ${
              mfaEnabled
                ? 'border-sr-success bg-sr-success-soft text-sr-success-soft-ink'
                : isAdmin
                ? 'border-sr-emergency-ring bg-sr-emergency-soft text-sr-emergency-soft-ink'
                : 'border-sr-border-subtle bg-sr-inset text-sr-ink'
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
          <SectionHeader
            as="h3"
            title="Two-factor authentication (MFA)"
            description="Protect your account with a time-based authenticator app and single-use backup recovery codes."
          />
        </div>
        <StatusTag
          tone={mfaEnabled ? 'emerald' : isAdmin ? 'crimson' : 'neutral'}
          label={mfaEnabled ? 'Enabled' : isAdmin ? 'Required for admin' : 'Not enabled'}
        />
      </div>

      {isAdmin && !mfaEnabled && !enrollment && (
        <Card variant="emergency" padding="sm" role="alert" className="flex items-start gap-2.5 text-xs font-bold">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Administrator endpoints remain blocked until you enroll and verify an authenticator app.</span>
        </Card>
      )}

      {/* Not enrolled & not enrolling */}
      {!mfaEnabled && !enrollment && (
        <div className="space-y-3">
          <FieldError message={verifyError} />
          <Button
            type="button"
            variant="primary"
            loading={busy}
            icon={<KeyRound className="h-4 w-4" />}
            onClick={() => void startEnrollment()}
          >
            {busy ? 'Preparing setup…' : 'Set up authenticator app'}
          </Button>
        </div>
      )}

      {/* Active enrollment flow: QR code + manual key + recovery codes + verify */}
      {enrollment && (
        <div className="space-y-5 border-t border-sr-border-subtle pt-4">
          <div className="grid gap-5 sm:grid-cols-[auto_1fr] sm:items-start">
            <div className="flex flex-col items-center gap-2 rounded-[14px] border border-sr-border-card bg-white p-3.5">
              <canvas
                ref={qrCanvasRef}
                width={224}
                height={224}
                aria-label="Two-factor authentication QR code"
                className="h-[224px] w-[224px] max-w-full"
              />
              <span className="text-xs font-bold text-stone-700">Scan in your authenticator app</span>
            </div>

            <div className="min-w-0 space-y-3">
              <p className="text-sm font-bold text-sr-ink">
                Step 1: Scan the QR code or enter the setup key manually
              </p>
              <p className="text-xs leading-relaxed text-sr-ink-muted">
                Generated locally on this device. Your setup key is never sent to any external QR service.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <code className="break-all rounded-[10px] border border-sr-border-subtle bg-sr-inset px-3 py-2.5 font-mono text-sm font-semibold tracking-wider text-sr-ink [overflow-wrap:anywhere]">
                  {formatSecret(enrollment.secret)}
                </code>
                <Button
                  type="button"
                  variant="secondary"
                  icon={copiedSecret ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  onClick={() => void copyText(enrollment.secret, 'secret')}
                >
                  {copiedSecret ? 'Copied' : 'Copy key'}
                </Button>
              </div>
            </div>
          </div>

          <Card variant="warning" padding="sm" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-bold">Save your 8 one-time recovery codes</p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  icon={copiedCodes ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  onClick={() => void copyText(enrollment.recoveryCodes.join('\n'), 'codes')}
                >
                  {copiedCodes ? 'Copied' : 'Copy'}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  icon={<Download className="h-4 w-4" />}
                  onClick={() => downloadCodes(enrollment.recoveryCodes)}
                >
                  Download
                </Button>
              </div>
            </div>
            <p className="text-xs leading-relaxed">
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
          </Card>

          <form onSubmit={(e) => void confirmEnrollment(e)} className="space-y-3" noValidate>
            <InputField
              label="Step 2: Enter the 6-digit code from your authenticator app"
              className="max-w-xs font-mono tracking-[0.2em] tabular"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={8}
              placeholder="123456"
              value={verifyCode}
              error={verifyError}
              onChange={(e) => {
                setVerifyCode(e.target.value);
                if (verifyError) setVerifyError('');
              }}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                type="submit"
                variant="primary"
                loading={busy}
                icon={<ShieldCheck className="h-4 w-4" />}
              >
                {busy ? 'Verifying…' : 'Verify & enable MFA'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  setEnrollment(null);
                  setVerifyCode('');
                  setVerifyError('');
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Post-confirmation recovery code reminder */}
      {mfaEnabled && confirmedCodes && activeCodes && (
        <Card variant="success" padding="sm" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-bold">MFA enabled — keep your recovery codes safe</p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                icon={<Copy className="h-4 w-4" />}
                onClick={() => void copyText(activeCodes.join('\n'), 'codes')}
              >
                Copy
              </Button>
              <Button
                type="button"
                variant="secondary"
                icon={<Download className="h-4 w-4" />}
                onClick={() => downloadCodes(activeCodes)}
              >
                Download
              </Button>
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
          <Button type="button" variant="secondary" onClick={() => setConfirmedCodes(null)}>
            Done, I saved my codes
          </Button>
        </Card>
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
            <Card variant="inset" padding="sm" className="text-xs text-sr-ink-secondary">
              Administrator policy requires two-factor authentication to remain enabled on this account.
            </Card>
          ) : (
            <form onSubmit={requestDisableMfa} className="space-y-3" noValidate>
              <p className="text-sm font-bold text-sr-ink">Disable two-factor authentication</p>
              <SegmentedControl
                ariaLabel="Disable MFA method"
                value={disableMode}
                onChange={(next) => {
                  setDisableMode(next);
                  setDisableCode('');
                  setDisableError('');
                }}
                options={[
                  { value: 'totp', label: 'Authenticator code' },
                  { value: 'recovery', label: 'Recovery code' },
                ]}
              />
              <div className="grid gap-3.5 sm:grid-cols-2">
                <InputField
                  label="Current primary password"
                  type="password"
                  autoComplete="current-password"
                  invalid={Boolean(disableError)}
                  value={disablePassword}
                  onChange={(e) => {
                    setDisablePassword(e.target.value);
                    if (disableError) setDisableError('');
                  }}
                />
                <InputField
                  label={disableMode === 'totp' ? '6-digit authenticator code' : 'Unused recovery code'}
                  className="font-mono tracking-wider tabular"
                  inputMode={disableMode === 'totp' ? 'numeric' : 'text'}
                  autoComplete={disableMode === 'totp' ? 'one-time-code' : 'off'}
                  placeholder={disableMode === 'totp' ? '123456' : 'A1B2-C3D4'}
                  invalid={Boolean(disableError)}
                  value={disableCode}
                  onChange={(e) => {
                    setDisableCode(e.target.value);
                    if (disableError) setDisableError('');
                  }}
                />
              </div>
              <FieldError message={disableError} />
              <Button type="submit" variant="secondary" loading={busy}>
                {busy ? 'Disabling…' : 'Disable MFA'}
              </Button>
            </form>
          )}
        </div>
      )}

      <ActionSheet
        open={confirmDisableOpen}
        title="Disable two-factor authentication?"
        message="Your account will only require a password at sign-in until you turn MFA back on."
        confirmLabel="Disable MFA"
        cancelLabel="Keep MFA on"
        busy={busy}
        onConfirm={() => void confirmDisableMfa()}
        onCancel={() => setConfirmDisableOpen(false)}
      />
    </Card>
  );
}
