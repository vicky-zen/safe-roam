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
import { FieldError, StatusTag, message } from '../../lib/ui';
import type { User, UserPreferences, UserSessionItem } from '../../types/app';
import { ActionSheet } from '../../components/ui/ActionSheet';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { InputField, SelectField } from '../../components/ui/FormField';
import { SectionHeader } from '../../components/ui/SectionHeader';
import { Switch } from '../../components/ui/Switch';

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
      {/* Left column: Verification + Data Export + Danger Zone (Account Deletion) */}
      <div className="space-y-6 lg:col-span-5">
        <Card as="section" padding="lg" className="space-y-4">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] border border-sr-success bg-sr-success-soft text-sr-success-soft-ink">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </span>
            <SectionHeader
              as="h3"
              title="Email verification & phone verification"
              description="Verify both channels so recovery notices and safety alerts always reach you."
            />
          </div>

          <div className="space-y-3">
            <Card variant="inset" padding="sm" className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-sm font-bold text-sr-ink">
                  <Mail className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Email verification</span>
                </p>
                <p className="text-xs leading-snug text-sr-ink-muted [overflow-wrap:anywhere]">{user.email}</p>
              </div>
              {user.emailVerified ? (
                <StatusTag tone="emerald" label="Verified" />
              ) : (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={verifyBusy}
                  onClick={() => void requestCode('email')}
                >
                  Verify
                </Button>
              )}
            </Card>

            <Card variant="inset" padding="sm" className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-sm font-bold text-sr-ink">
                  <Phone className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Phone verification</span>
                </p>
                <p className="text-xs leading-snug text-sr-ink-muted [overflow-wrap:anywhere]">
                  {user.phone || 'Not added'}
                </p>
              </div>
              {user.phoneVerified ? (
                <StatusTag tone="emerald" label="Verified" />
              ) : (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={verifyBusy || !user.phone}
                  onClick={() => void requestCode('phone')}
                >
                  Verify
                </Button>
              )}
              {phoneUnavailableMsg && (
                <p className="w-full text-xs font-medium text-sr-ink-muted [overflow-wrap:anywhere]" role="status">
                  {phoneUnavailableMsg}
                </p>
              )}
            </Card>
          </div>

          {activeChannel && (
            <form
              onSubmit={(e) => void confirmCode(e)}
              noValidate
              className="space-y-3 rounded-[12px] border border-sr-border-card p-3.5"
            >
              <InputField
                label={`Enter 6-digit ${activeChannel} code`}
                className="font-mono tracking-widest"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="123456"
                error={verifyError}
                value={verificationCode}
                onChange={(e) => {
                  setVerificationCode(e.target.value);
                  setVerifyError('');
                }}
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  type="submit"
                  variant="primary"
                  loading={verifyBusy}
                  icon={<CheckCircle2 className="h-4 w-4" />}
                >
                  Confirm code
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={verifyBusy}
                  onClick={() => void requestCode(activeChannel)}
                >
                  Resend
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setActiveChannel(null);
                    setVerificationCode('');
                    setVerifyError('');
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          )}

          {!activeChannel && verifyError && (
            <div className="flex flex-wrap items-center gap-2">
              <FieldError message={verifyError} />
              <Button
                type="button"
                variant="secondary"
                disabled={verifyBusy}
                onClick={() => void requestCode('email')}
              >
                Try again
              </Button>
            </div>
          )}
        </Card>

        <Card as="section" padding="lg" className="space-y-4">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] border border-sr-border-subtle bg-sr-inset text-sr-ink">
              <Download className="h-5 w-5" aria-hidden="true" />
            </span>
            <SectionHeader
              as="h3"
              title="Export your data"
              description="Download a portable JSON copy of your profile, saved preferences, trusted contacts, and active sessions. Passwords, duress codes, MFA secrets, and tokens are never included."
            />
          </div>
          <Button
            type="button"
            variant="secondary"
            fullWidth
            loading={exportBusy}
            icon={<Download className="h-4 w-4" />}
            onClick={() => void downloadDataExport()}
          >
            {exportBusy ? 'Preparing export…' : 'Download JSON export'}
          </Button>
          {exportBusy && (
            <p role="status" className="text-xs text-sr-ink-muted">
              Building your account export file. Your download will start automatically.
            </p>
          )}
        </Card>

        {/* Separated Danger Zone */}
        <Card as="section" padding="lg" className="space-y-4 border-sr-warning">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] border border-sr-warning bg-sr-warning-soft text-sr-warning-soft-ink">
              <Trash2 className="h-5 w-5" aria-hidden="true" />
            </span>
            <SectionHeader
              as="h3"
              eyebrow="Danger zone"
              title="Delete account"
              description="Deletion starts a 30-day grace period. Signing back in within 30 days cancels the request automatically."
            />
          </div>

          <Card variant="inset" padding="sm">
            <ul className="space-y-1.5 text-xs leading-relaxed text-sr-ink-secondary">
              <li>• Travel sessions, GPS pings, and check-ins are purged at final deletion.</li>
              <li>• Evidence vault items are deleted unless under an active legal hold.</li>
              <li>• Past safety alerts and delivery logs are anonymized and kept for 1 year for audit.</li>
              <li>• Community unsafe-zone reports stay anonymized; your reporter link and votes are removed.</li>
              <li>• Security and admin audit logs stay immutable with a pseudonymous user ID.</li>
            </ul>
          </Card>

          {!deleteOpen ? (
            <Button
              type="button"
              variant="secondary"
              fullWidth
              icon={<Trash2 className="h-4 w-4" />}
              onClick={() => {
                setDeleteOpen(true);
                setDeleteError('');
              }}
            >
              Schedule account deletion
            </Button>
          ) : (
            <form onSubmit={(e) => void submitAccountDeletion(e)} noValidate className="space-y-3">
              <InputField
                label="Current password"
                type="password"
                autoComplete="current-password"
                invalid={Boolean(deleteError)}
                value={deletePassword}
                onChange={(e) => {
                  setDeletePassword(e.target.value);
                  setDeleteError('');
                }}
              />
              <InputField
                label="Type DELETE to confirm"
                className="font-mono"
                placeholder="DELETE"
                error={deleteError}
                value={deleteConfirmText}
                onChange={(e) => {
                  setDeleteConfirmText(e.target.value);
                  setDeleteError('');
                }}
              />
              <div className="flex flex-wrap gap-2">
                <Button type="submit" variant="destructiveText" loading={deleteBusy}>
                  {deleteBusy ? 'Scheduling…' : 'Confirm deletion'}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setDeleteOpen(false);
                    setDeletePassword('');
                    setDeleteConfirmText('');
                    setDeleteError('');
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          )}
        </Card>
      </div>

      {/* Right column: Active Sessions + Notification & Privacy Preferences */}
      <div className="space-y-6 lg:col-span-7">
        <Card as="section" padding="lg" className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] border border-sr-border-subtle bg-sr-inset text-sr-ink">
                <Laptop className="h-5 w-5" aria-hidden="true" />
              </span>
              <SectionHeader
                as="h3"
                title="Active sessions"
                description="Review signed-in devices and revoke any session immediately."
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                aria-label="Refresh sessions"
                disabled={sessionsLoading}
                icon={<RefreshCw className={`h-4 w-4 ${sessionsLoading ? 'animate-spin' : ''}`} />}
                onClick={() => void loadSessions()}
              >
                Refresh
              </Button>
              {otherSessionsCount > 0 && (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={sessionBusyId === '__others__'}
                  onClick={() => setConfirmSession('others')}
                >
                  Sign out others ({otherSessionsCount})
                </Button>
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
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-sr-ink [overflow-wrap:anywhere]">
                        {session.deviceLabel}
                      </span>
                      {session.isCurrent && <StatusTag tone="emerald" label="This device" />}
                    </div>
                    <p className="mt-0.5 text-xs text-sr-ink-muted [overflow-wrap:anywhere]">
                      Last active {formatDateTime(session.lastSeenAt)}
                      {session.ipAddress ? ` · ${session.ipAddress}` : ''}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={sessionBusyId === session.jti}
                    onClick={() => setConfirmSession(session)}
                  >
                    {sessionBusyId === session.jti ? 'Revoking…' : session.isCurrent ? 'Sign out' : 'Revoke'}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card padding="lg">
          <form onSubmit={(e) => void savePreferences(e)} className="space-y-5">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] border border-sr-border-subtle bg-sr-inset text-sr-ink">
                <SlidersHorizontal className="h-5 w-5" aria-hidden="true" />
              </span>
              <SectionHeader
                as="h3"
                title="Notification and privacy preferences"
                description="These preferences are saved to your account and synced across devices."
              />
            </div>

            <div className="space-y-2">
              <p className="text-xs font-bold text-sr-ink-muted">Notification preferences</p>
              <div className="divide-y divide-sr-border-subtle rounded-[12px] border border-sr-border-subtle bg-sr-canvas px-4">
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

            <div className="space-y-3 pt-1">
              <p className="text-xs font-bold text-sr-ink-muted">Privacy preferences</p>
              <div className="divide-y divide-sr-border-subtle rounded-[12px] border border-sr-border-subtle bg-sr-canvas px-4">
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

              <SelectField
                label="Active journey location retention"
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
              </SelectField>
            </div>

            <Button type="submit" variant="primary" size="lg" loading={prefsBusy}>
              {prefsBusy ? 'Saving…' : 'Save preferences'}
            </Button>
          </form>
        </Card>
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
