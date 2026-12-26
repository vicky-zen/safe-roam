import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Laptop,
  Mail,
  Phone,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { api } from '../../lib/api';
import {
  BTN_PRIMARY,
  BTN_SECONDARY,
  FieldError,
  LABEL_CLASS,
  StatusTag,
  inputClass,
  message,
} from '../../lib/ui';
import type { User, UserPreferences, UserSessionItem } from '../../types/app';
import { Switch } from '../../components/ui/Switch';
import { ActionSheet } from '../../components/ui/ActionSheet';

const DEFAULT_PREFS: UserPreferences = {
  notifications: {
    pushEnabled: true,
    smsEnabled: true,
    emailEnabled: true,
    checkinReminders: true,
    safetyAlerts: true,
    communityUpdates: true,
  },
  privacy: {
    shareLocationWithContactsOnly: true,
    anonymousZoneReports: true,
    telemetryOptIn: false,
    locationRetentionDays: 90,
  },
};

function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function AccountPrivacySection({
  user,
  onUserRefresh,
  setNotice,
  onLogout,
}: {
  user: User;
  onUserRefresh: () => Promise<void>;
  setNotice: (value: string) => void;
  onLogout: () => Promise<void>;
}) {
  // Email / Phone verification state
  const [activeChannel, setActiveChannel] = useState<'email' | 'phone' | null>(null);
  const [verificationCode, setVerificationCode] = useState('');
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyError, setVerifyError] = useState('');
  const [phoneUnavailableMsg, setPhoneUnavailableMsg] = useState('');

  // Active sessions state
  const [sessions, setSessions] = useState<UserSessionItem[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [sessionsError, setSessionsError] = useState('');
  const [sessionBusyId, setSessionBusyId] = useState<string | null>(null);
  const [confirmSession, setConfirmSession] = useState<UserSessionItem | 'others' | null>(null);

  // Preferences state
  const [prefs, setPrefs] = useState<UserPreferences>({
    notifications: { ...DEFAULT_PREFS.notifications, ...(user.notificationPreferences ?? {}) },
    privacy: { ...DEFAULT_PREFS.privacy, ...(user.privacyPreferences ?? {}) },
  });
  const [prefsBusy, setPrefsBusy] = useState(false);

  // Data export state
  const [exportBusy, setExportBusy] = useState(false);

  // Account deletion state
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);

  const loadSessions = useCallback(async () => {
    setSessionsLoading(true);
    setSessionsError('');
    try {
      const list = await api<UserSessionItem[]>('/users/sessions');
      setSessions(Array.isArray(list) ? list : []);
    } catch (reason) {
      setSessionsError(message(reason));
    } finally {
      setSessionsLoading(false);
    }
  }, []);

  const loadPreferences = useCallback(async () => {
    try {
      const loaded = await api<UserPreferences>('/users/preferences');
      if (loaded?.notifications && loaded?.privacy) {
        setPrefs(loaded);
      }
    } catch {
      // Keep profile defaults if endpoint briefly unavailable
    }
  }, []);

  useEffect(() => {
    void loadSessions();
    void loadPreferences();
  }, [loadSessions, loadPreferences]);

  async function requestCode(channel: 'email' | 'phone') {
    setVerifyBusy(true);
    setVerifyError('');
    if (channel === 'phone') setPhoneUnavailableMsg('');
    try {
      const result = await api<{
        channel: 'email' | 'phone';
        alreadyVerified?: boolean;
        sent?: boolean;
        status?: 'sent' | 'already_verified' | 'not_configured' | 'failed' | 'unavailable';
        message?: string;
      }>('/users/verification/request', {
        method: 'POST',
        body: JSON.stringify({ channel }),
      });
      if (result.alreadyVerified || result.status === 'already_verified') {
        setNotice(`Your ${channel} is already verified.`);
        await onUserRefresh();
        return;
      }
      if (result.status === 'unavailable') {
        setPhoneUnavailableMsg(result.message || "Phone verification isn't available yet.");
        setActiveChannel(null);
        return;
      }
      if (!result.sent || result.status === 'failed' || result.status === 'not_configured') {
        setVerifyError(result.message || "We couldn't send the code. Try again.");
        return;
      }
      setActiveChannel(channel);
      setVerificationCode('');
      setNotice(`Verification code sent to your ${channel}.`);
    } catch (reason) {
      setVerifyError(message(reason));
    } finally {
      setVerifyBusy(false);
    }
  }

  async function confirmCode(event: React.FormEvent) {
    event.preventDefault();
    if (!activeChannel) return;
    const cleaned = verificationCode.trim();
    if (!/^\d{6}$/.test(cleaned)) {
      setVerifyError('Enter the 6-digit verification code.');
      return;
    }
    setVerifyBusy(true);
    setVerifyError('');
    try {
      await api('/users/verification/confirm', {
        method: 'POST',
        body: JSON.stringify({ channel: activeChannel, code: cleaned }),
      });
      setActiveChannel(null);
      setVerificationCode('');
      await onUserRefresh();
      setNotice(`Your ${activeChannel} address has been verified.`);
    } catch (reason) {
      setVerifyError(message(reason));
    } finally {
      setVerifyBusy(false);
    }
  }

  async function revokeOne(session: UserSessionItem) {
    setSessionBusyId(session.jti);
    try {
      await api(`/users/sessions/${encodeURIComponent(session.jti)}`, { method: 'DELETE' });
      if (session.isCurrent) {
        setNotice('Current session revoked. Signed out.');
        await onLogout();
        return;
      }
      setNotice(`Signed out ${session.deviceLabel}.`);
      await loadSessions();
    } catch (reason) {
      setSessionsError(message(reason));
    } finally {
      setSessionBusyId(null);
    }
  }

  async function revokeOthers() {
    setSessionBusyId('__others__');
    try {
      const result = await api<{ revokedCount: number }>('/users/sessions/revoke-others', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setNotice(
        result.revokedCount > 0
          ? `Signed out ${result.revokedCount} other session${result.revokedCount === 1 ? '' : 's'}.`
          : 'No other active sessions to sign out.'
      );
      await loadSessions();
    } catch (reason) {
      setSessionsError(message(reason));
    } finally {
      setSessionBusyId(null);
    }
  }

  async function savePreferences(event: React.FormEvent) {
    event.preventDefault();
    setPrefsBusy(true);
    try {
      const saved = await api<UserPreferences>('/users/preferences', {
        method: 'PUT',
        body: JSON.stringify(prefs),
      });
      setPrefs(saved);
      await onUserRefresh();
      setNotice('Notification and privacy preferences saved.');
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setPrefsBusy(false);
    }
  }

  async function downloadDataExport() {
    setExportBusy(true);
    try {
      const payload = await api<Record<string, unknown>>('/users/export');
      const stamp = new Date().toISOString().slice(0, 10);
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `saferoam-export-${stamp}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setNotice('Your SafeRoam data export has been downloaded.');
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setExportBusy(false);
    }
  }

  async function submitAccountDeletion(event: React.FormEvent) {
    event.preventDefault();
    if (!deletePassword) {
      setDeleteError('Enter your current password to schedule account deletion.');
      return;
    }
    if (deleteConfirmText.trim() !== 'DELETE') {
      setDeleteError('Type DELETE in all caps to confirm.');
      return;
    }
    setDeleteBusy(true);
    setDeleteError('');
    try {
      const res = await api<{ scheduledFor: string }>('/users/delete', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: deletePassword,
          confirmation: deleteConfirmText.trim(),
        }),
      });
      setNotice(
        `Account deletion scheduled for ${formatDateTime(res.scheduledFor)}. Sign back in before then to cancel.`
      );
      await onLogout();
    } catch (reason) {
      setDeleteError(message(reason));
    } finally {
      setDeleteBusy(false);
    }
  }

  const otherSessionsCount = sessions.filter((s) => !s.isCurrent).length;

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-12">
      {/* Left column: Verification + Data Export + Account Deletion */}
      <div className="space-y-6 lg:col-span-5">
        <section className="space-y-4 rounded-2xl border border-sr-border-card bg-sr-surface p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-sr-success bg-sr-success-soft text-sr-success-soft-ink">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h3 className="text-base font-bold text-sr-ink">
                Email and phone verification
              </h3>
              <p className="mt-0.5 text-sm text-sr-ink-muted">
                Verify both channels so recovery notices and safety alerts always reach you.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sr-border-card bg-sr-inset px-3.5 py-3">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-sm font-bold text-sr-ink">
                  <Mail className="h-4 w-4 shrink-0" aria-hidden="true" /> Email
                </p>
                <p className="text-xs leading-snug text-sr-ink-muted [overflow-wrap:anywhere]">{user.email}</p>
              </div>
              {user.emailVerified ? (
                <StatusTag tone="emerald" label="Verified" />
              ) : (
                <button
                  type="button"
                  disabled={verifyBusy}
                  onClick={() => void requestCode('email')}
                  className={BTN_SECONDARY}
                >
                  Verify
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sr-border-card bg-sr-inset px-3.5 py-3">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-sm font-bold text-sr-ink">
                  <Phone className="h-4 w-4 shrink-0" aria-hidden="true" /> Phone
                </p>
                <p className="text-xs leading-snug text-sr-ink-muted [overflow-wrap:anywhere]">
                  {user.phone || 'Not added'}
                </p>
              </div>
              {user.phoneVerified ? (
                <StatusTag tone="emerald" label="Verified" />
              ) : (
                <button
                  type="button"
                  disabled={verifyBusy || !user.phone}
                  onClick={() => void requestCode('phone')}
                  className={BTN_SECONDARY}
                >
                  Verify
                </button>
              )}
              {phoneUnavailableMsg && (
                <p className="w-full text-xs font-medium text-sr-ink-muted" role="status">
                  {phoneUnavailableMsg}
                </p>
              )}
            </div>
          </div>

          {activeChannel && (
            <form onSubmit={(e) => void confirmCode(e)} noValidate className="space-y-3 rounded-xl border border-sr-border-card p-3.5">
              <label className={LABEL_CLASS}>
                Enter 6-digit {activeChannel} code
                <input
                  className={inputClass(verifyError, 'font-mono tracking-widest')}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="123456"
                  value={verificationCode}
                  onChange={(e) => {
                    setVerificationCode(e.target.value);
                    setVerifyError('');
                  }}
                />
                <FieldError message={verifyError} />
              </label>
              <div className="flex flex-wrap gap-2">
                <button type="submit" disabled={verifyBusy} className={BTN_PRIMARY}>
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span>Confirm code</span>
                </button>
                <button
                  type="button"
                  disabled={verifyBusy}
                  onClick={() => void requestCode(activeChannel)}
                  className={BTN_SECONDARY}
                >
                  Resend
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveChannel(null);
                    setVerificationCode('');
                    setVerifyError('');
                  }}
                  className={BTN_SECONDARY}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
          {!activeChannel && verifyError && (
            <div className="flex flex-wrap items-center gap-2">
              <FieldError message={verifyError} />
              <button
                type="button"
                disabled={verifyBusy}
                onClick={() => void requestCode('email')}
                className={BTN_SECONDARY}
              >
                Try again
              </button>
            </div>
          )}
        </section>

        <section className="space-y-4 rounded-2xl border border-sr-border-card bg-sr-surface p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-sr-border-control bg-sr-inset text-sr-ink">
              <Download className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h3 className="text-base font-bold text-sr-ink">Export your data</h3>
              <p className="mt-0.5 text-sm leading-relaxed text-sr-ink-muted">
                Download a portable JSON copy of your profile, saved preferences, trusted contacts, and active sessions.
                Passwords, duress codes, MFA secrets, and tokens are never included.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={exportBusy}
            aria-busy={exportBusy}
            onClick={() => void downloadDataExport()}
            className={`${BTN_SECONDARY} w-full`}
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>{exportBusy ? 'Preparing export…' : 'Download JSON export'}</span>
          </button>
          {exportBusy && (
            <p role="status" className="text-xs text-sr-ink-muted">
              Building your account export file. Your download will start automatically.
            </p>
          )}
        </section>

        <section className="space-y-4 rounded-2xl border border-sr-warning bg-sr-surface p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-sr-warning bg-sr-warning-soft text-sr-warning-soft-ink">
              <Trash2 className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h3 className="text-base font-bold text-sr-ink">Delete account</h3>
              <p className="mt-0.5 text-sm leading-relaxed text-sr-ink-muted">
                Deletion starts a 30-day grace period. Signing back in within 30 days cancels the request automatically.
              </p>
            </div>
          </div>

          <ul className="space-y-1.5 rounded-xl border border-sr-border-card bg-sr-inset p-3.5 text-xs leading-relaxed text-sr-ink-secondary">
            <li>• Travel sessions, GPS pings, and check-ins are purged at final deletion.</li>
            <li>• Evidence vault items are deleted unless under an active legal hold.</li>
            <li>• Past safety alerts and delivery logs are anonymized and kept for 1 year for audit.</li>
            <li>• Community unsafe-zone reports stay anonymized; your reporter link and votes are removed.</li>
            <li>• Security and admin audit logs stay immutable with a pseudonymous user ID.</li>
          </ul>

          {!deleteOpen ? (
            <button
              type="button"
              onClick={() => {
                setDeleteOpen(true);
                setDeleteError('');
              }}
              className={`${BTN_SECONDARY} w-full`}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              <span>Schedule account deletion</span>
            </button>
          ) : (
            <form onSubmit={(e) => void submitAccountDeletion(e)} noValidate className="space-y-3">
              <label className={LABEL_CLASS}>
                Current password
                <input
                  className={inputClass(deleteError)}
                  type="password"
                  autoComplete="current-password"
                  value={deletePassword}
                  onChange={(e) => {
                    setDeletePassword(e.target.value);
                    setDeleteError('');
                  }}
                />
              </label>
              <label className={LABEL_CLASS}>
                Type <span className="font-mono font-bold">DELETE</span> to confirm
                <input
                  className={inputClass(deleteError, 'font-mono')}
                  placeholder="DELETE"
                  value={deleteConfirmText}
                  onChange={(e) => {
                    setDeleteConfirmText(e.target.value);
                    setDeleteError('');
                  }}
                />
                <FieldError message={deleteError} />
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={deleteBusy}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-[10px] px-4 py-2 text-sm font-bold text-sr-ink underline decoration-sr-border-card underline-offset-4 transition-colors hover:bg-sr-inset disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {deleteBusy ? 'Scheduling…' : 'Confirm deletion'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDeleteOpen(false);
                    setDeletePassword('');
                    setDeleteConfirmText('');
                    setDeleteError('');
                  }}
                  className={BTN_SECONDARY}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </section>
      </div>

      {/* Right column: Active Sessions + Notification & Privacy Preferences */}
      <div className="space-y-6 lg:col-span-7">
        <section className="space-y-4 rounded-2xl border border-sr-border-card bg-sr-surface p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-sr-border-control bg-sr-inset text-sr-ink">
                <Laptop className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h3 className="text-base font-bold text-sr-ink">Active sessions</h3>
                <p className="mt-0.5 text-sm text-sr-ink-muted">
                  Review signed-in devices and revoke any session immediately.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-label="Refresh sessions"
                disabled={sessionsLoading}
                onClick={() => void loadSessions()}
                className={BTN_SECONDARY}
              >
                <RefreshCw className={`h-4 w-4 ${sessionsLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>Refresh</span>
              </button>
              {otherSessionsCount > 0 && (
                <button
                  type="button"
                  disabled={sessionBusyId === '__others__'}
                  onClick={() => setConfirmSession('others')}
                  className={BTN_SECONDARY}
                >
                  Sign out others ({otherSessionsCount})
                </button>
              )}
            </div>
          </div>

          {sessionsError && <FieldError message={sessionsError} />}

          {sessionsLoading ? (
            <p className="py-4 text-sm text-sr-ink-muted" role="status">
              Loading active sessions…
            </p>
          ) : sessions.length === 0 ? (
            <p className="py-4 text-sm text-sr-ink-muted">No active sessions found.</p>
          ) : (
            <ul className="divide-y divide-sr-border-subtle">
              {sessions.map((session) => (
                <li key={session.jti} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-sr-ink">
                        {session.deviceLabel}
                      </span>
                      {session.isCurrent && <StatusTag tone="emerald" label="This device" />}
                    </div>
                    <p className="mt-0.5 text-xs text-sr-ink-muted">
                      Last active {formatDateTime(session.lastSeenAt)}
                      {session.ipAddress ? ` · ${session.ipAddress}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={sessionBusyId === session.jti}
                    onClick={() => setConfirmSession(session)}
                    className={BTN_SECONDARY}
                  >
                    {sessionBusyId === session.jti ? 'Revoking…' : session.isCurrent ? 'Sign out' : 'Revoke'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <form
          onSubmit={(e) => void savePreferences(e)}
          className="space-y-5 rounded-2xl border border-sr-border-card bg-sr-surface p-5 sm:p-6"
        >
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-sr-border-control bg-sr-inset text-sr-ink">
              <SlidersHorizontal className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h3 className="text-base font-bold text-sr-ink">
                Notification and privacy preferences
              </h3>
              <p className="mt-0.5 text-sm text-sr-ink-muted">
                These preferences are saved to your account and synced across devices.
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-bold text-sr-ink-muted">
              Notifications
            </p>
            <div className="divide-y divide-sr-border-subtle rounded-xl border border-sr-border-subtle bg-sr-canvas px-4">
              {(
                [
                  ['pushEnabled', 'Push notifications', 'Instant device alerts for emergencies and journey updates.'],
                  ['smsEnabled', 'SMS notifications', 'Text backups when mobile data is weak or offline.'],
                  ['emailEnabled', 'Email notifications', 'Account security notices and alert summaries.'],
                  ['checkinReminders', 'Scheduled check-in reminders', 'Reminders before a missed check-in escalates.'],
                  ['safetyAlerts', 'SOS & safety alerts', 'Immediate updates when an alert is triggered or acknowledged.'],
                  ['communityUpdates', 'Community unsafe-zone updates', 'Warnings for newly flagged corridors near you.'],
                ] as const
              ).map(([key, title, desc]) => (
                <Switch
                  key={key}
                  label={title}
                  description={desc}
                  checked={prefs.notifications[key]}
                  onChange={(next) =>
                    setPrefs((cur) => ({
                      ...cur,
                      notifications: { ...cur.notifications, [key]: next },
                    }))
                  }
                />
              ))}
            </div>
          </div>

          <div className="space-y-2 pt-2">
            <p className="text-xs font-bold text-sr-ink-muted">
              Privacy
            </p>
            <div className="divide-y divide-sr-border-subtle rounded-xl border border-sr-border-subtle bg-sr-canvas px-4">
              {(
                [
                  ['shareLocationWithContactsOnly', 'Share live location with trusted contacts only', 'Restrict active tracking links to your chosen circle.'],
                  ['anonymousZoneReports', 'Anonymous unsafe-zone reports', 'Hide your identity when submitting community reports.'],
                  ['telemetryOptIn', 'Contribute anonymized diagnostics', 'Help improve reliability without personal identifiers.'],
                ] as const
              ).map(([key, title, desc]) => (
                <Switch
                  key={key}
                  label={title}
                  description={desc}
                  checked={prefs.privacy[key]}
                  onChange={(next) =>
                    setPrefs((cur) => ({
                      ...cur,
                      privacy: { ...cur.privacy, [key]: next },
                    }))
                  }
                />
              ))}
            </div>

            <label className={LABEL_CLASS}>
              Active journey location retention
              <select
                className={inputClass()}
                value={prefs.privacy.locationRetentionDays}
                onChange={(e) =>
                  setPrefs((cur) => ({
                    ...cur,
                    privacy: {
                      ...cur.privacy,
                      locationRetentionDays: Number(e.target.value) as 30 | 90 | 365,
                    },
                  }))
                }
              >
                <option value={30}>30 days</option>
                <option value={90}>90 days (recommended)</option>
                <option value={365}>365 days</option>
              </select>
            </label>
          </div>

          <button type="submit" disabled={prefsBusy} className={BTN_PRIMARY}>
            {prefsBusy ? 'Saving…' : 'Save preferences'}
          </button>
        </form>
      </div>

      <ActionSheet
        open={confirmSession !== null}
        title={
          confirmSession === 'others'
            ? `Sign out ${otherSessionsCount} other session${otherSessionsCount === 1 ? '' : 's'}?`
            : confirmSession?.isCurrent
            ? 'Sign out of this device?'
            : `Revoke ${confirmSession?.deviceLabel ?? 'session'}?`
        }
        message={
          confirmSession === 'others'
            ? 'All other signed-in devices will need to authenticate again.'
            : confirmSession?.isCurrent
            ? 'Your current browser session will end immediately.'
            : 'That device will be signed out and must sign in again to access your account.'
        }
        confirmLabel={
          confirmSession === 'others'
            ? 'Sign out others'
            : confirmSession?.isCurrent
            ? 'Sign out'
            : 'Revoke session'
        }
        busy={sessionBusyId !== null}
        onConfirm={() => {
          const target = confirmSession;
          setConfirmSession(null);
          if (target === 'others') {
            void revokeOthers();
          } else if (target) {
            void revokeOne(target);
          }
        }}
        onCancel={() => setConfirmSession(null)}
      />
    </div>
  );
}
