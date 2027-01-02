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
  Phone,
} from 'lucide-react';
import { api, ApiError, login } from '../../lib/api';
import {
  validateEmail,
  validateFullName,
  validateLoginPassword,
  validatePhone,
  validateStrongPassword,
  type FieldErrors,
} from '../../lib/validation';
import { BTN_EMERGENCY, BrandMark, FieldError, message } from '../../lib/ui';
import type { ClientConfig } from '../../types/app';
import { QuantumCipherBadge, usePqcSession } from '../../components/QuantumCipherBadge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { InputField } from '../../components/ui/FormField';
import { PasswordStrength } from '../../components/ui/PasswordStrength';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { ThemeToggle } from '../../components/ui/ThemeToggle';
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
      {/* Desktop Contour Panel */}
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
          <h1 className="text-balance text-4xl font-bold leading-[1.12] tracking-tight text-sr-ink xl:text-5xl">
            Move freely.
            <br />
            Stay quietly connected.
          </h1>
          <p className="max-w-lg text-base leading-relaxed text-sr-ink-secondary">
            SafeRoam watches over the journeys you choose to share—detecting unexpected stops, late arrivals, and
            silence, then escalating calmly to your trusted circle.
          </p>

          <div className="grid grid-cols-3 gap-6 border-t border-sr-border-subtle pt-6 text-sr-ink">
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
      <section className="flex min-h-dvh flex-col justify-between pt-[max(1rem,env(safe-area-inset-top))] pr-[max(1rem,env(safe-area-inset-right))] pb-[max(1.25rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] sm:pt-[max(1.5rem,env(safe-area-inset-top))] sm:pr-[max(2rem,env(safe-area-inset-right))] sm:pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pl-[max(2rem,env(safe-area-inset-left))] lg:col-span-6 lg:px-14 xl:col-span-5">
        {/* Top Utility Row — keeps Call 112 prominent & fits cleanly at 320px */}
        <header className="mx-auto flex w-full max-w-md items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2 lg:hidden">
            <BrandMark size="sm" />
            <div className="min-w-0">
              <p className="text-sm font-bold leading-snug tracking-tight text-sr-ink [overflow-wrap:anywhere]">SafeRoam</p>
              <p className="text-xs leading-snug text-sr-ink-muted [overflow-wrap:anywhere]">Personal safety</p>
            </div>
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <ThemeToggle compact />
            <a
              href={`tel:${config.market.emergencyNumber}`}
              aria-label={`Call emergency number ${config.market.emergencyNumber}`}
              className={`${BTN_EMERGENCY} shrink-0 px-2.5 text-xs sm:px-3.5 sm:text-sm`}
            >
              <Phone className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Call {config.market.emergencyNumber}</span>
            </a>
          </div>
        </header>

        <div className="mx-auto my-4 w-full max-w-md space-y-4 animate-fade-up sm:my-6 lg:my-8">
          {/* Concise Mobile Welcome Heading — visible h1 without pushing the form below the fold */}
          <div className="space-y-1.5 lg:hidden">
            <h1 className="text-title-2 text-sr-ink [overflow-wrap:anywhere]">
              Move freely. Stay quietly connected.
            </h1>
            <p className="text-subhead text-sr-ink-muted [overflow-wrap:anywhere]">
              Share protected journeys and alert your trusted circle when you need help.
            </p>
          </div>

          <Card padding="lg" className="sm:p-8">
            {sessionExpired && (
              <div
                role="status"
                className="mb-5 flex items-start gap-2.5 rounded-[10px] border border-sr-warning bg-sr-warning-soft px-3.5 py-2.5 text-xs font-bold text-sr-warning-soft-ink"
              >
                <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  Your session expired for your security. Sign in again to continue.
                </span>
              </div>
            )}
            {statusNotice && (
              <div
                role="status"
                className="mb-5 flex items-start gap-2.5 rounded-[10px] border border-sr-success bg-sr-success-soft px-3.5 py-2.5 text-xs font-bold text-sr-success-soft-ink"
              >
                <CircleCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 [overflow-wrap:anywhere]">{statusNotice}</span>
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

            <div className="mb-5">
              <h2 className="text-title-2 text-sr-ink [overflow-wrap:anywhere]">
                {mode === 'register'
                  ? 'Create your account'
                  : mode === 'forgot'
                    ? 'Recover your account'
                    : mode === 'mfa'
                      ? 'Two-factor verification'
                      : 'Welcome back'}
              </h2>
              <p className="mt-1 text-subhead text-sr-ink-muted [overflow-wrap:anywhere]">
                {mode === 'register'
                  ? 'Set up your trusted circle and start protected journeys.'
                  : mode === 'forgot'
                    ? 'Enter your email to generate a one-time reset code.'
                    : mode === 'mfa'
                      ? `Confirm it’s you for ${email || 'your account'}.`
                      : 'Sign in with your email and password.'}
              </p>
            </div>

            <form className="space-y-4" onSubmit={submit} noValidate>
              {mode === 'register' && (
                <>
                  <InputField
                    label="Full name"
                    autoComplete="name"
                    placeholder="Asha Rao"
                    value={name}
                    error={fieldErrors.name}
                    onChange={(e) => {
                      setName(e.target.value);
                      clearFieldError('name');
                    }}
                  />
                  <InputField
                    label="Phone number"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={phone}
                    error={fieldErrors.phone}
                    onChange={(e) => {
                      setPhone(e.target.value);
                      clearFieldError('phone');
                    }}
                  />
                </>
              )}

              {mode !== 'mfa' && (
                <InputField
                  label="Email address"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="you@example.com"
                  value={email}
                  error={fieldErrors.email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    clearFieldError('email');
                  }}
                />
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
                  <InputField
                    label={mfaMethod === 'totp' ? '6-digit verification code' : 'Single-use recovery code'}
                    className={`font-mono tracking-[0.2em] tabular${fieldErrors.mfaCode ? ' sr-shake' : ''}`}
                    inputMode={mfaMethod === 'totp' ? 'numeric' : 'text'}
                    autoComplete={mfaMethod === 'totp' ? 'one-time-code' : 'off'}
                    autoFocus
                    placeholder={mfaMethod === 'totp' ? '123456' : 'A1B2-C3D4'}
                    value={mfaCode}
                    error={fieldErrors.mfaCode}
                    hint={
                      mfaMethod === 'totp'
                        ? 'Open your authenticator app and enter the current 6-digit code.'
                        : 'Each recovery code can only be used once.'
                    }
                    onChange={(e) => {
                      setMfaCode(e.target.value);
                      clearFieldError('mfaCode');
                    }}
                  />
                </div>
              )}

              {mode !== 'forgot' && mode !== 'mfa' && (
                <div className="space-y-1.5">
                  <InputField
                    id="auth-password"
                    label="Password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                    placeholder="••••••••"
                    value={password}
                    error={fieldErrors.password}
                    onKeyUp={handlePasswordKeyEvent}
                    onKeyDown={handlePasswordKeyEvent}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      clearFieldError('password');
                    }}
                    endAdornment={
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        aria-pressed={showPassword}
                        className="flex h-11 w-11 items-center justify-center rounded-[8px] text-sr-ink-secondary transition-colors hover:bg-sr-inset hover:text-sr-ink"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <Eye className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>
                    }
                  />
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
                  {mode === 'login' && (
                    <div className="flex justify-end">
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
                        className="inline-flex min-h-[44px] items-center rounded-[8px] px-1 text-xs font-bold text-sr-brand-text hover:underline"
                      >
                        Forgot password?
                      </button>
                    </div>
                  )}
                </div>
              )}

              {mode === 'forgot' && resetStep === 'confirm' && (
                <>
                  <div
                    role="status"
                    className="flex items-start gap-2 rounded-[10px] border border-sr-warning bg-sr-warning-soft px-3.5 py-2.5 text-xs font-semibold text-sr-warning-soft-ink"
                  >
                    <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      Resetting your password clears your covert duress password for security. Set it again in
                      Settings afterward if you use one.
                    </span>
                  </div>
                  <InputField
                    label="One-time reset code"
                    className="font-mono"
                    autoComplete="one-time-code"
                    placeholder="Paste reset code"
                    value={resetToken}
                    error={fieldErrors.resetToken}
                    onChange={(e) => {
                      setResetToken(e.target.value);
                      clearFieldError('resetToken');
                    }}
                  />
                  <div className="space-y-1.5">
                    <InputField
                      id="auth-new-password"
                      label="New password"
                      type={showNewPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="8+ chars, uppercase & number"
                      value={newPassword}
                      error={fieldErrors.newPassword}
                      onKeyUp={handlePasswordKeyEvent}
                      onKeyDown={handlePasswordKeyEvent}
                      onChange={(e) => {
                        setNewPassword(e.target.value);
                        clearFieldError('newPassword');
                      }}
                      endAdornment={
                        <button
                          type="button"
                          onClick={() => setShowNewPassword((v) => !v)}
                          aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                          aria-pressed={showNewPassword}
                          className="flex h-11 w-11 items-center justify-center rounded-[8px] text-sr-ink-secondary transition-colors hover:bg-sr-inset hover:text-sr-ink"
                        >
                          {showNewPassword ? (
                            <EyeOff className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Eye className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                      }
                    />
                    <PasswordStrength value={newPassword} />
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
                      <span className="[overflow-wrap:anywhere]">I accept the SafeRoam Terms of Service.</span>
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
                      <span className="[overflow-wrap:anywhere]">I accept the Privacy Policy &amp; zero-tracking pledge.</span>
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
                  <span className="min-w-0 [overflow-wrap:anywhere]">{info}</span>
                </div>
              )}
              {error && (
                <div
                  key={`auth-err-${errorShakeKey}`}
                  className="sr-shake flex items-start gap-2.5 rounded-[10px] border-[1.5px] border-sr-emergency-ring bg-sr-emergency-soft px-3.5 py-2.5 text-xs font-bold text-sr-emergency-soft-ink"
                  role="alert"
                >
                  <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 [overflow-wrap:anywhere]">{error}</span>
                </div>
              )}

              <Button type="submit" variant="primary" size="lg" fullWidth loading={busy}>
                {busy ? (
                  <span className="inline-flex items-center gap-2">
                    <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Please wait…</span>
                  </span>
                ) : mode === 'register' ? (
                  <span className="inline-flex items-center gap-2">
                    <span>Create account</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </span>
                ) : mode === 'mfa' ? (
                  <span className="inline-flex items-center gap-2">
                    <span>Verify &amp; sign in</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </span>
                ) : mode === 'forgot' ? (
                  resetStep === 'request' ? (
                    'Send reset code'
                  ) : (
                    'Update password'
                  )
                ) : (
                  <span className="inline-flex items-center gap-2">
                    <span>Sign in</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </span>
                )}
              </Button>

              {(mode === 'forgot' || mode === 'mfa') && (
                <Button
                  type="button"
                  variant="secondary"
                  fullWidth
                  onClick={() => {
                    setMode('login');
                    setMfaCode('');
                    setMfaMethod('totp');
                    setError('');
                    setInfo('');
                    setFieldErrors({});
                  }}
                >
                  Back to sign in
                </Button>
              )}
            </form>

            {__SAFEROAM_DEMO_MODE__ && mode === 'login' && (
              <div className="mt-6 border-t border-sr-border-subtle pt-5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void enterDemo()}
                  className="sr-press flex min-h-[48px] w-full items-center justify-between gap-2 rounded-[10px] border-[1.5px] border-sr-border-control bg-sr-inset px-4 py-2.5 text-left transition-colors hover:bg-sr-surface disabled:opacity-50"
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Compass className="h-4 w-4 shrink-0 text-sr-brand-text" aria-hidden="true" />
                    <span className="min-w-0">
                      <strong className="block text-xs font-bold leading-snug text-sr-ink [overflow-wrap:anywhere]">
                        Explore Demo Workspace
                      </strong>
                      <span className="block text-xs leading-snug text-sr-ink-muted [overflow-wrap:anywhere]">
                        Instant access with sample contacts &amp; routes
                      </span>
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-sr-ink-secondary" aria-hidden="true" />
                </button>
              </div>
            )}
          </Card>

          {/* Security Footer — keeps QuantumCipherBadge accessible without crowding 320px headers */}
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1 text-center text-xs text-sr-ink-muted">
            <QuantumCipherBadge compact />
            <span className="inline-flex items-center gap-1.5 [overflow-wrap:anywhere]">
              <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                HTTP-only secure cookies · {isPqcActive ? pqc.cipherLabel : 'Standard protection'}
              </span>
            </span>
          </div>
        </div>
        <div className="h-1" />
      </section>
    </main>
  );
}

export default Auth;
