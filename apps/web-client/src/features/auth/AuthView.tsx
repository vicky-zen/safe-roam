import { useState } from 'react';
import {
  ArrowRight,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Compass,
  Eye,
  EyeOff,
  Info,
  LoaderCircle,
  Lock,
} from 'lucide-react';
import { api, ApiError, login } from '../../lib/api';
import { validateEmail, validateFullName, validateLoginPassword, validatePhone, validateStrongPassword, type FieldErrors } from '../../lib/validation';
import { LABEL_CLASS, inputClass, FieldError, BTN_PRIMARY, BTN_SECONDARY, message, BrandMark } from '../../lib/ui';
import type { ClientConfig } from '../../types/app';
import { QuantumCipherBadge, usePqcSession } from '../../components/QuantumCipherBadge';
import { ThemeToggle } from '../../components/ui/ThemeToggle';
import { PasswordStrength } from '../../components/ui/PasswordStrength';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import pwaLoginBgLight from '../../assets/login-bg-pwa-light.svg';
import pwaLoginBgDark from '../../assets/login-bg-pwa-dark.svg';

export function Auth({
  onReady,
  config,
  sessionExpired = false,
  statusNotice = '',
}: {
  onReady: (info?: { deletionCanceled?: boolean }) => void;
  config: ClientConfig;
  sessionExpired?: boolean;
  statusNotice?: string;
}) {
  const pqc = usePqcSession();
  const urlResetToken =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('resetToken') ?? '' : '';
  const [mode, setMode] = useState<'login' | 'register' | 'forgot' | 'mfa'>(
    urlResetToken ? 'forgot' : 'login'
  );
  const [mfaMethod, setMfaMethod] = useState<'totp' | 'recovery'>('totp');
  const [mfaCode, setMfaCode] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState(config.market.defaultPhonePrefix);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [resetToken, setResetToken] = useState(urlResetToken);
  const [newPassword, setNewPassword] = useState('');
  const [resetStep, setResetStep] = useState<'request' | 'confirm'>(
    urlResetToken ? 'confirm' : 'request'
  );
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [error, setError] = useState('');
  const [errorShakeKey, setErrorShakeKey] = useState(0);
  const [info, setInfo] = useState('');
  const [fieldErrors, setFieldErrors] = useState<
    FieldErrors<'name' | 'phone' | 'email' | 'password' | 'mfaCode' | 'resetToken' | 'newPassword' | 'terms' | 'privacy'>
  >({});

  const isPqcActive = pqc.status === 'active' && Boolean(pqc.keyId) && Boolean(pqc.establishedAt);
  const sessionProtectionLabel = isPqcActive
    ? 'Protected session'
    : pqc.status === 'negotiating'
    ? 'Checking security…'
    : 'Standard protection';

  function handlePasswordKeyEvent(event: React.KeyboardEvent<HTMLInputElement>) {
    setCapsLockOn(event.getModifierState('CapsLock'));
  }

  function clearFieldError(key: keyof typeof fieldErrors) {
    setFieldErrors((cur) => {
      if (!cur[key]) return cur;
      const next = { ...cur };
      delete next[key];
      return next;
    });
  }

  function validateAuthForm(): boolean {
    const next: typeof fieldErrors = {};
    const emailErr = validateEmail(email);
    if (emailErr) next.email = emailErr;

    if (mode === 'register') {
      const nameErr = validateFullName(name);
      if (nameErr) next.name = nameErr;
      const phoneErr = validatePhone(phone, true);
      if (phoneErr) next.phone = phoneErr;
      const pwdErr = validateStrongPassword(password, 'Password');
      if (pwdErr) next.password = pwdErr;
      if (!termsAccepted) next.terms = 'You must accept the Terms of Service to continue.';
      if (!privacyAccepted) next.privacy = 'You must accept the Privacy Policy to continue.';
    } else if (mode === 'login') {
      const pwdErr = validateLoginPassword(password);
      if (pwdErr) next.password = pwdErr;
    } else if (mode === 'mfa') {
      const cleaned = mfaCode.trim();
      if (mfaMethod === 'totp' && !/^\d{6}$/.test(cleaned.replace(/\s+/g, ''))) {
        next.mfaCode = 'Enter the 6-digit code from your authenticator app.';
      } else if (mfaMethod === 'recovery' && cleaned.length < 4) {
        next.mfaCode = 'Enter one of your unused backup recovery codes.';
      }
    } else if (mode === 'forgot' && resetStep === 'confirm') {
      if (!resetToken.trim() || resetToken.trim().length < 6) {
        next.resetToken = 'Enter the one-time reset code sent to your email.';
      }
      const newPwdErr = validateStrongPassword(newPassword, 'New password');
      if (newPwdErr) next.newPassword = newPwdErr;
    }

    setFieldErrors(next);
    const ok = Object.keys(next).length === 0;
    if (!ok) setErrorShakeKey((k) => k + 1);
    return ok;
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setInfo('');
    if (!validateAuthForm()) return;

    setBusy(true);
    try {
      if (mode === 'mfa') {
        const cleaned = mfaCode.trim();
        const result = await login(
          email.trim(),
          password,
          mfaMethod === 'totp'
            ? { totpCode: cleaned.replace(/\s+/g, '') }
            : { recoveryCode: cleaned.toUpperCase() }
        );
        setMfaCode('');
        onReady(result);
        return;
      }
      if (mode === 'forgot') {
        if (resetStep === 'request') {
          const res = await api<{ message: string; resetTokenPreview?: string }>(
            '/auth/password/forgot',
            { method: 'POST', body: JSON.stringify({ email: email.trim() }) },
            false
          );
          if (res.resetTokenPreview) setResetToken(res.resetTokenPreview);
          setInfo(res.message || 'If an account matches that email, reset instructions have been sent.');
          setResetStep('confirm');
        } else {
          await api(
            '/auth/password/reset',
            { method: 'POST', body: JSON.stringify({ token: resetToken.trim(), newPassword }) },
            false
          );
          setInfo(
            'Your password has been updated. Your covert duress password was cleared for security — set a new one in Settings after signing in.'
          );
          setMode('login');
          setResetStep('request');
          setPassword('');
          setNewPassword('');
          setFieldErrors({});
        }
        return;
      }
      if (mode === 'register') {
        await api(
          '/auth/register',
          {
            method: 'POST',
            body: JSON.stringify({
              name: name.trim(),
              email: email.trim(),
              phone: phone.trim(),
              password,
              termsAccepted,
              privacyAccepted,
            }),
          },
          false
        );
      }
      const result = await login(email.trim(), password);
      onReady(result);
    } catch (reason) {
      if (
        reason instanceof ApiError &&
        (reason.code === 'MFA_REQUIRED' || reason.details?.mfaRequired === true)
      ) {
        setMode('mfa');
        setMfaMethod('totp');
        setMfaCode('');
        setFieldErrors({});
        setInfo('Enter the 6-digit code from your authenticator app or use a recovery code.');
        return;
      }
      setError(message(reason));
      setErrorShakeKey((k) => k + 1);
    } finally {
      setBusy(false);
    }
  }

  async function enterDemo() {
    if (!__SAFEROAM_DEMO_MODE__) return;
    setBusy(true);
    setError('');
    setFieldErrors({});
    try {
      const result = await login('asha@saferoam.app', 'SafeRoam2026!');
      onReady(result);
    } catch (reason) {
      setError(message(reason));
      setErrorShakeKey((k) => k + 1);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="min-h-dvh bg-sr-canvas text-sr-ink transition-colors focus:outline-none lg:grid lg:grid-cols-12"
    >
      {/* Desktop Red & Black Contour Panel */}
      <section className="relative hidden overflow-hidden border-r border-sr-border-subtle bg-sr-canvas lg:col-span-6 lg:flex lg:flex-col lg:justify-between lg:p-12 xl:col-span-7 xl:p-16">
        <img
          src={pwaLoginBgLight}
          alt=""
          aria-hidden="true"
          width={1200}
          height={900}
          decoding="async"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover dark:hidden"
        />
        <img
          src={pwaLoginBgDark}
          alt=""
          aria-hidden="true"
          width={1200}
          height={900}
          decoding="async"
          className="pointer-events-none absolute inset-0 hidden h-full w-full object-cover dark:block"
        />

        <div className="relative z-10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <BrandMark size="md" />
            <div>
              <p className="text-base font-bold tracking-tight text-sr-ink">SafeRoam</p>
              <p className="text-xs font-medium text-sr-ink-secondary">
                {config.market.countryName}-first personal safety
              </p>
            </div>
          </div>
          <p className="text-xs font-semibold text-sr-ink-secondary tabular">
            Passive monitoring · {config.market.emergencyNumber} handoff
          </p>
        </div>

        <div className="relative z-10 max-w-xl space-y-6">
          <p className="inline-flex items-center gap-2 text-sm font-bold tracking-tight text-sr-brand-text">
            <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Passive protection · {sessionProtectionLabel}</span>
          </p>
          <h1 className="text-balance text-4xl font-bold tracking-tight text-sr-ink leading-[1.12] xl:text-5xl">
            Move freely.
            <br />
            Stay quietly connected.
          </h1>
          <p className="max-w-lg text-base leading-relaxed text-sr-ink-secondary">
            SafeRoam watches over the journeys you choose to share—detecting unexpected stops, late arrivals, and
            silence, then escalating calmly to your trusted circle.
          </p>

          <div className="grid grid-cols-3 gap-6 border-t border-sr-border-card pt-6 text-sr-ink">
            <div>
              <p className="text-xs font-medium text-sr-ink-muted">Connection</p>
              <p className="mt-1 text-sm font-bold">{sessionProtectionLabel}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-sr-ink-muted">Alerts</p>
              <p className="mt-1 text-sm font-bold">Trusted circle</p>
            </div>
            <div>
              <p className="text-xs font-medium text-sr-ink-muted">Response model</p>
              <p className="mt-1 text-sm font-bold tabular">Human-led {config.market.emergencyNumber}</p>
            </div>
          </div>
        </div>
      </section>

      {/* Clean Authentication Column */}
      <section className="flex min-h-dvh flex-col justify-between pt-[max(1.25rem,env(safe-area-inset-top))] pr-[max(1rem,env(safe-area-inset-right))] pb-[max(1.25rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] sm:pt-[max(1.5rem,env(safe-area-inset-top))] sm:pr-[max(2rem,env(safe-area-inset-right))] sm:pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pl-[max(2rem,env(safe-area-inset-left))] lg:col-span-6 lg:px-14 xl:col-span-5">
        <div className="mx-auto flex w-full max-w-md items-center justify-between gap-2.5">
          <div className="flex min-w-0 items-center gap-2.5 lg:hidden">
            <BrandMark size="sm" />
            <div className="min-w-0">
              <p className="break-words text-base font-bold leading-snug tracking-tight text-sr-ink">SafeRoam</p>
              <p className="break-words text-xs leading-snug text-sr-ink-muted">Personal safety</p>
            </div>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <QuantumCipherBadge compact />
            <ThemeToggle compact />
          </div>
        </div>

        <div className="mx-auto my-5 w-full max-w-md space-y-5 animate-fade-up sm:my-6 lg:my-8">
          {/* Mobile & Tablet Contour Welcome Banner */}
          <div className="relative overflow-hidden rounded-2xl border border-sr-border-card bg-sr-canvas lg:hidden">
            <img
              src={pwaLoginBgLight}
              alt=""
              aria-hidden="true"
              width={1200}
              height={900}
              decoding="async"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover dark:hidden"
            />
            <img
              src={pwaLoginBgDark}
              alt=""
              aria-hidden="true"
              width={1200}
              height={900}
              decoding="async"
              className="pointer-events-none absolute inset-0 hidden h-full w-full object-cover dark:block"
            />
            <div className="relative z-10 flex min-h-[124px] flex-col justify-end p-5">
              <p className="inline-flex items-center gap-1.5 text-xs font-bold text-sr-brand-text">
                <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{sessionProtectionLabel}</span>
              </p>
              <h1 className="mt-1 text-balance text-xl font-bold tracking-tight text-sr-ink">
                Move freely. Stay quietly connected.
              </h1>
            </div>
          </div>

          <div className="rounded-2xl border border-sr-border-card bg-sr-surface p-6 shadow-sm sm:p-8">
            {sessionExpired && (
              <div
                role="status"
                className="mb-5 flex items-start gap-2.5 rounded-[10px] border border-sr-warning bg-sr-warning-soft px-3.5 py-2.5 text-xs font-bold text-sr-warning-soft-ink"
              >
                <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Your session expired for your security. Sign in again to continue.</span>
              </div>
            )}
            {statusNotice && (
              <div
                role="status"
                className="mb-5 flex items-start gap-2.5 rounded-[10px] border border-sr-success bg-sr-success-soft px-3.5 py-2.5 text-xs font-bold text-sr-success-soft-ink"
              >
                <CircleCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{statusNotice}</span>
              </div>
            )}

            {/* Segmented Switcher */}
            {mode !== 'forgot' && mode !== 'mfa' && (
              <SegmentedControl
                ariaLabel="Account access"
                className="mb-6"
                value={mode}
                onChange={(next) => {
                  setMode(next);
                  setShowPassword(false);
                  setError('');
                  setInfo('');
                  setFieldErrors({});
                }}
                options={[
                  { value: 'login', label: 'Sign in' },
                  { value: 'register', label: 'Create account' },
                ]}
              />
            )}

            <div className="mb-6">
              <h2 className="text-2xl font-bold tracking-tight text-sr-ink">
                {mode === 'register'
                  ? 'Create your account'
                  : mode === 'forgot'
                  ? 'Recover your account'
                  : mode === 'mfa'
                  ? 'Two-factor verification'
                  : 'Welcome back'}
              </h2>
              <p className="mt-1.5 text-sm text-sr-ink-muted">
                {mode === 'register'
                  ? 'Set up your trusted circle and start protected journeys.'
                  : mode === 'forgot'
                  ? 'Enter your email to generate a one-time reset code.'
                  : mode === 'mfa'
                  ? `Confirm it’s you for ${email || 'your account'}.`
                  : 'Sign in with your password.'}
              </p>
            </div>

            <form className="space-y-4" onSubmit={submit} noValidate>
              {mode === 'register' && (
                <>
                  <label className={LABEL_CLASS}>
                    Full name
                    <input
                      className={inputClass(fieldErrors.name)}
                      autoComplete="name"
                      aria-invalid={Boolean(fieldErrors.name)}
                      placeholder="Asha Rao"
                      value={name}
                      onChange={(e) => {
                        setName(e.target.value);
                        clearFieldError('name');
                      }}
                    />
                    <FieldError message={fieldErrors.name} />
                  </label>
                  <label className={LABEL_CLASS}>
                    Mobile number
                    <input
                      className={inputClass(fieldErrors.phone)}
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      aria-invalid={Boolean(fieldErrors.phone)}
                      value={phone}
                      onChange={(e) => {
                        setPhone(e.target.value);
                        clearFieldError('phone');
                      }}
                    />
                    <FieldError message={fieldErrors.phone} />
                  </label>
                </>
              )}

              {mode !== 'mfa' && (
                <label className={LABEL_CLASS}>
                  Email address
                  <input
                    className={inputClass(fieldErrors.email)}
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    autoCapitalize="none"
                    spellCheck={false}
                    aria-invalid={Boolean(fieldErrors.email)}
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      clearFieldError('email');
                    }}
                  />
                  <FieldError message={fieldErrors.email} />
                </label>
              )}

              {mode === 'mfa' && (
                <div className="space-y-4">
                  <SegmentedControl
                    ariaLabel="Verification method"
                    value={mfaMethod}
                    onChange={(next) => {
                      setMfaMethod(next);
                      setMfaCode('');
                      clearFieldError('mfaCode');
                      setError('');
                    }}
                    options={[
                      { value: 'totp', label: 'Authenticator code' },
                      { value: 'recovery', label: 'Recovery code' },
                    ]}
                  />
                  <label className={LABEL_CLASS}>
                    {mfaMethod === 'totp' ? '6-digit verification code' : 'Single-use recovery code'}
                    <input
                      className={inputClass(
                        fieldErrors.mfaCode,
                        `font-mono tracking-[0.2em] tabular${fieldErrors.mfaCode ? ' sr-shake' : ''}`
                      )}
                      inputMode={mfaMethod === 'totp' ? 'numeric' : 'text'}
                      autoComplete={mfaMethod === 'totp' ? 'one-time-code' : 'off'}
                      autoFocus
                      aria-invalid={Boolean(fieldErrors.mfaCode)}
                      placeholder={mfaMethod === 'totp' ? '123456' : 'A1B2-C3D4'}
                      value={mfaCode}
                      onChange={(e) => {
                        setMfaCode(e.target.value);
                        clearFieldError('mfaCode');
                      }}
                    />
                    <span className="block text-xs font-normal text-sr-ink-muted">
                      {mfaMethod === 'totp'
                        ? 'Open your authenticator app and enter the current 6-digit code.'
                        : 'Each recovery code can only be used once.'}
                    </span>
                    <FieldError message={fieldErrors.mfaCode} />
                  </label>
                </div>
              )}

              {mode !== 'forgot' && mode !== 'mfa' && (
                <div className={LABEL_CLASS}>
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor="auth-password">Password</label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => {
                          setMode('forgot');
                          setShowPassword(false);
                          setShowNewPassword(false);
                          setError('');
                          setInfo('');
                          setFieldErrors({});
                          setResetStep('request');
                        }}
                        className="inline-flex min-h-[44px] items-center rounded px-1 text-xs font-bold text-sr-brand-text hover:underline"
                      >
                        Forgot password?
                      </button>
                    )}
                  </span>
                  <div className="relative">
                    <input
                      id="auth-password"
                      className={inputClass(fieldErrors.password, 'pr-12')}
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                      aria-invalid={Boolean(fieldErrors.password)}
                      placeholder="••••••••"
                      value={password}
                      onKeyUp={handlePasswordKeyEvent}
                      onKeyDown={handlePasswordKeyEvent}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        clearFieldError('password');
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      aria-pressed={showPassword}
                      className="absolute right-0.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-[8px] text-sr-ink-secondary transition-colors hover:bg-sr-inset hover:text-sr-ink"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  {capsLockOn && (
                    <p
                      role="status"
                      className="flex items-center gap-1.5 text-xs font-bold text-sr-warning-soft-ink"
                    >
                      <CircleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Caps Lock is on.</span>
                    </p>
                  )}
                  {mode === 'register' && <PasswordStrength value={password} />}
                  <FieldError message={fieldErrors.password} />
                </div>
              )}

              {mode === 'forgot' && resetStep === 'confirm' && (
                <>
                  <div
                    role="status"
                    className="flex items-start gap-2 rounded-[10px] border border-sr-warning bg-sr-warning-soft px-3.5 py-2.5 text-xs font-semibold text-sr-warning-soft-ink"
                  >
                    <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      Resetting your password clears your covert duress password for security. Set it again in
                      Settings afterward if you use one.
                    </span>
                  </div>
                  <label className={LABEL_CLASS}>
                    One-time reset code
                    <input
                      className={inputClass(fieldErrors.resetToken, 'font-mono')}
                      autoComplete="one-time-code"
                      aria-invalid={Boolean(fieldErrors.resetToken)}
                      value={resetToken}
                      onChange={(e) => {
                        setResetToken(e.target.value);
                        clearFieldError('resetToken');
                      }}
                      placeholder="Paste reset code"
                    />
                    <FieldError message={fieldErrors.resetToken} />
                  </label>
                  <div className={LABEL_CLASS}>
                    <label htmlFor="auth-new-password">New password</label>
                    <div className="relative">
                      <input
                        id="auth-new-password"
                        className={inputClass(fieldErrors.newPassword, 'pr-12')}
                        type={showNewPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        aria-invalid={Boolean(fieldErrors.newPassword)}
                        placeholder="8+ chars, uppercase & number"
                        value={newPassword}
                        onKeyUp={handlePasswordKeyEvent}
                        onKeyDown={handlePasswordKeyEvent}
                        onChange={(e) => {
                          setNewPassword(e.target.value);
                          clearFieldError('newPassword');
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword((v) => !v)}
                        aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                        aria-pressed={showNewPassword}
                        className="absolute right-0.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-[8px] text-sr-ink-secondary transition-colors hover:bg-sr-inset hover:text-sr-ink"
                      >
                        {showNewPassword ? (
                          <EyeOff className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <Eye className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                    <PasswordStrength value={newPassword} />
                    <FieldError message={fieldErrors.newPassword} />
                  </div>
                </>
              )}

              {mode === 'register' && (
                <div className="space-y-1 pt-1 text-sm text-sr-ink-secondary">
                  <div>
                    <label className="flex min-h-[44px] cursor-pointer items-center gap-3 py-1">
                      <input
                        type="checkbox"
                        checked={termsAccepted}
                        aria-invalid={Boolean(fieldErrors.terms)}
                        onChange={(e) => {
                          setTermsAccepted(e.target.checked);
                          clearFieldError('terms');
                        }}
                        className="h-5 w-5 shrink-0 rounded border-[1.5px] border-sr-border-control accent-sr-brand"
                      />
                      <span>I accept the SafeRoam Terms of Service.</span>
                    </label>
                    <FieldError message={fieldErrors.terms} />
                  </div>
                  <div>
                    <label className="flex min-h-[44px] cursor-pointer items-center gap-3 py-1">
                      <input
                        type="checkbox"
                        checked={privacyAccepted}
                        aria-invalid={Boolean(fieldErrors.privacy)}
                        onChange={(e) => {
                          setPrivacyAccepted(e.target.checked);
                          clearFieldError('privacy');
                        }}
                        className="h-5 w-5 shrink-0 rounded border-[1.5px] border-sr-border-control accent-sr-brand"
                      />
                      <span>I accept the Privacy Policy &amp; zero-tracking pledge.</span>
                    </label>
                    <FieldError message={fieldErrors.privacy} />
                  </div>
                  {!password && (
                    <p className="pt-1 text-xs text-sr-ink-muted">
                      Use at least 8 characters, one uppercase letter, and one number.
                    </p>
                  )}
                </div>
              )}

              {info && (
                <div
                  className="flex items-start gap-2.5 rounded-[10px] border border-sr-success bg-sr-success-soft px-3.5 py-2.5 text-xs font-bold text-sr-success-soft-ink"
                  role="status"
                >
                  <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{info}</span>
                </div>
              )}
              {error && (
                <div
                  key={`auth-err-${errorShakeKey}`}
                  className="sr-shake flex items-start gap-2.5 rounded-[10px] border-[1.5px] border-sr-emergency-ring bg-sr-emergency-soft px-3.5 py-2.5 text-xs font-bold text-sr-emergency-soft-ink"
                  role="alert"
                >
                  <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              <button type="submit" className={`${BTN_PRIMARY} w-full`} disabled={busy}>
                {busy ? (
                  <>
                    <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> Please wait…
                  </>
                ) : mode === 'register' ? (
                  <>
                    Create secure account <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </>
                ) : mode === 'mfa' ? (
                  <>
                    Verify &amp; sign in <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </>
                ) : mode === 'forgot' ? (
                  resetStep === 'request' ? (
                    'Send reset code'
                  ) : (
                    'Update password'
                  )
                ) : (
                  <>
                    Sign in safely <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </>
                )}
              </button>

              {(mode === 'forgot' || mode === 'mfa') && (
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setMfaCode('');
                    setMfaMethod('totp');
                    setError('');
                    setInfo('');
                    setFieldErrors({});
                  }}
                  className={`${BTN_SECONDARY} w-full`}
                >
                  Back to sign in
                </button>
              )}
            </form>

            {__SAFEROAM_DEMO_MODE__ && mode === 'login' && (
              <div className="mt-6 border-t border-sr-border-subtle pt-5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void enterDemo()}
                  className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-[10px] border-[1.5px] border-sr-border-control bg-sr-inset px-4 py-2.5 text-left transition-colors hover:bg-sr-surface disabled:opacity-50"
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Compass className="h-4 w-4 shrink-0 text-sr-brand-text" aria-hidden="true" />
                    <span className="min-w-0">
                      <strong className="block break-words text-xs font-bold leading-snug text-sr-ink">
                        Explore Demo Workspace
                      </strong>
                      <span className="block break-words text-xs leading-snug text-sr-ink-muted">
                        Instant access with sample contacts &amp; routes
                      </span>
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-sr-ink-secondary" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>

          <p className="mt-5 flex flex-wrap items-center justify-center gap-1.5 text-center text-xs text-sr-ink-muted">
            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              HTTP-only secure cookies · {isPqcActive ? pqc.cipherLabel : 'Standard protection'}
            </span>
          </p>
        </div>
        <div className="h-1" />
      </section>
    </main>
  );
}

export default Auth;
