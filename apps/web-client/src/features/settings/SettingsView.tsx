import { useState } from 'react';
import { KeyRound, LogOut, ShieldAlert } from 'lucide-react';
import { api } from '../../lib/api';
import { validateStrongPassword, type FieldErrors } from '../../lib/validation';
import { LABEL_CLASS, inputClass, FieldError, BTN_PRIMARY, BTN_BRAND, BTN_SECONDARY, message, StatusTag } from '../../lib/ui';
import type { User, ClientConfig } from '../../types/app';
import { usePqcSession } from '../../components/QuantumCipherBadge';
import { PWAInstallButton } from '../../components/pwa/PWAInstallButton';
import { ThemeToggle } from '../../components/ui/ThemeToggle';
import { PasswordStrength } from '../../components/ui/PasswordStrength';
import { MfaSettingsCard } from '../../components/MfaSettingsCard';
import { AccountPrivacySection } from './AccountPrivacySection';
import { ActionSheet } from '../../components/ui/ActionSheet';
import { PermissionRecovery } from '../../components/ui/PermissionRecovery';

export function Settings({
  config,
  user,
  onUserRefresh,
  setNotice,
  onLogout,
}: {
  config: ClientConfig;
  user: User;
  onUserRefresh: () => Promise<void>;
  setNotice: (value: string) => void;
  onLogout: () => Promise<void>;
}) {
  const pqc = usePqcSession();
  const isPqcActive = pqc.status === 'active' && Boolean(pqc.keyId) && Boolean(pqc.establishedAt);
  const [duressCurrentPwd, setDuressCurrentPwd] = useState('');
  const [duressPwd, setDuressPwd] = useState('');
  const [duressErrors, setDuressErrors] = useState<FieldErrors<'current' | 'duress'>>({});
  const [changeCurrentPwd, setChangeCurrentPwd] = useState('');
  const [changeNewPwd, setChangeNewPwd] = useState('');
  const [changeConfirmPwd, setChangeConfirmPwd] = useState('');
  const [pwdErrors, setPwdErrors] = useState<FieldErrors<'current' | 'next' | 'confirm'>>({});
  const [secBusy, setSecBusy] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signOutBusy, setSignOutBusy] = useState(false);
  const [pushPromptOpen, setPushPromptOpen] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushDenied, setPushDenied] = useState<boolean>(
    () => typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'denied'
  );

  function requestEnablePush() {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'denied') {
        setPushDenied(true);
        setNotice('Notification permission is blocked in browser settings.');
        return;
      }
      if (Notification.permission === 'default') {
        setPushPromptOpen(true);
        return;
      }
    }
    void enablePush();
  }

  async function enablePush() {
    setPushBusy(true);
    try {
      const { enablePushNotifications } = await import('../../lib/push');
      const result = await enablePushNotifications(true);
      const isDenied =
        result === 'denied' ||
        (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'denied');
      setPushDenied(isDenied);
      setNotice(
        result === 'enabled'
          ? 'Safety notifications enabled on this device.'
          : isDenied
          ? 'Notification permission is blocked in browser settings.'
          : 'Web push is unavailable in this browser environment.'
      );
    } finally {
      setPushBusy(false);
    }
  }

  async function disablePush() {
    setPushBusy(true);
    try {
      const { disablePushNotifications } = await import('../../lib/push');
      await disablePushNotifications();
      setNotice('Safety notifications disabled on this device.');
    } finally {
      setPushBusy(false);
    }
  }

  async function saveDuress(event: React.FormEvent) {
    event.preventDefault();
    const errs: FieldErrors<'current' | 'duress'> = {};
    if (!duressCurrentPwd) errs.current = 'Enter your current primary password to authorize this change.';
    if (duressPwd) {
      const strongErr = validateStrongPassword(duressPwd, 'Duress password');
      if (strongErr) errs.duress = strongErr;
      else if (duressPwd === duressCurrentPwd) {
        errs.duress = 'Duress password must be different from your primary password.';
      }
    }
    if (Object.keys(errs).length > 0) {
      setDuressErrors(errs);
      return;
    }
    setDuressErrors({});
    setSecBusy(true);
    try {
      await api('/users/duress-password', {
        method: 'PUT',
        body: JSON.stringify({ currentPassword: duressCurrentPwd, duressPassword: duressPwd || null }),
      });
      setDuressCurrentPwd('');
      setDuressPwd('');
      await onUserRefresh();
      setNotice(duressPwd ? 'Covert duress password configured.' : 'Covert duress password removed.');
    } catch (reason) {
      const msg = message(reason);
      if (msg.toLowerCase().includes('current password')) setDuressErrors({ current: msg });
      else setNotice(msg);
    } finally {
      setSecBusy(false);
    }
  }

  async function savePassword(event: React.FormEvent) {
    event.preventDefault();
    const errs: FieldErrors<'current' | 'next' | 'confirm'> = {};
    if (!changeCurrentPwd) errs.current = 'Current password is required.';
    const nextErr = validateStrongPassword(changeNewPwd, 'New password');
    if (nextErr) errs.next = nextErr;
    else if (changeNewPwd === changeCurrentPwd) {
      errs.next = 'New password must be different from your current password.';
    }
    if (!changeConfirmPwd) errs.confirm = 'Confirm your new password.';
    else if (changeConfirmPwd !== changeNewPwd) errs.confirm = 'Passwords do not match.';

    if (Object.keys(errs).length > 0) {
      setPwdErrors(errs);
      return;
    }
    setPwdErrors({});
    setSecBusy(true);
    try {
      await api('/auth/password/change', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: changeCurrentPwd, newPassword: changeNewPwd }),
      });
      setChangeCurrentPwd('');
      setChangeNewPwd('');
      setChangeConfirmPwd('');
      setNotice('Primary account password updated. Please sign in again.');
      await onLogout();
    } catch (reason) {
      const msg = message(reason);
      if (msg.toLowerCase().includes('current password')) setPwdErrors({ current: msg });
      else setNotice(msg);
    } finally {
      setSecBusy(false);
    }
  }

  return (
    <div>
      <div className="grid gap-6 lg:grid-cols-12">
      {/* Account Summary */}
      <section className="space-y-6 rounded-2xl border border-sr-border-card bg-sr-surface p-5 sm:p-6 lg:col-span-5">
        <div className="flex items-center gap-3.5">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-sr-brand text-base font-bold text-sr-brand-ink">
            {user.name?.[0]?.toUpperCase() ?? 'S'}
          </span>
          <div className="min-w-0">
            <h2 className="break-words text-base font-bold leading-snug text-sr-ink">{user.name}</h2>
            <p className="text-sm leading-snug text-sr-ink-muted [overflow-wrap:anywhere]">{user.email}</p>
          </div>
        </div>

        <dl className="divide-y divide-sr-border-subtle text-sm">
          <div className="flex items-center justify-between gap-2 py-3">
            <dt className="text-sr-ink-muted">Two-factor auth (MFA)</dt>
            <dd>
              <StatusTag
                tone={user.mfaEnabled ? 'emerald' : user.role === 'admin' ? 'crimson' : 'neutral'}
                label={user.mfaEnabled ? 'Enabled' : user.role === 'admin' ? 'Required' : 'Not set'}
              />
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2 py-3">
            <dt className="text-sr-ink-muted">Covert duress code</dt>
            <dd>
              <StatusTag
                tone={user.hasDuressPassword ? 'emerald' : 'neutral'}
                label={user.hasDuressPassword ? 'Active' : 'Not set'}
              />
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2 py-3">
            <dt className="text-sr-ink-muted">Email verified</dt>
            <dd>
              <StatusTag
                tone={user.emailVerified ? 'emerald' : 'neutral'}
                label={user.emailVerified ? 'Verified' : 'Unverified'}
              />
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2 py-3">
            <dt className="text-sr-ink-muted">Phone verified</dt>
            <dd>
              <StatusTag
                tone={user.phoneVerified ? 'emerald' : 'neutral'}
                label={user.phoneVerified ? 'Verified' : 'Unverified'}
              />
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2 py-3">
            <dt className="text-sr-ink-muted">Emergency number</dt>
            <dd className="font-mono font-semibold text-sr-ink">
              {config.market.emergencyNumber} (manual)
            </dd>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 py-3">
            <dt className="text-sr-ink-muted">Session cipher</dt>
            <dd
              className={`min-w-0 text-right font-mono text-xs font-semibold [overflow-wrap:anywhere] ${
                isPqcActive ? 'text-sr-success-soft-ink' : 'text-sr-ink-secondary'
              }`}
            >
              {isPqcActive ? pqc.cipherLabel : 'Standard protection'}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2 py-3">
            <dt className="text-sr-ink-muted">Session protection</dt>
            <dd className="font-semibold text-sr-ink">HTTP-only cookies</dd>
          </div>
        </dl>

        <PWAInstallButton variant="card" />

        <div className="space-y-2.5 rounded-xl border border-sr-border-card bg-sr-inset p-4">
          <p className="text-sm font-bold text-sr-ink">Appearance</p>
          <ThemeToggle />
        </div>

        <div className="space-y-2.5 rounded-xl border border-sr-border-card bg-sr-inset p-4">
          <div>
            <p className="text-sm font-bold text-sr-ink">Device push notifications</p>
            <p className="mt-0.5 text-xs text-sr-ink-muted">
              Get immediate check-in reminders and emergency status updates on this device.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={pushBusy}
              aria-busy={pushBusy}
              className={BTN_SECONDARY}
              onClick={requestEnablePush}
            >
              {pushBusy ? 'Updating…' : 'Turn on alerts'}
            </button>
            <button
              type="button"
              disabled={pushBusy}
              aria-busy={pushBusy}
              className={BTN_SECONDARY}
              onClick={() => void disablePush()}
            >
              Turn off alerts
            </button>
          </div>
          {pushDenied && (
            <PermissionRecovery
              permission="notifications"
              onRetry={requestEnablePush}
              busy={pushBusy}
            />
          )}
        </div>

        <button
          type="button"
          className={`${BTN_SECONDARY} min-h-[44px] w-full [overflow-wrap:anywhere]`}
          onClick={() => void onLogout()}
        >
          <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Sign out on this device</span>
        </button>
      </section>

      {/* Security, MFA & Duress Controls */}
      <div className="space-y-6 lg:col-span-7">
        <MfaSettingsCard user={user} onUserRefresh={onUserRefresh} setNotice={setNotice} />

        <form
          onSubmit={(e) => void saveDuress(e)}
          noValidate
          className="space-y-4 rounded-2xl border border-sr-border-card bg-sr-surface p-5 sm:p-6"
        >
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sr-brand-soft text-sr-brand-text">
              <ShieldAlert className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h3 className="text-base font-bold text-sr-ink">Covert duress password</h3>
              <p className="mt-0.5 text-sm leading-relaxed text-sr-ink-muted">
                Entering this alternate password at sign-in opens SafeRoam normally while silently dispatching a critical
                alert to your trusted circle.
              </p>
            </div>
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2">
            <label className={LABEL_CLASS}>
              Current primary password
              <input
                className={inputClass(duressErrors.current)}
                type="password"
                autoComplete="current-password"
                aria-invalid={Boolean(duressErrors.current)}
                value={duressCurrentPwd}
                onChange={(e) => {
                  setDuressCurrentPwd(e.target.value);
                  setDuressErrors((cur) => ({ ...cur, current: undefined }));
                }}
              />
              <FieldError message={duressErrors.current} />
            </label>
            <label className={LABEL_CLASS}>
              Duress password (blank clears)
              <input
                className={inputClass(duressErrors.duress)}
                type="password"
                autoComplete="new-password"
                aria-invalid={Boolean(duressErrors.duress)}
                placeholder="8+ chars, uppercase & number"
                value={duressPwd}
                onChange={(e) => {
                  setDuressPwd(e.target.value);
                  setDuressErrors((cur) => ({ ...cur, duress: undefined }));
                }}
              />
              <FieldError message={duressErrors.duress} />
            </label>
          </div>
          <button className={BTN_BRAND} type="submit" disabled={secBusy}>
            <KeyRound className="h-4 w-4" /> {secBusy ? 'Saving…' : 'Save duress password'}
          </button>
        </form>

        <form
          onSubmit={(e) => void savePassword(e)}
          noValidate
          className="space-y-4 rounded-2xl border border-sr-border-card bg-sr-surface p-5 sm:p-6"
        >
          <div>
            <h3 className="text-base font-bold text-sr-ink">Change primary password</h3>
            <p className="mt-0.5 text-sm text-sr-ink-muted">Update your primary password anytime.</p>
          </div>
          <div className="grid gap-3.5 sm:grid-cols-2">
            <label className={`${LABEL_CLASS} sm:col-span-2`}>
              Current password
              <input
                className={inputClass(pwdErrors.current)}
                type="password"
                autoComplete="current-password"
                aria-invalid={Boolean(pwdErrors.current)}
                value={changeCurrentPwd}
                onChange={(e) => {
                  setChangeCurrentPwd(e.target.value);
                  setPwdErrors((cur) => ({ ...cur, current: undefined }));
                }}
              />
              <FieldError message={pwdErrors.current} />
            </label>
            <label className={LABEL_CLASS}>
              New password
              <input
                className={inputClass(pwdErrors.next)}
                type="password"
                autoComplete="new-password"
                aria-invalid={Boolean(pwdErrors.next)}
                placeholder="8+ chars, uppercase & number"
                value={changeNewPwd}
                onChange={(e) => {
                  setChangeNewPwd(e.target.value);
                  setPwdErrors((cur) => ({ ...cur, next: undefined }));
                }}
              />
              <PasswordStrength value={changeNewPwd} />
              <FieldError message={pwdErrors.next} />
            </label>
            <label className={LABEL_CLASS}>
              Confirm new password
              <input
                className={inputClass(pwdErrors.confirm)}
                type="password"
                autoComplete="new-password"
                aria-invalid={Boolean(pwdErrors.confirm)}
                placeholder="Re-enter new password"
                value={changeConfirmPwd}
                onChange={(e) => {
                  setChangeConfirmPwd(e.target.value);
                  setPwdErrors((cur) => ({ ...cur, confirm: undefined }));
                }}
              />
              <FieldError message={pwdErrors.confirm} />
            </label>
          </div>
          <button className={BTN_PRIMARY} type="submit" disabled={secBusy}>
            {secBusy ? 'Updating…' : 'Update password'}
          </button>
        </form>
      </div>
      </div>
      <AccountPrivacySection
        user={user}
        onUserRefresh={onUserRefresh}
        setNotice={setNotice}
        onLogout={onLogout}
      />

      <ActionSheet
        open={confirmSignOut}
        title="Sign out on this device?"
        message="You will need to sign back in to monitor journeys or view alerts on this browser."
        confirmLabel="Sign out"
        cancelLabel="Stay signed in"
        busy={signOutBusy}
        onConfirm={() => {
          setSignOutBusy(true);
          void onLogout().finally(() => {
            setSignOutBusy(false);
            setConfirmSignOut(false);
          });
        }}
        onCancel={() => setConfirmSignOut(false)}
      />

      <ActionSheet
        open={pushPromptOpen}
        title="Allow safety notifications?"
        message="SafeRoam uses notifications to alert you about check-in deadlines and emergency updates. Your browser will ask next."
        confirmLabel="Continue"
        cancelLabel="Not now"
        busy={pushBusy}
        onConfirm={() => {
          setPushPromptOpen(false);
          void enablePush();
        }}
        onCancel={() => setPushPromptOpen(false)}
      />
    </div>
  );
}

export default Settings;
