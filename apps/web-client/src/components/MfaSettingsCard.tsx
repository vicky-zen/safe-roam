import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download, KeyRound, Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';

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

const INPUT_BASE =
  'min-h-[44px] w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm font-normal text-[#111318] placeholder-[#9CA3AF] outline-none transition-colors focus:ring-2 dark:bg-[#0D0F14] dark:text-[#F5F3EF] dark:placeholder-[#636B78]';

const INPUT_OK =
  `${INPUT_BASE} border-[#E8E3DC] focus:border-[#111318] focus:ring-[#111318]/10 dark:border-[#252A36] dark:focus:border-[#F5F3EF] dark:focus:ring-[#F5F3EF]/10`;

const INPUT_ERR =
  `${INPUT_BASE} border-[#D92D4B] focus:border-[#D92D4B] focus:ring-[#D92D4B]/15 dark:border-[#F04462] dark:focus:border-[#F04462] dark:focus:ring-[#F04462]/20`;

const LABEL_CLASS =
  'block space-y-1.5 text-xs font-semibold text-[#3C414C] dark:text-[#C7CBD4]';

const BTN_PRIMARY =
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#111318] px-4 py-2.5 text-sm font-semibold text-white transition-all hover:bg-[#1E222B] active:scale-[0.99] disabled:opacity-50 dark:bg-[#F5F3EF] dark:text-[#111318] dark:hover:bg-white';

const BTN_BRAND =
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#D92D4B] px-4 py-2.5 text-sm font-semibold text-white transition-all hover:bg-[#BE123C] active:scale-[0.99] disabled:opacity-50 dark:bg-[#F04462] dark:hover:bg-[#E11D48]';

