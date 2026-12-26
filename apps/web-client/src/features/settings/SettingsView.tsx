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
  const [duressCurrentPwd, setDuressCurrentPwd] = useState('');
  const [duressPwd, setDuressPwd] = useState('');
  const [duressErrors, setDuressErrors] = useState<FieldErrors<'current' | 'duress'>>({});
  const [changeCurrentPwd, setChangeCurrentPwd] = useState('');
  const [changeNewPwd, setChangeNewPwd] = useState('');
  const [changeConfirmPwd, setChangeConfirmPwd] = useState('');
  const [pwdErrors, setPwdErrors] = useState<FieldErrors<'current' | 'next' | 'confirm'>>({});
  const [secBusy, setSecBusy] = useState(false);

  async function enablePush() {
    const { enablePushNotifications } = await import('../../lib/push');
    const result = await enablePushNotifications(true);
    setNotice(
      result === 'enabled'
        ? 'Safety notifications enabled on this device.'
        : result === 'denied'
        ? 'Notification permission is blocked in browser settings.'
        : 'Web push is unavailable in this browser environment.'
    );
  }

  async function disablePush() {
    const { disablePushNotifications } = await import('../../lib/push');
    await disablePushNotifications();
    setNotice('Safety notifications disabled on this device.');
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
      setNotice('Primary account password updated.');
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
      <section className="space-y-6 rounded-3xl border border-[#E8E3DC] bg-white p-5 sm:p-6 dark:border-[#252A36] dark:bg-[#14171F] lg:col-span-5">
        <div className="flex items-center gap-3.5">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#111318] text-base font-bold text-white dark:bg-[#F5F3EF] dark:text-[#111318]">
            {user.name?.[0]?.toUpperCase() ?? 'S'}
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-base font-extrabold text-[#111318] dark:text-[#F5F3EF]">{user.name}</h2>
            <p className="truncate text-xs text-[#5C6270] dark:text-[#949BA8]">{user.email}</p>
          </div>
        </div>

        <dl className="divide-y divide-[#EFECE7] text-sm dark:divide-[#252A36]">
          <div className="flex items-center justify-between gap-2 py-3">
            <dt className="text-[#5C6270] dark:text-[#949BA8]">Two-factor auth (MFA)</dt>
            <dd>
              <StatusTag
                tone={user.mfaEnabled ? 'emerald' : user.role === 'admin' ? 'crimson' : 'neutral'}
                label={user.mfaEnabled ? 'Enabled' : user.role === 'admin' ? 'Required' : 'Not set'}
              />
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2 py-3">
            <dt className="text-[#5C6270] dark:text-[#949BA8]">Covert duress code</dt>
            <dd>
              <StatusTag
                tone={user.hasDuressPassword ? 'emerald' : 'neutral'}
                label={user.hasDuressPassword ? 'Active' : 'Not set'}
              />
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2 py-3">
            <dt className="text-[#5C6270] dark:text-[#949BA8]">Email verified</dt>
            <dd>
              <StatusTag
                tone={user.emailVerified ? 'emerald' : 'neutral'}
                label={user.emailVerified ? 'Verified' : 'Unverified'}
              />
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2 py-3">
            <dt className="text-[#5C6270] dark:text-[#949BA8]">Phone verified</dt>
            <dd>
              <StatusTag
                tone={user.phoneVerified ? 'emerald' : 'neutral'}
                label={user.phoneVerified ? 'Verified' : 'Unverified'}
              />
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2 py-3">
            <dt className="text-[#5C6270] dark:text-[#949BA8]">Emergency number</dt>
            <dd className="font-mono font-semibold text-[#111318] dark:text-[#F5F3EF]">
              {config.market.emergencyNumber} (manual)
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2 py-3">
            <dt className="text-[#5C6270] dark:text-[#949BA8]">Session cipher</dt>
            <dd className="text-right font-mono text-xs font-semibold text-[#047857] dark:text-[#6EE7B7]">
              {pqc.cipherLabel}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2 py-3">
            <dt className="text-[#5C6270] dark:text-[#949BA8]">Session protection</dt>
            <dd className="font-semibold text-[#111318] dark:text-[#F5F3EF]">HTTP-only cookies</dd>
          </div>
        </dl>

        <PWAInstallButton variant="card" />

        <div className="space-y-2.5 rounded-2xl border border-[#EFECE7] bg-[#FAF9F7] p-4 dark:border-[#252A36] dark:bg-[#1C202B]">
          <p className="text-xs font-bold text-[#111318] dark:text-[#F5F3EF]">Appearance</p>
          <ThemeToggle />
        </div>

        <div className="space-y-2.5 rounded-2xl border border-[#EFECE7] bg-[#FAF9F7] p-4 dark:border-[#252A36] dark:bg-[#1C202B]">
          <p className="text-xs font-bold text-[#111318] dark:text-[#F5F3EF]">Device push notifications</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BTN_SECONDARY} onClick={() => void enablePush()}>
              Enable
            </button>
            <button type="button" className={BTN_SECONDARY} onClick={() => void disablePush()}>
              Disable
            </button>
          </div>
        </div>

        <button
          type="button"
          className={`${BTN_SECONDARY} w-full text-[#D92D4B] dark:text-[#FDA4AF]`}
          onClick={() => void onLogout()}
        >
          <LogOut className="h-4 w-4" /> Sign out on this device
        </button>
      </section>

      {/* Security, MFA & Duress Controls */}
      <div className="space-y-6 lg:col-span-7">
        <MfaSettingsCard user={user} onUserRefresh={onUserRefresh} setNotice={setNotice} />

        <form
          onSubmit={(e) => void saveDuress(e)}
          noValidate
          className="space-y-4 rounded-3xl border border-[#E8E3DC] bg-white p-5 sm:p-6 dark:border-[#252A36] dark:bg-[#14171F]"
        >
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#FFF1F2] text-[#D92D4B] dark:bg-[#F04462]/15 dark:text-[#F04462]">
              <ShieldAlert className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-base font-extrabold text-[#111318] dark:text-[#F5F3EF]">Covert Duress Password</h3>
              <p className="mt-0.5 text-xs leading-relaxed text-[#5C6270] dark:text-[#949BA8]">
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
          className="space-y-4 rounded-3xl border border-[#E8E3DC] bg-white p-5 sm:p-6 dark:border-[#252A36] dark:bg-[#14171F]"
        >
          <div>
            <h3 className="text-base font-extrabold text-[#111318] dark:text-[#F5F3EF]">Change Primary Password</h3>
            <p className="mt-0.5 text-xs text-[#5C6270] dark:text-[#949BA8]">Rotate your primary password anytime.</p>
          </div>
          <div className="grid gap-3.5 sm:grid-cols-2">
            <label className={`${LABEL_CLASS} sm:col-span-2`}>
              Current password
              <input
                className={inputClass(pwdErrors.current)}
                type="password"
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
    </div>
  );
}

export default Settings;
