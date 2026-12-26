import { useState } from 'react';
import { ArrowRight, ChevronRight, CircleAlert, Eye, EyeOff, LoaderCircle, Lock, Sparkles } from 'lucide-react';
import { api, ApiError, login } from '../../lib/api';
import { validateEmail, validateFullName, validateLoginPassword, validatePhone, validateStrongPassword, type FieldErrors } from '../../lib/validation';
import { LABEL_CLASS, inputClass, FieldError, BTN_BRAND, BTN_SECONDARY, message, BrandMark } from '../../lib/ui';
import type { ClientConfig } from '../../types/app';
import { QuantumCipherBadge, usePqcSession } from '../../components/QuantumCipherBadge';
import { ThemeToggle } from '../../components/ui/ThemeToggle';
import { PasswordStrength } from '../../components/ui/PasswordStrength';
import pwaLoginHero from '../../assets/images/pwa_login_twilight_1797170292608.jpg';
import pwaLoginHeroWebp from '../../assets/images/pwa_login_twilight_1797170292608.webp';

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
  const [mode, setMode] = useState<'login' | 'register' | 'forgot' | 'mfa'>('login');
  const [mfaMethod, setMfaMethod] = useState<'totp' | 'recovery'>('totp');
  const [mfaCode, setMfaCode] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState(config.market.defaultPhonePrefix);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [resetStep, setResetStep] = useState<'request' | 'confirm'>('request');
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [heroFailed, setHeroFailed] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [fieldErrors, setFieldErrors] = useState<
    FieldErrors<'name' | 'phone' | 'email' | 'password' | 'mfaCode' | 'resetToken' | 'newPassword' | 'terms' | 'privacy'>
  >({});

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
    return Object.keys(next).length === 0;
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
          setInfo('Your password has been updated. Sign in with your new credentials.');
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
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-dvh bg-[#FAF9F7] text-[#111318] transition-colors dark:bg-[#0D0F14] dark:text-[#F5F3EF] lg:grid lg:grid-cols-12">
      {/* Editorial Twilight Promenade Panel */}
      <section className="relative hidden overflow-hidden bg-gradient-to-br from-[#141A2B] via-[#101420] to-[#1D131A] lg:col-span-6 lg:flex lg:flex-col lg:justify-between lg:p-12 xl:col-span-7 xl:p-16">
        {!heroFailed && (
          <picture className="absolute inset-0 h-full w-full">
            <source srcSet={pwaLoginHeroWebp} type="image/webp" />
            <img
              src={pwaLoginHero}
              alt="Woman walking confidently along a warmly lit tree-lined Bengaluru avenue at blue-hour twilight"
              width={896}
              height={1200}
              referrerPolicy="no-referrer"
              loading="eager"
              decoding="async"
              fetchPriority="high"
              onError={() => setHeroFailed(true)}
              className="h-full w-full scale-[1.01] object-cover object-[center_26%]"
            />
          </picture>
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#0B0E16]/95 via-[#0B0E16]/34 to-[#0B0E16]/44"
        />

        <div className="relative z-10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <BrandMark size="md" />
            <div>
              <p className="text-base font-bold tracking-tight text-white">SafeRoam</p>
              <p className="text-xs font-medium text-white/80">{config.market.countryName}-first personal safety</p>
            </div>
          </div>
          <p className="text-xs font-medium text-white/80 tabular-nums">
            Passive monitoring · {config.market.emergencyNumber} handoff
          </p>
        </div>

        <div className="relative z-10 max-w-xl space-y-6">
          <p className="text-sm font-semibold tracking-tight text-[#F7B2BE]">
            Passive protection ·{' '}
            {pqc.status === 'active' && pqc.keyId
              ? 'Quantum encrypted'
              : pqc.status === 'negotiating'
              ? 'Verifying encryption…'
              : 'Standard TLS (not quantum-encrypted)'}
          </p>
          <h1 className="text-balance text-4xl font-extrabold tracking-tight text-white leading-[1.08] xl:text-5xl">
            Move freely.
            <br />
            Stay quietly connected.
          </h1>
          <p className="max-w-lg text-base leading-relaxed text-white/85">
            SafeRoam watches over the journeys you choose to share—detecting unexpected stops, late arrivals, and
            silence, then escalating calmly to your trusted circle.
          </p>

          <div className="grid grid-cols-3 gap-6 border-t border-white/15 pt-6 text-white">
            <div>
              <p className="text-xs font-medium text-white/70">Session Cipher</p>
              <p className="mt-1 font-mono text-xs font-semibold tabular-nums">{pqc.cipherLabel}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-white/70">Covert Duress</p>
              <p className="mt-1 text-sm font-semibold">Silent escalation</p>
            </div>
            <div>
              <p className="text-xs font-medium text-white/70">Response Model</p>
              <p className="mt-1 text-sm font-semibold tabular-nums">Human-led {config.market.emergencyNumber}</p>
            </div>
          </div>
        </div>
      </section>

      {/* Clean Authentication Column */}
      <section className="flex min-h-dvh flex-col justify-between px-4 py-5 sm:px-8 sm:py-6 lg:col-span-6 lg:px-14 xl:col-span-5">
        <div className="mx-auto flex w-full max-w-md items-center justify-between gap-2.5">
          <div className="flex min-w-0 items-center gap-2.5 lg:hidden">
            <BrandMark size="sm" />
            <div className="min-w-0">
              <p className="truncate text-base font-extrabold tracking-tight text-[#111318] dark:text-[#F5F3EF]">SafeRoam</p>
              <p className="truncate text-[11px] text-[#5C6270] dark:text-[#949BA8]">Personal safety</p>
            </div>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <QuantumCipherBadge compact />
            <ThemeToggle compact />
          </div>
        </div>

        <div className="mx-auto my-5 w-full max-w-md space-y-5 animate-fade-up sm:my-6 lg:my-8">
          {/* Mobile & Tablet Editorial Welcome Banner */}
          <div className="relative h-44 overflow-hidden rounded-3xl bg-gradient-to-br from-[#141A2B] via-[#101420] to-[#1D131A] sm:h-52 lg:hidden">
            {!heroFailed && (
              <picture className="absolute inset-0 h-full w-full">
                <source srcSet={pwaLoginHeroWebp} type="image/webp" />
                <img
                  src={pwaLoginHero}
                  alt="Woman walking confidently along a warmly lit tree-lined Bengaluru avenue at blue-hour twilight"
                  width={896}
                  height={1200}
                  referrerPolicy="no-referrer"
                  loading="eager"
                  decoding="async"
                  onError={() => setHeroFailed(true)}
                  className="h-full w-full object-cover object-[center_22%]"
                />
              </picture>
            )}
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-[#0B0E16]/92 via-[#0B0E16]/34 to-[#0B0E16]/20"
            />
            <div className="relative z-10 flex h-full flex-col justify-end p-5">
              <p className="text-xs font-semibold text-[#F7B2BE]">
                Passive protection ·{' '}
                {pqc.status === 'active' && pqc.keyId
                  ? 'Quantum encrypted'
                  : pqc.status === 'negotiating'
                  ? 'Verifying encryption…'
                  : 'Standard TLS (not quantum-encrypted)'}
              </p>
              <h1 className="mt-1 text-balance text-xl font-extrabold tracking-tight text-white">
                Move freely. Stay quietly connected.
              </h1>
            </div>
          </div>

          <div className="rounded-3xl border border-[#E8E3DC] bg-white p-6 shadow-[0_24px_60px_-28px_rgba(17,19,24,0.16)] sm:p-8 dark:border-[#252A36] dark:bg-[#14171F] dark:shadow-[0_24px_60px_-28px_rgba(0,0,0,0.6)]">
            {sessionExpired && (
              <div
                role="status"
                className="mb-5 flex items-start gap-2.5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2.5 text-xs font-medium text-[#92400E] dark:border-[#FBBF24]/30 dark:bg-[#FBBF24]/10 dark:text-[#FDE68A]"
              >
                <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <span>Your session expired for your security. Sign in again to continue.</span>
              </div>
            )}
            {statusNotice && (
              <div
                role="status"
                className="mb-5 flex items-start gap-2.5 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] px-3.5 py-2.5 text-xs font-medium text-[#065F46] dark:border-[#22C58B]/30 dark:bg-[#22C58B]/12 dark:text-[#6EE7B7]"
              >
                <span>{statusNotice}</span>
              </div>
            )}

            {/* Segmented Switcher */}
            {mode !== 'forgot' && mode !== 'mfa' && (
              <div className="mb-6 grid grid-cols-2 rounded-xl bg-[#F3F0EC] p-1 dark:bg-[#1C202B]">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setShowPassword(false);
                    setError('');
                    setInfo('');
                    setFieldErrors({});
                  }}
                  className={`min-h-[42px] rounded-lg py-2 text-xs font-bold transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D92D4B] ${
                    mode === 'login'
                      ? 'bg-white text-[#111318] shadow-xs dark:bg-[#14171F] dark:text-[#F5F3EF]'
                      : 'text-[#5C6270] hover:text-[#111318] dark:text-[#949BA8] dark:hover:text-[#F5F3EF]'
                  }`}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setShowPassword(false);
                    setError('');
                    setInfo('');
                    setFieldErrors({});
                  }}
                  className={`min-h-[42px] rounded-lg py-2 text-xs font-bold transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D92D4B] ${
                    mode === 'register'
                      ? 'bg-white text-[#111318] shadow-xs dark:bg-[#14171F] dark:text-[#F5F3EF]'
                      : 'text-[#5C6270] hover:text-[#111318] dark:text-[#949BA8] dark:hover:text-[#F5F3EF]'
                  }`}
                >
                  Create account
                </button>
              </div>
            )}

            <div className="mb-6">
              <h2 className="text-2xl font-extrabold tracking-tight text-[#111318] dark:text-[#F5F3EF]">
                {mode === 'register'
                  ? 'Create your private space'
                  : mode === 'forgot'
                  ? 'Recover your account'
                  : mode === 'mfa'
                  ? 'Two-factor verification'
                  : 'Welcome back'}
              </h2>
              <p className="mt-1.5 text-sm text-[#5C6270] dark:text-[#949BA8]">
                {mode === 'register'
                  ? 'Set up your trusted circle and start protected journeys.'
                  : mode === 'forgot'
                  ? 'Enter your email to generate a one-time reset code.'
                  : mode === 'mfa'
                  ? `Confirm it’s you for ${email || 'your account'}.`
                  : 'Sign in with your standard or covert duress password.'}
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
                    autoComplete="email"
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
                  <div className="grid grid-cols-2 rounded-xl bg-[#F3F0EC] p-1 dark:bg-[#1C202B]">
                    <button
                      type="button"
                      onClick={() => {
                        setMfaMethod('totp');
                        setMfaCode('');
                        clearFieldError('mfaCode');
                        setError('');
                      }}
                      className={`min-h-[38px] rounded-lg py-1.5 text-xs font-bold transition-all ${
                        mfaMethod === 'totp'
                          ? 'bg-white text-[#111318] shadow-xs dark:bg-[#14171F] dark:text-[#F5F3EF]'
                          : 'text-[#5C6270] hover:text-[#111318] dark:text-[#949BA8] dark:hover:text-[#F5F3EF]'
                      }`}
                    >
                      Authenticator code
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMfaMethod('recovery');
                        setMfaCode('');
                        clearFieldError('mfaCode');
                        setError('');
                      }}
                      className={`min-h-[38px] rounded-lg py-1.5 text-xs font-bold transition-all ${
                        mfaMethod === 'recovery'
                          ? 'bg-white text-[#111318] shadow-xs dark:bg-[#14171F] dark:text-[#F5F3EF]'
                          : 'text-[#5C6270] hover:text-[#111318] dark:text-[#949BA8] dark:hover:text-[#F5F3EF]'
                      }`}
                    >
                      Recovery code
                    </button>
                  </div>
                  <label className={LABEL_CLASS}>
                    {mfaMethod === 'totp' ? '6-digit verification code' : 'Single-use recovery code'}
                    <input
                      className={inputClass(fieldErrors.mfaCode, 'font-mono tracking-widest')}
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
                    <FieldError message={fieldErrors.mfaCode} />
                  </label>
                </div>
              )}

              {mode !== 'forgot' && mode !== 'mfa' && (
                <div className={LABEL_CLASS}>
                  <span className="flex items-center justify-between gap-2">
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
                        className="rounded text-xs font-semibold text-[#D92D4B] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D92D4B] dark:text-[#F04462]"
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
                      className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-[#5C6270] transition-colors hover:bg-[#F3F0EC] hover:text-[#111318] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#D92D4B] dark:text-[#949BA8] dark:hover:bg-[#1C202B] dark:hover:text-[#F5F3EF]"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {capsLockOn && (
                    <p className="text-[11px] font-medium text-[#B45309] dark:text-[#FDE68A]">
                      Caps Lock is on.
                    </p>
                  )}
                  {mode === 'register' && <PasswordStrength value={password} />}
                  <FieldError message={fieldErrors.password} />
                </div>
              )}

              {mode === 'forgot' && resetStep === 'confirm' && (
                <>
                  <label className={LABEL_CLASS}>
                    One-time reset code
                    <input
                      className={inputClass(fieldErrors.resetToken, 'font-mono')}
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
                        className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-[#5C6270] transition-colors hover:bg-[#F3F0EC] hover:text-[#111318] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#D92D4B] dark:text-[#949BA8] dark:hover:bg-[#1C202B] dark:hover:text-[#F5F3EF]"
                      >
                        {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    <PasswordStrength value={newPassword} />
                    <FieldError message={fieldErrors.newPassword} />
                  </div>
                </>
              )}

              {mode === 'register' && (
                <div className="space-y-2.5 pt-1 text-xs text-[#5C6270] dark:text-[#949BA8]">
                  <div>
                    <label className="flex cursor-pointer items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={termsAccepted}
                        aria-invalid={Boolean(fieldErrors.terms)}
                        onChange={(e) => {
                          setTermsAccepted(e.target.checked);
                          clearFieldError('terms');
                        }}
                        className="mt-0.5 h-4 w-4 rounded border-[#D4CEC6] accent-[#111318] dark:border-[#32394A] dark:accent-[#F04462]"
                      />
                      <span>I accept the SafeRoam Terms of Service.</span>
                    </label>
                    <FieldError message={fieldErrors.terms} />
                  </div>
                  <div>
                    <label className="flex cursor-pointer items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={privacyAccepted}
                        aria-invalid={Boolean(fieldErrors.privacy)}
                        onChange={(e) => {
                          setPrivacyAccepted(e.target.checked);
                          clearFieldError('privacy');
                        }}
                        className="mt-0.5 h-4 w-4 rounded border-[#D4CEC6] accent-[#111318] dark:border-[#32394A] dark:accent-[#F04462]"
                      />
                      <span>I accept the Privacy Policy &amp; zero-tracking pledge.</span>
                    </label>
                    <FieldError message={fieldErrors.privacy} />
                  </div>
                  {!password && (
                    <p className="text-[11px] text-[#7A818F] dark:text-[#949BA8]">
                      Use at least 8 characters, one uppercase letter, and one number.
                    </p>
                  )}
                </div>
              )}

              {info && (
                <div
                  className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] px-3.5 py-2.5 text-xs font-medium text-[#065F46] dark:border-[#22C58B]/30 dark:bg-[#22C58B]/12 dark:text-[#6EE7B7]"
                  role="status"
                >
                  {info}
                </div>
              )}
              {error && (
                <div
                  className="rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-3.5 py-2.5 text-xs font-medium text-[#9F1239] dark:border-[#F04462]/30 dark:bg-[#F04462]/15 dark:text-[#FDA4AF]"
                  role="alert"
                >
                  {error}
                </div>
              )}

              <button className={`${BTN_BRAND} w-full`} disabled={busy}>
                {busy ? (
                  <>
                    <LoaderCircle className="h-4 w-4 animate-spin" /> Please wait…
                  </>
                ) : mode === 'register' ? (
                  <>
                    Create secure account <ArrowRight className="h-4 w-4" />
                  </>
                ) : mode === 'mfa' ? (
                  <>
                    Verify &amp; sign in <ArrowRight className="h-4 w-4" />
                  </>
                ) : mode === 'forgot' ? (
                  resetStep === 'request' ? (
                    'Send reset code'
                  ) : (
                    'Update password'
                  )
                ) : (
                  <>
                    Sign in safely <ArrowRight className="h-4 w-4" />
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
              <div className="mt-6 border-t border-[#EFECE7] pt-5 dark:border-[#252A36]">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void enterDemo()}
                  className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-[#E8E3DC] bg-[#FAF9F7] px-4 py-2.5 text-left transition-colors hover:border-[#D4CEC6] hover:bg-[#F3F0EC] dark:border-[#252A36] dark:bg-[#1C202B] dark:hover:border-[#32394A] dark:hover:bg-[#252A36]"
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Sparkles className="h-4 w-4 shrink-0 text-[#D92D4B] dark:text-[#F04462]" />
                    <span className="min-w-0">
                      <strong className="block truncate text-xs font-bold text-[#111318] dark:text-[#F5F3EF]">
                        Explore Demo Workspace
                      </strong>
                      <span className="block truncate text-[11px] text-[#5C6270] dark:text-[#949BA8]">
                        Instant access with sample contacts &amp; routes
                      </span>
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-[#5C6270] dark:text-[#949BA8]" />
                </button>
              </div>
            )}
          </div>

          <p className="mt-5 flex flex-wrap items-center justify-center gap-1.5 text-center text-[11px] text-[#7A818F] dark:text-[#949BA8]">
            <Lock className="h-3.5 w-3.5 shrink-0" />
            <span>HTTP-only secure cookies · {pqc.cipherLabel} session protection</span>
          </p>
        </div>
        <div className="h-1" />
      </section>
    </main>
  );
}

export default Auth;