const BTN_SECONDARY =
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#E8E3DC] bg-white px-4 py-2.5 text-sm font-semibold text-[#111318] transition-all hover:border-[#D4CEC6] hover:bg-[#FAF9F7] disabled:opacity-50 dark:border-[#252A36] dark:bg-[#14171F] dark:text-[#F5F3EF] dark:hover:border-[#32394A] dark:hover:bg-[#1C202B]';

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
      width: 196,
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
    <section className="space-y-4 rounded-3xl border border-[#E8E3DC] bg-white p-5 sm:p-6 dark:border-[#252A36] dark:bg-[#14171F]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
              mfaEnabled
                ? 'bg-[#ECFDF5] text-[#047857] dark:bg-[#22C58B]/15 dark:text-[#6EE7B7]'
                : isAdmin
                ? 'bg-[#FFF1F2] text-[#D92D4B] dark:bg-[#F04462]/15 dark:text-[#F04462]'
                : 'bg-[#F3F0EC] text-[#111318] dark:bg-[#1C202B] dark:text-[#F5F3EF]'
            }`}
          >
            {mfaEnabled ? <ShieldCheck className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
          </span>
          <div>
            <h3 className="text-base font-extrabold text-[#111318] dark:text-[#F5F3EF]">
              Two-Factor Authentication (MFA)
            </h3>
            <p className="mt-0.5 text-xs leading-relaxed text-[#5C6270] dark:text-[#949BA8]">
              Protect your account with a time-based authenticator app and single-use backup recovery codes.
            </p>
          </div>
        </div>
        <span
          className={`inline-flex shrink-0 items-center rounded-lg px-2.5 py-1 text-[11px] font-bold tracking-wide uppercase ${
            mfaEnabled
              ? 'bg-[#ECFDF5] text-[#065F46] dark:bg-[#22C58B]/15 dark:text-[#6EE7B7]'
              : isAdmin
              ? 'bg-[#FFF1F2] text-[#9F1239] dark:bg-[#F04462]/15 dark:text-[#FDA4AF]'
              : 'bg-[#F3F0EC] text-[#5C6270] dark:bg-[#1C202B] dark:text-[#949BA8]'
          }`}
        >
          {mfaEnabled ? 'Enabled' : isAdmin ? 'Required for admin' : 'Not enabled'}
        </span>
      </div>

      {isAdmin && !mfaEnabled && !enrollment && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-3.5 py-2.5 text-xs font-medium text-[#9F1239] dark:border-[#F04462]/30 dark:bg-[#F04462]/15 dark:text-[#FDA4AF]"
        >
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>Administrator endpoints remain blocked until you enroll and verify an authenticator app.</span>
        </div>
      )}

      {/* Not enrolled & not enrolling */}
      {!mfaEnabled && !enrollment && (
        <div className="space-y-3">
          {verifyError && (
            <p role="alert" className="text-xs font-medium text-[#D92D4B] dark:text-[#FDA4AF]">
              {verifyError}
            </p>
          )}
          <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={() => void startEnrollment()}>
            <KeyRound className="h-4 w-4" /> {busy ? 'Preparing setup…' : 'Set up authenticator app'}
          </button>
        </div>
      )}

      {/* Active enrollment flow: QR code + manual key + recovery codes + verify */}
      {enrollment && (
        <div className="space-y-5 border-t border-[#EFECE7] pt-4 dark:border-[#252A36]">
          <div className="grid gap-5 sm:grid-cols-[auto_1fr] sm:items-start">
            <div className="flex flex-col items-center gap-2 rounded-2xl border border-[#E8E3DC] bg-white p-3">
              <canvas
                ref={qrCanvasRef}
                width={196}
                height={196}
                aria-label="Two-factor authentication QR code"
                className="h-[196px] w-[196px]"
              />
              <span className="text-[11px] font-medium text-[#5C6270]">Scan in your authenticator app</span>
            </div>

            <div className="space-y-3">
              <p className="text-xs font-semibold text-[#111318] dark:text-[#F5F3EF]">
                Step 1: Scan the QR code or enter the setup key manually
              </p>
              <p className="text-xs leading-relaxed text-[#5C6270] dark:text-[#949BA8]">
                Generated locally on this device. Your setup key is never sent to any external QR service.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <code className="rounded-xl border border-[#E8E3DC] bg-[#FAF9F7] px-3 py-2 font-mono text-xs font-semibold tracking-wider text-[#111318] dark:border-[#252A36] dark:bg-[#0D0F14] dark:text-[#F5F3EF]">
                  {formatSecret(enrollment.secret)}
                </code>
                <button
                  type="button"
                  className={BTN_SECONDARY}
                  onClick={() => void copyText(enrollment.secret, 'secret')}
                >
                  {copiedSecret ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  {copiedSecret ? 'Copied' : 'Copy key'}
                </button>
              </div>
            </div>
          </div>

          <div className="space-y-2.5 rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] p-4 dark:border-[#FBBF24]/30 dark:bg-[#FBBF24]/10">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-[#92400E] dark:text-[#FDE68A]">
                Save your 8 one-time recovery codes
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void copyText(enrollment.recoveryCodes.join('\n'), 'codes')}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#FCD34D] bg-white px-2.5 py-1 text-xs font-semibold text-[#92400E] hover:bg-[#FEF3C7] dark:border-[#FBBF24]/40 dark:bg-[#14171F] dark:text-[#FDE68A]"
                >
                  {copiedCodes ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedCodes ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={() => downloadCodes(enrollment.recoveryCodes)}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#FCD34D] bg-white px-2.5 py-1 text-xs font-semibold text-[#92400E] hover:bg-[#FEF3C7] dark:border-[#FBBF24]/40 dark:bg-[#14171F] dark:text-[#FDE68A]"
                >
                  <Download className="h-3.5 w-3.5" /> Download
                </button>
              </div>
            </div>
            <p className="text-[11px] text-[#92400E]/90 dark:text-[#FDE68A]/85">
              Store these offline. Each code works once if you lose access to your authenticator app. They will not be shown again after setup.
            </p>
            <div className="grid grid-cols-2 gap-2 pt-1 font-mono text-xs font-semibold text-[#111318] sm:grid-cols-4 dark:text-[#F5F3EF]">
              {enrollment.recoveryCodes.map((code) => (
                <div
                  key={code}
                  className="rounded-lg border border-[#FDE68A] bg-white px-2.5 py-1.5 text-center dark:border-[#FBBF24]/25 dark:bg-[#0D0F14]"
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
                className={`${verifyError ? INPUT_ERR : INPUT_OK} max-w-xs font-mono tracking-widest`}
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
            </label>
            {verifyError && (
              <p role="alert" className="text-xs font-medium text-[#D92D4B] dark:text-[#FDA4AF]">
                {verifyError}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="submit" className={BTN_BRAND} disabled={busy}>
                <ShieldCheck className="h-4 w-4" /> {busy ? 'Verifying…' : 'Verify & enable MFA'}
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
        <div className="space-y-3 rounded-2xl border border-[#A7F3D0] bg-[#ECFDF5] p-4 dark:border-[#22C58B]/30 dark:bg-[#22C58B]/12">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold text-[#065F46] dark:text-[#6EE7B7]">
              MFA enabled — keep your recovery codes safe
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void copyText(activeCodes.join('\n'), 'codes')}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#6EE7B7] bg-white px-2.5 py-1 text-xs font-semibold text-[#065F46] dark:border-[#22C58B]/40 dark:bg-[#14171F] dark:text-[#6EE7B7]"
              >
                <Copy className="h-3.5 w-3.5" /> Copy
              </button>
              <button
                type="button"
                onClick={() => downloadCodes(activeCodes)}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#6EE7B7] bg-white px-2.5 py-1 text-xs font-semibold text-[#065F46] dark:border-[#22C58B]/40 dark:bg-[#14171F] dark:text-[#6EE7B7]"
              >
                <Download className="h-3.5 w-3.5" /> Download
              </button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 font-mono text-xs font-semibold text-[#111318] sm:grid-cols-4 dark:text-[#F5F3EF]">
            {activeCodes.map((code) => (
              <div
                key={code}
                className="rounded-lg border border-[#A7F3D0] bg-white px-2.5 py-1.5 text-center dark:border-[#22C58B]/30 dark:bg-[#0D0F14]"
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
        <div className="space-y-4 border-t border-[#EFECE7] pt-4 dark:border-[#252A36]">
          <p className="text-xs text-[#5C6270] dark:text-[#949BA8]">
            Backup recovery codes remaining:{' '}
            <strong className="font-mono text-[#111318] dark:text-[#F5F3EF]">
              {user.mfaRecoveryCodesRemaining ?? 0}
            </strong>
          </p>

          {isAdmin ? (
            <div className="rounded-xl border border-[#E8E3DC] bg-[#FAF9F7] px-3.5 py-2.5 text-xs text-[#5C6270] dark:border-[#252A36] dark:bg-[#1C202B] dark:text-[#949BA8]">
              Administrator policy requires two-factor authentication to remain enabled on this account.
            </div>
          ) : (
            <form onSubmit={(e) => void disableMfa(e)} className="space-y-3" noValidate>
              <p className="text-xs font-semibold text-[#111318] dark:text-[#F5F3EF]">
                Disable two-factor authentication
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDisableMode('totp');
                    setDisableCode('');
                    setDisableError('');
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    disableMode === 'totp'
                      ? 'bg-[#111318] text-white dark:bg-[#F5F3EF] dark:text-[#111318]'
                      : 'bg-[#F3F0EC] text-[#5C6270] dark:bg-[#1C202B] dark:text-[#949BA8]'
                  }`}
                >
                  Authenticator code
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDisableMode('recovery');
                    setDisableCode('');
                    setDisableError('');
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    disableMode === 'recovery'
                      ? 'bg-[#111318] text-white dark:bg-[#F5F3EF] dark:text-[#111318]'
                      : 'bg-[#F3F0EC] text-[#5C6270] dark:bg-[#1C202B] dark:text-[#949BA8]'
                  }`}
                >
                  Recovery code
                </button>
              </div>
              <div className="grid gap-3.5 sm:grid-cols-2">
                <label className={LABEL_CLASS}>
                  Current primary password
                  <input
                    className={disableError ? INPUT_ERR : INPUT_OK}
                    type="password"
                    autoComplete="current-password"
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
                    className={`${disableError ? INPUT_ERR : INPUT_OK} font-mono`}
                    inputMode={disableMode === 'totp' ? 'numeric' : 'text'}
                    autoComplete={disableMode === 'totp' ? 'one-time-code' : 'off'}
                    placeholder={disableMode === 'totp' ? '123456' : 'A1B2-C3D4'}
                    value={disableCode}
                    onChange={(e) => {
                      setDisableCode(e.target.value);
                      if (disableError) setDisableError('');
                    }}
                  />
                </label>
              </div>
              {disableError && (
                <p role="alert" className="text-xs font-medium text-[#D92D4B] dark:text-[#FDA4AF]">
                  {disableError}
                </p>
              )}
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
