import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BellRing,
  Bike,
  Camera,
  Car,
  Check,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Clock,
  Compass,
  Ellipsis,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Footprints,
  House,
  Inbox,
  KeyRound,
  LoaderCircle,
  Lock,
  LogOut,
  Map,
  MapPin,
  Mic,
  Pencil,
  Phone,
  PhoneCall,
  Plus,
  Radio,
  Route,
  Settings as SettingsIcon,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  ThumbsUp,
  TrainFront,
  Trash2,
  Users,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react';
import { api, apiPage, ApiError, login, logout } from './lib/api';
import { queuePing, queuedPings, removePing } from './lib/pingQueue';
import type { LiveLocation } from './lib/tracking';
import { encryptWithPqc, rotatePqcSession } from './lib/quantumCrypto';
import {
  validateCheckinForm,
  validateContactForm,
  validateDestination,
  validateEmail,
  validateEvidenceNote,
  validateFullName,
  validateLoginPassword,
  validatePhone,
  validateStrongPassword,
  validateZoneForm,
  type FieldErrors,
} from './lib/validation';
import { QuantumCipherBadge, usePqcSession } from './components/QuantumCipherBadge';
import { PWAInstallButton } from './components/pwa/PWAInstallButton';
import { PWABanners } from './components/pwa/PWABanners';
import { ThemeToggle } from './components/ui/ThemeToggle';
import { PasswordStrength } from './components/ui/PasswordStrength';
import { MfaSettingsCard } from './components/MfaSettingsCard';
import saferoamLogo from './assets/safe-roam.svg';
import pwaLoginHero from './assets/images/pwa_login_twilight_1797170292608.jpg';

type View = 'home' | 'journeys' | 'contacts' | 'checkins' | 'zones' | 'alerts' | 'tools' | 'settings';
type User = {
  id: string;
  name: string;
  email: string;
  phone?: string;
  role?: 'user' | 'admin';
  hasDuressPassword?: boolean;
  mfaEnabled?: boolean;
  mfaEnrollmentRequired?: boolean;
  mfaRecoveryCodesRemaining?: number;
};
type Session = {
  id?: string;
  sessionId: string;
  status: string;
  startedAt: string;
  expectedEndAt: string | null;
  destAddress?: string | null;
  lastPingAt?: string | null;
  pingCount?: number;
};
type Contact = {
  id: string;
  contactName: string;
  contactPhone: string | null;
  contactEmail: string | null;
  priorityLevel: number;
};
type AlertDelivery = {
  id: string;
  contactName: string;
  channel: 'sms' | 'email' | 'push';
  destination: string;
  provider: string;
  status: 'queued' | 'retrying' | 'sent' | 'delivered' | 'failed' | 'bounced';
  attempts: number;
  maxAttempts: number;
  providerMessageId: string | null;
  failureReason: string | null;
  fallbackFromDeliveryId: string | null;
  sentAt: string | null;
  deliveredAt: string | null;
};
type DeliverySummary = {
  totalDeliveries: number;
  totalContacts: number;
  deliveredContacts: number;
  sentContacts: number;
  pendingContacts: number;
  failedContacts: number;
  overallStatus: 'not_dispatched' | 'retrying' | 'sent' | 'delivered' | 'partially_delivered' | 'failed';
};
type Alert = {
  id: string;
  alertType: string;
  severity: string;
  status: string;
  createdAt: string;
  isRead?: boolean;
  lastLat?: string | null;
  lastLng?: string | null;
  responseToken?: string;
  deliveries?: AlertDelivery[];
  deliverySummary?: DeliverySummary;
};
type Evidence = {
  id: string;
  type: string;
  title: string | null;
  content: string | null;
  mimeType?: string | null;
  fileSizeBytes?: number | null;
  sha256Checksum?: string | null;
  originalFilename?: string | null;
  hasFile?: boolean;
  cipherMode?: string | null;
  pqcKeyId?: string | null;
  pqcVerified?: boolean;
  createdAt: string;
};
type Checkin = {
  id: string;
  deadline: string;
  message: string | null;
  contactIds: string[] | null;
  status: string;
  createdAt: string;
};
type Zone = {
  id: string;
  lat: string;
  lng: string;
  radiusMeters: number;
  title: string | null;
  description: string | null;
  category: string;
  voteCount: number;
  verificationStatus: string;
  createdAt: string;
};
type TrackingPage = {
  sessionId: string;
  userName: string;
  status: string;
  lastLat: string | null;
  lastLng: string | null;
  lastPingAt: string | null;
  destAddress: string | null;
  hasAlert: boolean;
};
type EmergencyPage = {
  alertId: string;
  userName: string;
  alertType: string;
  severity: string;
  triggeredAt: string;
  lastLat: string | null;
  lastLng: string | null;
  sessionId: string | null;
};
type ConfigOption<T extends string | number> = { value: T; label: string };
type ClientConfig = {
  market: { countryCode: string; countryName: string; defaultPhonePrefix: string; emergencyNumber: string };
  journeyDurations: ConfigOption<number>[];
  transportModes: ConfigOption<string>[];
  snoozeDurations: ConfigOption<number>[];
  zoneCategories: ConfigOption<string>[];
  fakeCallDelays: ConfigOption<number>[];
  fakeCallCallerName: string;
};

const NAV_ITEMS: Array<{ id: View; label: string; icon: LucideIcon }> = [
  { id: 'home', label: 'Home', icon: House },
  { id: 'journeys', label: 'Journeys', icon: Route },
  { id: 'contacts', label: 'Trusted Circle', icon: Users },
  { id: 'checkins', label: 'Check-ins', icon: CircleCheck },
  { id: 'zones', label: 'Community', icon: Map },
  { id: 'alerts', label: 'Alerts', icon: BellRing },
  { id: 'tools', label: 'Safety Tools', icon: Wrench },
];

const VIEW_META: Record<View, { eyebrow: string; title: string; description: string }> = {
  home: {
    eyebrow: 'Personal Safety',
    title: 'Home',
    description: 'Start, monitor, and share a protected journey with calm precision.',
  },
  journeys: {
    eyebrow: 'Travel Archive',
    title: 'Journeys',
    description: 'Your encrypted private log of completed monitored trips.',
  },
  contacts: {
    eyebrow: 'Trusted Circle',
    title: 'Trusted Contacts',
    description: 'People SafeRoam escalates to in priority order when you need help.',
  },
  checkins: {
    eyebrow: 'Scheduled Safety',
    title: 'Check-ins',
    description: 'Set an arrival deadline and confirm safely with a single tap.',
  },
  zones: {
    eyebrow: 'Community Intelligence',
    title: 'Community Map',
    description: 'Anonymous peer-verified safety notices around your routes.',
  },
  alerts: {
    eyebrow: 'Safety Activity',
    title: 'Alerts Center',
    description: 'Inspect, acknowledge, or resolve recorded safety events.',
  },
  tools: {
    eyebrow: 'Discreet Toolkit',
    title: 'Safety Tools',
    description: 'Encrypted evidence vault, fake call exit, shake SOS, and live share.',
  },
  settings: {
    eyebrow: 'Account Security',
    title: 'Settings',
    description: 'Manage covert duress protection, password security, and device alerts.',
  },
};

const TRANSPORT_ICONS: Record<string, LucideIcon> = {
  walk: Footprints,
  car: Car,
  bike: Bike,
  transit: TrainFront,
};

const INPUT_CLASS =
  'w-full rounded-xl border border-[#E4DFD7] bg-white px-3.5 py-2.5 text-base text-[#111318] placeholder:text-[#8E94A0] transition-colors focus:border-[#111318] focus:outline-none focus:ring-2 focus:ring-[#111318]/10 sm:text-sm dark:border-[#252A36] dark:bg-[#14171F] dark:text-[#F5F3EF] dark:placeholder:text-[#7E8594] dark:focus:border-[#F5F3EF] dark:focus:ring-white/10';
const INPUT_ERROR_CLASS =
  'w-full rounded-xl border border-[#D92D4B] bg-[#FFF9FA] px-3.5 py-2.5 text-base text-[#111318] placeholder:text-[#8E94A0] transition-colors focus:border-[#D92D4B] focus:outline-none focus:ring-2 focus:ring-[#D92D4B]/15 sm:text-sm dark:border-[#F04462] dark:bg-[#23141A] dark:text-[#F5F3EF] dark:placeholder:text-[#7E8594] dark:focus:border-[#F04462] dark:focus:ring-[#F04462]/20';
const LABEL_CLASS = 'block space-y-1.5 text-xs font-semibold tracking-wide text-[#4C5260] dark:text-[#C6C1B8]';

function inputClass(hasError?: string, extra = ''): string {
  return `${hasError ? INPUT_ERROR_CLASS : INPUT_CLASS}${extra ? ` ${extra}` : ''}`;
}

function FieldError({ message: errorMessage }: { message?: string }) {
  if (!errorMessage) return null;
  return (
    <p role="alert" className="mt-1 flex items-center gap-1.5 text-[11px] font-medium text-[#BE123C] dark:text-[#FDA4AF]">
      <CircleAlert className="h-3.5 w-3.5 shrink-0 text-[#D92D4B] dark:text-[#F04462]" />
      <span>{errorMessage}</span>
    </p>
  );
}

const BTN_PRIMARY =
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#111318] px-4 py-2.5 text-sm font-semibold text-white transition-all hover:bg-[#232733] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#F5F3EF] dark:text-[#111318] dark:hover:bg-[#E5E2DC]';
const BTN_BRAND =
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#D92D4B] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-all hover:bg-[#B8203B] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#F04462] dark:hover:bg-[#D92D4B]';
const BTN_SECONDARY =
  'inline-flex min-h-[42px] sm:min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-[#E4DFD7] bg-white px-3.5 py-2 text-xs font-semibold text-[#111318] transition-colors hover:bg-[#F5F2EE] disabled:cursor-not-allowed disabled:opacity-40 dark:border-[#252A36] dark:bg-[#14171F] dark:text-[#F5F3EF] dark:hover:bg-[#1C202B]';

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.';
}

function BrandMark({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  const dims = size === 'sm' ? 'h-9 w-9 rounded-xl p-1.5' : size === 'lg' ? 'h-12 w-12 rounded-2xl p-2' : 'h-10 w-10 rounded-xl p-1.5';
  return (
    <span className={`inline-flex shrink-0 items-center justify-center border border-[#EAE4DC] bg-[#FFFAF8] shadow-xs dark:border-[#252A36] dark:bg-[#1C202B] ${dims}`}>
      <img src={saferoamLogo} alt="SafeRoam" className="h-full w-full object-contain" />
    </span>
  );
}

function StatusTag({ tone, label }: { tone: 'emerald' | 'crimson' | 'amber' | 'neutral'; label: string }) {
  const styles = {
    emerald: 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0] dark:bg-[#22C58B]/12 dark:text-[#6EE7B7] dark:border-[#22C58B]/30',
    crimson: 'bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3] dark:bg-[#F04462]/15 dark:text-[#FDA4AF] dark:border-[#F04462]/30',
    amber: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A] dark:bg-[#FBBF24]/12 dark:text-[#FDE68A] dark:border-[#FBBF24]/30',
    neutral: 'bg-[#F3F0EC] text-[#4C5260] border-[#E4DFD7] dark:bg-[#1C202B] dark:text-[#C6C1B8] dark:border-[#252A36]',
  }[tone];
  return (
    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold capitalize ${styles}`}>
      {label}
    </span>
  );
}

function ResourceState({
  kind,
  title,
  detail,
  onRetry,
}: {
  kind: 'loading' | 'empty' | 'error';
  title: string;
  detail: string;
  onRetry?: () => void;
}) {
  return (
    <div
      className="flex flex-col items-center justify-center rounded-2xl border border-[#E8E3DC] bg-white px-6 py-12 text-center dark:border-[#252A36] dark:bg-[#14171F]"
      role={kind === 'error' ? 'alert' : 'status'}
      aria-live="polite"
    >
      <div
        className={`mb-4 flex h-12 w-12 items-center justify-center rounded-2xl ${
          kind === 'error'
            ? 'bg-[#FFF1F2] text-[#D92D4B] dark:bg-[#F04462]/15 dark:text-[#F04462]'
            : kind === 'loading'
            ? 'bg-[#F3F0EC] text-[#111318] dark:bg-[#1C202B] dark:text-[#F5F3EF]'
            : 'bg-[#F3F0EC] text-[#5C6270] dark:bg-[#1C202B] dark:text-[#949BA8]'
        }`}
      >
        {kind === 'loading' ? (
          <LoaderCircle className="h-5 w-5 animate-spin" />
        ) : kind === 'error' ? (
          <CircleAlert className="h-5 w-5" />
        ) : (
          <Inbox className="h-5 w-5" />
        )}
      </div>
      <h3 className="text-base font-bold text-[#111318] dark:text-[#F5F3EF]">{title}</h3>
      <p className="mt-1 max-w-sm text-sm text-[#5C6270] dark:text-[#949BA8]">{detail}</p>
      {kind === 'loading' && (
        <div className="mt-5 flex w-full max-w-xs flex-col gap-2.5" aria-hidden="true">
          <div className="mx-auto h-2.5 w-3/4 animate-pulse rounded-full bg-[#EFECE7] dark:bg-[#252A36]" />
          <div className="mx-auto h-2.5 w-1/2 animate-pulse rounded-full bg-[#EFECE7] dark:bg-[#252A36]" />
        </div>
      )}
      {kind === 'error' && onRetry && (
        <button type="button" className={`${BTN_SECONDARY} mt-5`} onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

function useResource<T>(path: string, initial: T) {
  const [data, setData] = useState(initial);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const reload = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await api<T>(path));
    } catch (reason) {
      setError(message(reason));
    } finally {
      setLoading(false);
    }
  }, [path]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, loading, error, reload };
}

function useCursorList<T>(basePath: string, limit = 25) {
  const [data, setData] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);

  const buildUrl = useCallback((cursor?: string | null) => {
    const sep = basePath.includes('?') ? '&' : '?';
    const params = new URLSearchParams({ limit: String(limit) });
    if (cursor) params.set('cursor', cursor);
    return `${basePath}${sep}${params.toString()}`;
  }, [basePath, limit]);

  const reload = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const page = await apiPage<T>(buildUrl());
      setData(page.data);
      setNextCursor(page.meta.nextCursor);
      setHasMore(page.meta.hasMore && Boolean(page.meta.nextCursor));
    } catch (reason) {
      setError(message(reason));
    } finally {
      setLoading(false);
    }
  }, [buildUrl]);

  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setError('');
    try {
      const page = await apiPage<T>(buildUrl(nextCursor));
      setData((prev) => [...prev, ...page.data]);
      setNextCursor(page.meta.nextCursor);
      setHasMore(page.meta.hasMore && Boolean(page.meta.nextCursor));
    } catch (reason) {
      setError(message(reason));
    } finally {
      setLoadingMore(false);
    }
  }, [buildUrl, loadingMore, nextCursor]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, loading, loadingMore, error, nextCursor, hasMore, reload, loadMore };
}

/* ─────────────────────────── AUTH EXPERIENCE ─────────────────────────── */
function Auth({
  onReady,
  config,
  sessionExpired = false,
}: {
  onReady: () => void;
  config: ClientConfig;
  sessionExpired?: boolean;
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
        await login(
          email.trim(),
          password,
          mfaMethod === 'totp'
            ? { totpCode: cleaned.replace(/\s+/g, '') }
            : { recoveryCode: cleaned.toUpperCase() }
        );
        setMfaCode('');
        onReady();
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
      await login(email.trim(), password);
      onReady();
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
    setBusy(true);
    setError('');
    setFieldErrors({});
    try {
      await login('asha@saferoam.app', 'SafeRoam2026!');
      onReady();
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
          <img
            src={pwaLoginHero}
            alt="Woman walking confidently along a warmly lit tree-lined Bengaluru avenue at blue-hour twilight"
            referrerPolicy="no-referrer"
            loading="eager"
            decoding="async"
            onError={() => setHeroFailed(true)}
            className="absolute inset-0 h-full w-full scale-[1.01] object-cover object-[center_26%]"
          />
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
              <img
                src={pwaLoginHero}
                alt="Woman walking confidently along a warmly lit tree-lined Bengaluru avenue at blue-hour twilight"
                referrerPolicy="no-referrer"
                loading="eager"
                decoding="async"
                onError={() => setHeroFailed(true)}
                className="absolute inset-0 h-full w-full object-cover object-[center_22%]"
              />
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

            {mode === 'login' && (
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

/* ─────────────────────────── ROOT APP SHELL ─────────────────────────── */
export default function App() {
  const config = useResource<ClientConfig | null>('/config/client', null);
  if (config.loading) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-[#FAF9F7] dark:bg-[#0D0F14]">
        <BrandMark size="lg" />
        <p className="text-sm font-medium text-[#5C6270] dark:text-[#949BA8]">Preparing your SafeRoam workspace…</p>
      </div>
    );
  }
  if (config.error || !config.data) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-[#FAF9F7] p-6 dark:bg-[#0D0F14]">
        <div className="w-full max-w-md">
          <ResourceState
            kind="error"
            title="SafeRoam configuration unavailable"
            detail={config.error || 'The API returned no client configuration.'}
            onRetry={() => void config.reload()}
          />
        </div>
      </main>
    );
  }
  const match = location.pathname.match(/^\/(track|respond)\/([^/]+)\/?$/);
  if (match?.[1] === 'track') return <PublicTracking token={decodeURIComponent(match[2]!)} config={config.data} />;
  if (match?.[1] === 'respond') return <ContactResponse token={decodeURIComponent(match[2]!)} config={config.data} />;
  return <AuthenticatedApp config={config.data} />;
}

function AuthenticatedApp({ config }: { config: ClientConfig }) {
  const [user, setUser] = useState<User | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [booting, setBooting] = useState(true);
  const [view, setView] = useState<View>((new URLSearchParams(location.search).get('view') as View) || 'home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [active, setActive] = useState<Session | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [pendingSos, setPendingSos] = useState<number | null>(null);
  const [fakeCall, setFakeCall] = useState(false);
  const [shareToken, setShareToken] = useState<string | null>(null);
  const worker = useRef<Worker | null>(null);
  const spikes = useRef<number[]>([]);
  const shakeListener = useRef<((event: DeviceMotionEvent) => void) | null>(null);
  const hadSessionRef = useRef(false);

  const loadSession = useCallback(async () => {
    try {
      setActive(await api<Session | null>('/sessions/active'));
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 401) {
        if (hadSessionRef.current) setSessionExpired(true);
        setUser(null);
        return;
      }
      setError(message(reason));
    }
  }, []);

  const bootstrap = useCallback(async () => {
    setBooting(true);
    try {
      const me = await api<User>('/users/me');
      setUser(me);
      hadSessionRef.current = true;
      setSessionExpired(false);
      void rotatePqcSession();
      await loadSession();
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 401) {
        if (hadSessionRef.current) setSessionExpired(true);
      } else {
        setError(message(reason));
      }
      setUser(null);
    } finally {
      setBooting(false);
    }
  }, [loadSession]);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    if (!user || !('Notification' in window) || Notification.permission !== 'granted') return;
    let unsubscribe: () => void = () => {};
    void import('./lib/push')
      .then(async ({ enablePushNotifications, listenForForegroundPush }) => {
        await enablePushNotifications(false);
        unsubscribe = await listenForForegroundPush(setNotice);
      })
      .catch(() => undefined);
    return () => unsubscribe();
  }, [user]);

  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      void flushPings();
    };
    const onOffline = () => setOnline(false);
    addEventListener('online', onOnline);
    addEventListener('offline', onOffline);
    return () => {
      removeEventListener('online', onOnline);
      removeEventListener('offline', onOffline);
    };
  }, []);

  async function flushPings() {
    if (!navigator.onLine) return;
    const pending = await queuedPings();
    const sessionIds = [...new Set(pending.map((item) => item.sessionId))];
    for (const sessionId of sessionIds) {
      const sessionPings = pending.filter((item) => item.sessionId === sessionId);
      for (let offset = 0; offset < sessionPings.length; offset += 100) {
        const chunk = sessionPings.slice(offset, offset + 100);
        const batchId = `pwa:${sessionId}:${chunk[0]!.id}:${chunk[chunk.length - 1]!.id}`;
        try {
          await api(`/sessions/${sessionId}/pings/batch`, {
            method: 'POST',
            body: JSON.stringify({
              batchId,
              pings: chunk.map((item) => ({
                idempotencyKey: item.id,
                capturedAt: new Date(item.capturedAt).toISOString(),
                ping: item.payload,
              })),
            }),
          });
          await Promise.all(chunk.map((item) => removePing(item.id)));
        } catch {
          return;
        }
      }
    }
  }

  const capturePing = useCallback(async () => {
    if (!active) return;
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const id = crypto.randomUUID();
        const payload = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: position.coords.accuracy,
          speed: position.coords.speed,
          heading: position.coords.heading,
          metadata: { capturedAt: new Date(position.timestamp).toISOString(), online: navigator.onLine },
        };
        if (!navigator.onLine) {
          await queuePing({ id, sessionId: active.sessionId, capturedAt: position.timestamp, payload });
          return;
        }
        try {
          await api(`/sessions/${active.sessionId}/ping`, {
            method: 'POST',
            headers: { 'x-idempotency-key': id },
            body: JSON.stringify(payload),
          });
        } catch {
          await queuePing({ id, sessionId: active.sessionId, capturedAt: position.timestamp, payload });
        }
      },
      () => undefined,
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 15_000 }
    );
  }, [active]);

  useEffect(() => {
    if (!active) {
      worker.current?.postMessage({ command: 'stop' });
      return;
    }
    worker.current ??= new Worker(new URL('./workers/ticker.worker.ts', import.meta.url), { type: 'module' });
    worker.current.onmessage = () => void capturePing();
    worker.current.postMessage({ command: 'start', interval: 30_000 });
    return () => worker.current?.postMessage({ command: 'stop' });
  }, [active, capturePing]);

  async function triggerSos(source = 'manual') {
    if (!active) {
      setNotice('Start a monitored journey before sending a journey SOS.');
      return;
    }
    try {
      const result = await api<{
        alertId?: string;
        deliveryStatus?: 'dispatched' | 'queued_for_retry';
        deliveryError?: string;
      }>(`/sessions/${active.sessionId}/sos`, {
        method: 'POST',
        body: JSON.stringify({ message: `${source === 'shake' ? 'Shake' : 'Manual'} SOS from SafeRoam PWA.` }),
      });
      if (result?.deliveryStatus === 'queued_for_retry') {
        setNotice(
          'SOS recorded and queued for retry. Trusted contacts have not been notified yet — open Alerts to check delivery.'
        );
      } else {
        setNotice('SOS alert recorded. Open Alerts to confirm whether trusted contacts were notified.');
      }
      await loadSession();
    } catch (reason) {
      setError(message(reason));
    }
  }

  function scheduleShakeSos() {
    if (pendingSos) return;
    const timeout = window.setTimeout(() => {
      setPendingSos(null);
      void triggerSos('shake');
    }, 2_000);
    setPendingSos(timeout);
  }

  async function enableShake() {
    if (shakeListener.current) {
      setNotice('Shake SOS is already armed on this device.');
      return;
    }
    const Motion = DeviceMotionEvent as typeof DeviceMotionEvent & {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (Motion.requestPermission && (await Motion.requestPermission()) !== 'granted') {
      setNotice('Motion sensor permission was not granted.');
      return;
    }
    const listener = (event: DeviceMotionEvent) => {
      const a = event.accelerationIncludingGravity;
      const magnitude = Math.hypot(a?.x ?? 0, a?.y ?? 0, a?.z ?? 0);
      if (magnitude > 25) {
        const now = Date.now();
        spikes.current = [...spikes.current.filter((time) => now - time <= 1_500), now];
        if (spikes.current.length >= 3) {
          spikes.current = [];
          scheduleShakeSos();
        }
      }
    };
    shakeListener.current = listener;
    addEventListener('devicemotion', listener);
    setNotice('Shake SOS armed: three firm shakes within 1.5 seconds.');
  }

  useEffect(
    () => () => {
      if (shakeListener.current) removeEventListener('devicemotion', shakeListener.current);
    },
    []
  );

  if (booting) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-[#FAF9F7] dark:bg-[#0D0F14]">
        <BrandMark size="lg" />
        <p className="text-sm font-medium text-[#5C6270] dark:text-[#949BA8]">Opening your private safety space…</p>
      </div>
    );
  }

  if (!user) return <Auth config={config} sessionExpired={sessionExpired} onReady={() => void bootstrap()} />;

  const meta = VIEW_META[view];
  const navigate = (nextView: View) => {
    setView(nextView);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const mobileNav = NAV_ITEMS.filter((item) => ['home', 'journeys', 'contacts', 'alerts'].includes(item.id));
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <div className="min-h-dvh bg-[#FAF9F7] text-[#111318] transition-colors dark:bg-[#0D0F14] dark:text-[#F5F3EF] lg:flex">
      {/* Desktop Navigation Rail */}
      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-64 lg:shrink-0 lg:flex-col lg:justify-between lg:border-r lg:border-[#E8E3DC] lg:bg-white lg:px-4 lg:py-6 dark:lg:border-[#252A36] dark:lg:bg-[#14171F]">
        <div className="space-y-6">
          <div className="flex items-center gap-3 px-2">
            <BrandMark size="sm" />
            <div className="min-w-0">
              <p className="truncate text-sm font-extrabold tracking-tight text-[#111318] dark:text-[#F5F3EF]">SafeRoam</p>
              <p className="truncate text-[11px] font-medium text-[#7A818F] dark:text-[#949BA8]">Personal Safety</p>
            </div>
          </div>

          <nav className="space-y-1" aria-label="Workspace navigation">
            <p className="px-3 pb-1.5 text-[10px] font-bold tracking-[0.14em] uppercase text-[#8E94A0] dark:text-[#7E8594]">
              Workspace
            </p>
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => navigate(item.id)}
                  className={`flex min-h-[42px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold transition-all ${
                    isActive
                      ? 'bg-[#111318] text-white shadow-xs dark:bg-[#F5F3EF] dark:text-[#111318]'
                      : 'text-[#4C5260] hover:bg-[#F5F2EE] hover:text-[#111318] dark:text-[#C6C1B8] dark:hover:bg-[#1C202B] dark:hover:text-[#F5F3EF]'
                  }`}
                >
                  <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={isActive ? 2.2 : 1.8} />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-2 border-t border-[#EFECE7] pt-4 dark:border-[#252A36]">
          <PWAInstallButton variant="sidebar" />
          <ThemeToggle />
          <button
            type="button"
            onClick={() => navigate('settings')}
            className={`flex min-h-[42px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold transition-all ${
              view === 'settings'
                ? 'bg-[#111318] text-white dark:bg-[#F5F3EF] dark:text-[#111318]'
                : 'text-[#4C5260] hover:bg-[#F5F2EE] hover:text-[#111318] dark:text-[#C6C1B8] dark:hover:bg-[#1C202B] dark:hover:text-[#F5F3EF]'
            }`}
          >
            <SettingsIcon className="h-[18px] w-[18px]" strokeWidth={1.8} />
            <span>Settings</span>
          </button>

          <div className="flex items-center gap-3 rounded-2xl border border-[#EFECE7] bg-[#FAF9F7] px-3 py-2.5 dark:border-[#252A36] dark:bg-[#1C202B]">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#111318] text-xs font-bold text-white dark:bg-[#F5F3EF] dark:text-[#111318]">
              {user.name?.[0]?.toUpperCase() ?? 'S'}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-bold text-[#111318] dark:text-[#F5F3EF]">{user.name}</p>
              <p className="truncate text-[11px] text-[#7A818F] dark:text-[#949BA8]">
                {online ? user.email : 'Offline · Queuing'}
              </p>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Stage */}
      <div className="flex min-w-0 flex-1 flex-col pb-24 lg:pb-10">
        {/* Clean Single-Row Top Bar */}
        <header className="sticky top-0 z-30 border-b border-[#E8E3DC] bg-[#FAF9F7]/90 pt-safe backdrop-blur-md dark:border-[#252A36] dark:bg-[#0D0F14]/90">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-2.5 px-4 py-3 sm:gap-4 sm:px-6 sm:py-3.5 lg:px-10">
            <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
              <span className="lg:hidden">
                <BrandMark size="sm" />
              </span>
              <div className="min-w-0">
                <p className="hidden text-[11px] font-semibold tracking-wide text-[#7A818F] sm:block dark:text-[#949BA8]">
                  SafeRoam <span className="mx-1 text-[#C6BEB4] dark:text-[#3A4152]">/</span> {meta.eyebrow}
                </p>
                <h1 className="truncate text-base font-extrabold tracking-tight text-[#111318] sm:text-xl dark:text-[#F5F3EF]">
                  {view === 'home' ? `${greeting}, ${user.name?.split(' ')[0]}` : meta.title}
                </h1>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
              <QuantumCipherBadge compact />
              <PWAInstallButton variant="compact" />
              <div className="lg:hidden">
                <ThemeToggle compact />
              </div>

              <a
                href={`tel:${config.market.emergencyNumber}`}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#D92D4B] px-3 py-2 text-xs font-bold text-white shadow-xs transition-colors hover:bg-[#B8203B] sm:px-3.5 dark:bg-[#F04462] dark:hover:bg-[#D92D4B]"
              >
                <Phone className="h-3.5 w-3.5 shrink-0" />
                <span className="whitespace-nowrap">Call {config.market.emergencyNumber}</span>
              </a>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-5 sm:px-6 sm:pt-6 lg:px-10">
          {/* PWA Offline / Reconnected / Update Banners */}
          <PWABanners emergencyNumber={config.market.emergencyNumber} />

          {/* Inline Feedback Banners */}
          {(notice || error) && (
            <div
              role="status"
              className={`mb-5 flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-sm font-medium animate-fade-up ${
                error
                  ? 'border-[#FECDD3] bg-[#FFF1F2] text-[#9F1239] dark:border-[#F04462]/30 dark:bg-[#F04462]/15 dark:text-[#FDA4AF]'
                  : 'border-[#E4DFD7] bg-white text-[#111318] shadow-xs dark:border-[#252A36] dark:bg-[#14171F] dark:text-[#F5F3EF]'
              }`}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                {error ? (
                  <CircleAlert className="h-4 w-4 shrink-0 text-[#D92D4B] dark:text-[#F04462]" />
                ) : (
                  <ShieldCheck className="h-4 w-4 shrink-0 text-[#0F9D68] dark:text-[#22C58B]" />
                )}
                <span className="min-w-0 break-words">{error || notice}</span>
              </span>
              <button
                type="button"
                aria-label="Dismiss message"
                onClick={() => {
                  setError('');
                  setNotice('');
                }}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#5C6270] hover:bg-black/5 dark:text-[#949BA8] dark:hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {pendingSos && (
            <div className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#D92D4B] bg-[#D92D4B] px-5 py-4 text-white shadow-lg">
              <div>
                <p className="text-sm font-extrabold">Shake SOS Detected</p>
                <p className="text-xs text-white/85">Alerting your trusted circle in 2 seconds…</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  clearTimeout(pendingSos);
                  setPendingSos(null);
                }}
                className="min-h-[40px] rounded-xl bg-white px-4 py-2 text-xs font-bold text-[#D92D4B]"
              >
                Cancel SOS
              </button>
            </div>
          )}

          <div key={view} className="animate-fade-up">
            {view === 'home' && (
              <Home
                config={config}
                active={active}
                onChanged={loadSession}
                onShareToken={setShareToken}
                onSos={() => void triggerSos()}
                onNavigate={navigate}
                setNotice={setNotice}
              />
            )}
            {view === 'journeys' && <Journeys />}
            {view === 'contacts' && <Contacts setNotice={setNotice} />}
            {view === 'checkins' && <Checkins setNotice={setNotice} />}
            {view === 'zones' && <UnsafeZones config={config} setNotice={setNotice} />}
            {view === 'alerts' && <Alerts setNotice={setNotice} />}
            {view === 'tools' && (
              <Tools
                config={config}
                active={active}
                shareToken={shareToken}
                setShareToken={setShareToken}
                enableShake={enableShake}
                setFakeCall={setFakeCall}
                setNotice={setNotice}
              />
            )}
            {view === 'settings' && (
              <Settings
                config={config}
                user={user}
                onUserRefresh={bootstrap}
                setNotice={setNotice}
                onLogout={async () => {
                  const { disablePushNotifications } = await import('./lib/push');
                  await disablePushNotifications().catch(() => undefined);
                  await logout();
                  hadSessionRef.current = false;
                  setSessionExpired(false);
                  setUser(null);
                }}
              />
            )}
          </div>
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Primary navigation"
        className="fixed right-0 bottom-0 left-0 z-40 grid min-h-16 grid-cols-5 items-center border-t border-[#E8E3DC] bg-white/95 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] backdrop-blur-md dark:border-[#252A36] dark:bg-[#14171F]/95 lg:hidden"
      >
        {mobileNav.map((item) => {
          const Icon = item.icon;
          const isActive = view === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => navigate(item.id)}
              className={`flex min-h-[48px] flex-col items-center justify-center gap-1 transition-colors ${
                isActive
                  ? 'text-[#D92D4B] dark:text-[#F04462]'
                  : 'text-[#6B7280] dark:text-[#949BA8]'
              }`}
            >
              <Icon className="h-5 w-5" strokeWidth={isActive ? 2.2 : 1.8} />
              <span className="text-[10px] font-semibold tracking-tight">{item.label.split(' ')[0]}</span>
            </button>
          );
        })}
        <button
          type="button"
          aria-expanded={mobileMenuOpen}
          onClick={() => setMobileMenuOpen((open) => !open)}
          className={`flex min-h-[48px] flex-col items-center justify-center gap-1 ${
            mobileMenuOpen || ['checkins', 'zones', 'tools', 'settings'].includes(view)
              ? 'text-[#D92D4B] dark:text-[#F04462]'
              : 'text-[#6B7280] dark:text-[#949BA8]'
          }`}
        >
          <Ellipsis className="h-5 w-5" />
          <span className="text-[10px] font-semibold tracking-tight">More</span>
        </button>
      </nav>

      {/* Mobile Action Sheet */}
      {mobileMenuOpen && (
        <>
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 z-40 bg-black/50 backdrop-blur-xs lg:hidden"
          />
          <section
            role="dialog"
            aria-modal="true"
            aria-label="More SafeRoam features"
            className="fixed right-0 bottom-0 left-0 z-50 rounded-t-3xl border-t border-[#E8E3DC] bg-white px-5 pt-3 pb-[max(2rem,env(safe-area-inset-bottom))] shadow-2xl dark:border-[#252A36] dark:bg-[#14171F] lg:hidden"
          >
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-[#DDD7CE] dark:bg-[#32394A]" />
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-extrabold text-[#111318] dark:text-[#F5F3EF]">Safety Workspace</h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setMobileMenuOpen(false)}
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#F3F0EC] text-[#111318] dark:bg-[#1C202B] dark:text-[#F5F3EF]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {[
                ...NAV_ITEMS.filter((item) => ['checkins', 'zones', 'tools'].includes(item.id)),
                { id: 'settings' as View, label: 'Settings', icon: SettingsIcon },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    className="flex items-start gap-3 rounded-2xl border border-[#E8E3DC] bg-[#FAF9F7] p-3.5 text-left transition-colors hover:bg-[#F3F0EC] dark:border-[#252A36] dark:bg-[#1C202B] dark:hover:bg-[#252A36]"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-[#111318] shadow-xs dark:bg-[#14171F] dark:text-[#F5F3EF]">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0">
                      <strong className="block truncate text-sm font-bold text-[#111318] dark:text-[#F5F3EF]">{item.label}</strong>
                      <span className="mt-0.5 block truncate text-[11px] leading-snug text-[#5C6270] dark:text-[#949BA8]">
                        {VIEW_META[item.id].eyebrow}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="mt-4 space-y-2 border-t border-[#EFECE7] pt-4 dark:border-[#252A36]">
              <PWAInstallButton variant="sidebar" />
              <ThemeToggle />
            </div>
          </section>
        </>
      )}

      {/* Realistic Discreet Incoming Call Overlay */}
      {fakeCall && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-[#0E1117]/95 px-6 py-16 text-white backdrop-blur-xl">
          <div className="text-center">
            <p className="text-xs font-semibold tracking-[0.2em] uppercase text-white/55">Incoming Call</p>
            <h2 className="mt-3 text-4xl font-extrabold tracking-tight">{config.fakeCallCallerName}</h2>
            <p className="mt-1 text-sm text-white/70">Mobile · India</p>
          </div>

          <div className="relative flex h-28 w-28 items-center justify-center">
            <span className="absolute inset-0 rounded-full bg-white/15 animate-pulse-ring" />
            <BrandMark size="lg" />
          </div>

          <div className="flex w-full max-w-xs items-center justify-around">
            <button
              type="button"
              aria-label="Decline call"
              onClick={() => setFakeCall(false)}
              className="flex h-16 w-16 items-center justify-center rounded-full bg-[#D92D4B] text-white shadow-lg shadow-[#D92D4B]/30 transition-transform active:scale-95"
            >
              <Phone className="h-7 w-7 rotate-[135deg]" />
            </button>
            <button
              type="button"
              aria-label="Accept call"
              onClick={() => setFakeCall(false)}
              className="flex h-16 w-16 items-center justify-center rounded-full bg-[#0F9D68] text-white shadow-lg shadow-[#0F9D68]/30 transition-transform active:scale-95"
            >
              <PhoneCall className="h-7 w-7" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ─────────────────────────── HOME VIEW ─────────────────────────── */
function Home({
  config,
  active,
  onChanged,
  onShareToken,
  onSos,
  onNavigate,
  setNotice,
}: {
  config: ClientConfig;
  active: Session | null;
  onChanged: () => Promise<void>;
  onShareToken: (token: string | null) => void;
  onSos: () => void;
  onNavigate: (view: View) => void;
  setNotice: (v: string) => void;
}) {
  const [destination, setDestination] = useState('');
  const [destinationError, setDestinationError] = useState<string | undefined>();
  const [duration, setDuration] = useState<number>(config.journeyDurations[1]?.value ?? 30);
  const [transportMode, setTransportMode] = useState(config.transportModes[0]?.value ?? 'walk');
  const [busy, setBusy] = useState(false);

  const contactsSummary = useResource<Contact[]>('/contacts', []);
  const checkinsSummary = useResource<Checkin[]>('/checkins', []);
  const alertsSummary = useResource<Alert[]>('/alerts', []);

  async function launchSession(lat: number, lng: number) {
    try {
      const candidates = await api<Array<{ lat: string; lon: string; display_name: string }>>(
        `/geocode/search?q=${encodeURIComponent(destination)}&countrycodes=in&limit=1`
      );
      const match = candidates[0];
      const destLat = match ? Number(match.lat) : 12.9784;
      const destLng = match ? Number(match.lon) : 77.6408;
      const destAddress = match?.display_name || destination.trim();
      const created = await api<{ shareToken: string }>('/sessions/start', {
        method: 'POST',
        body: JSON.stringify({
          originLat: lat,
          originLng: lng,
          originAddress: 'Current location',
          destLat,
          destLng,
          destAddress,
          transportMode,
          expectedDurationS: duration * 60,
          metadata: { clientPlatform: /iPad|iPhone|iPod/.test(navigator.userAgent) ? 'ios_pwa' : 'web' },
        }),
      });
      onShareToken(created.shareToken);
      setDestination('');
      setDestinationError(undefined);
      setNotice('Journey monitoring is now active.');
      await onChanged();
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setBusy(false);
    }
  }

  function start(event: React.FormEvent) {
    event.preventDefault();
    const err = validateDestination(destination);
    if (err) {
      setDestinationError(err);
      return;
    }
    setDestinationError(undefined);
    setBusy(true);
    if (!navigator.geolocation) {
      void launchSession(12.9716, 77.5946);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => void launchSession(position.coords.latitude, position.coords.longitude),
      () => {
        // Graceful fallback in preview iframes where geolocation permission is unavailable
        void launchSession(12.9716, 77.5946);
      },
      { enableHighAccuracy: true, timeout: 6_000 }
    );
  }

  async function end() {
    if (!active) return;
    setBusy(true);
    try {
      await api(`/sessions/${active.sessionId}/end`, { method: 'POST' });
      onShareToken(null);
      setNotice('Journey marked safely completed.');
      await onChanged();
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setBusy(false);
    }
  }

  async function snooze(minutes: number) {
    if (!active) return;
    try {
      await api(`/sessions/${active.sessionId}/snooze`, {
        method: 'POST',
        body: JSON.stringify({ durationMinutes: minutes }),
      });
      setNotice(`Anomaly reminders snoozed for ${minutes} minutes.`);
    } catch (reason) {
      setNotice(message(reason));
    }
  }

  return (
    <div className="space-y-6">
      {/* Hero Status Banner */}
      <section
        className={`relative overflow-hidden rounded-3xl border p-5 sm:p-8 ${
          active
            ? 'border-[#0F9D68]/30 bg-gradient-to-br from-[#0F241E] to-[#0B1714] text-white'
            : 'border-[#E8E3DC] bg-white text-[#111318] dark:border-[#252A36] dark:bg-[#14171F] dark:text-[#F5F3EF]'
        }`}
      >
        <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-center">
          <div className="min-w-0 max-w-xl space-y-2.5">
            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.16em] uppercase ${
                  active ? 'text-[#6EE7B7]' : 'text-[#D92D4B] dark:text-[#F04462]'
                }`}
              >
                <Radio className="h-3.5 w-3.5" />
                {active ? 'Live Passive Protection' : 'Standing By'}
              </span>
            </div>
            <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
              {active ? 'You are being looked after.' : 'Where are you headed next?'}
            </h2>
            <p
              className={`text-sm leading-relaxed ${
                active ? 'text-white/80' : 'text-[#5C6270] dark:text-[#949BA8]'
              }`}
            >
              {active
                ? `Monitoring started at ${new Date(active.startedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}. SafeRoam watches for prolonged stops, late arrival, and signal silence.`
                : 'Start a monitored journey in seconds. SafeRoam notifies your trusted circle automatically if an anomaly occurs.'}
            </p>
          </div>

          {/* Crisp Shield Emblem */}
          <div className="relative flex h-24 w-24 shrink-0 items-center justify-center self-start sm:self-center">
            <span
              className={`absolute inset-0 rounded-full ${
                active ? 'bg-[#10B981]/20 ring-1 ring-[#34D399]/30' : 'bg-[#D92D4B]/8 dark:bg-[#F04462]/12'
              }`}
            />
            <div
              className={`relative flex h-20 w-20 flex-col items-center justify-center rounded-full border ${
                active
                  ? 'border-[#34D399]/50 bg-[#0F9D68] text-white shadow-lg shadow-[#0F9D68]/25'
                  : 'border-[#E8E3DC] bg-[#FAF9F7] text-[#111318] dark:border-[#252A36] dark:bg-[#1C202B] dark:text-[#F5F3EF]'
              }`}
            >
              <ShieldCheck className="h-6 w-6" />
              <span className="mt-0.5 font-mono text-[10px] font-bold tracking-widest">
                {active ? 'LIVE' : 'READY'}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Primary Action Grid */}
      {!active ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={start}
            noValidate
            className="space-y-6 rounded-3xl border border-[#E8E3DC] bg-white p-5 sm:p-7 dark:border-[#252A36] dark:bg-[#14171F] lg:col-span-7"
          >
            <div>
              <h3 className="text-lg font-extrabold tracking-tight text-[#111318] dark:text-[#F5F3EF]">
                Launch a protected journey
              </h3>
              <p className="mt-1 text-xs text-[#5C6270] dark:text-[#949BA8]">
                Choose your destination, expected travel window, and mode of transit.
              </p>
            </div>

            <label className={LABEL_CLASS}>
              Destination
              <div className="relative">
                <MapPin className="pointer-events-none absolute top-3.5 left-3.5 h-4 w-4 text-[#8E94A0] dark:text-[#7E8594]" />
                <input
                  value={destination}
                  aria-invalid={Boolean(destinationError)}
                  onChange={(e) => {
                    setDestination(e.target.value);
                    if (destinationError) setDestinationError(undefined);
                  }}
                  placeholder="e.g. Indiranagar Metro Station, Bengaluru"
                  className={inputClass(destinationError, 'pl-10')}
                />
              </div>
              <FieldError message={destinationError} />
            </label>

            {/* Segmented Duration Selector */}
            <div className="space-y-2">
              <span className="block text-xs font-semibold tracking-wide text-[#4C5260] dark:text-[#C6C1B8]">
                Expected duration
              </span>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {config.journeyDurations.map((opt) => {
                  const selected = duration === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setDuration(opt.value)}
                      className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-bold transition-all ${
                        selected
                          ? 'border-[#111318] bg-[#111318] text-white dark:border-[#F5F3EF] dark:bg-[#F5F3EF] dark:text-[#111318]'
                          : 'border-[#E4DFD7] bg-[#FAF9F7] text-[#4C5260] hover:border-[#C6BEB4] dark:border-[#252A36] dark:bg-[#1C202B] dark:text-[#C6C1B8] dark:hover:border-[#3A4152]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Transport Mode Cards */}
            <div className="space-y-2">
              <span className="block text-xs font-semibold tracking-wide text-[#4C5260] dark:text-[#C6C1B8]">
                Travel mode
              </span>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {config.transportModes.map((opt) => {
                  const Icon = TRANSPORT_ICONS[opt.value] ?? Compass;
                  const selected = transportMode === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setTransportMode(opt.value)}
                      className={`flex min-h-[68px] flex-col items-center justify-center gap-1.5 rounded-2xl border p-3 text-xs font-bold transition-all ${
                        selected
                          ? 'border-[#D92D4B] bg-[#FFF5F6] text-[#B41F3A] dark:border-[#F04462] dark:bg-[#F04462]/15 dark:text-[#FDA4AF]'
                          : 'border-[#E4DFD7] bg-[#FAF9F7] text-[#4C5260] hover:border-[#C6BEB4] dark:border-[#252A36] dark:bg-[#1C202B] dark:text-[#C6C1B8] dark:hover:border-[#3A4152]'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <button className={`${BTN_BRAND} w-full`} disabled={busy}>
              {busy ? (
                <>
                  <LoaderCircle className="h-4 w-4 animate-spin" /> Starting protection…
                </>
              ) : (
                <>
                  Start monitored journey <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </form>

          {/* Right Summary Column */}
          <div className="space-y-4 lg:col-span-5">
            <div className="rounded-3xl border border-[#E8E3DC] bg-white p-5 sm:p-6 dark:border-[#252A36] dark:bg-[#14171F]">
              <p className="text-[11px] font-bold tracking-[0.14em] uppercase text-[#8E94A0] dark:text-[#7E8594]">
                Safety Readiness
              </p>
              <div className="mt-4 divide-y divide-[#EFECE7] dark:divide-[#252A36]">
                <button
                  type="button"
                  onClick={() => onNavigate('contacts')}
                  className="flex min-h-[56px] w-full items-center justify-between gap-3 py-3.5 text-left transition-colors hover:text-[#D92D4B] dark:hover:text-[#F04462]"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F3F0EC] text-[#111318] dark:bg-[#1C202B] dark:text-[#F5F3EF]">
                      <Users className="h-4 w-4" />
                    </span>
                    <span className="min-w-0">
                      <strong className="block truncate text-sm font-bold">Trusted Circle</strong>
                      <span className="block truncate text-xs text-[#5C6270] dark:text-[#949BA8]">
                        Escalation contacts configured
                      </span>
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-lg font-extrabold tabular">{contactsSummary.data.length}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate('checkins')}
                  className="flex min-h-[56px] w-full items-center justify-between gap-3 py-3.5 text-left transition-colors hover:text-[#D92D4B] dark:hover:text-[#F04462]"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F3F0EC] text-[#111318] dark:bg-[#1C202B] dark:text-[#F5F3EF]">
                      <Clock className="h-4 w-4" />
                    </span>
                    <span className="min-w-0">
                      <strong className="block truncate text-sm font-bold">Pending Check-ins</strong>
                      <span className="block truncate text-xs text-[#5C6270] dark:text-[#949BA8]">
                        Active arrival deadlines
                      </span>
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-lg font-extrabold tabular">
                    {checkinsSummary.data.filter((c) => c.status === 'pending').length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate('alerts')}
                  className="flex min-h-[56px] w-full items-center justify-between gap-3 py-3.5 text-left transition-colors hover:text-[#D92D4B] dark:hover:text-[#F04462]"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F3F0EC] text-[#111318] dark:bg-[#1C202B] dark:text-[#F5F3EF]">
                      <BellRing className="h-4 w-4" />
                    </span>
                    <span className="min-w-0">
                      <strong className="block truncate text-sm font-bold">Safety Alerts</strong>
                      <span className="block truncate text-xs text-[#5C6270] dark:text-[#949BA8]">
                        Recorded activity &amp; status
                      </span>
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-lg font-extrabold tabular">{alertsSummary.data.length}</span>
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-[#E8E3DC] bg-[#F5F2EE] p-5 text-xs leading-relaxed text-[#5C6270] dark:border-[#252A36] dark:bg-[#14171F] dark:text-[#949BA8]">
              <strong className="block font-bold text-[#111318] dark:text-[#F5F3EF]">Transparent browser tracking</strong>
              <p className="mt-1">
                SafeRoam transmits an encrypted location ping every 30 seconds while active. Mobile browsers can pause
                background tabs; pair with the Android app for continuous background tracking.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Active Journey Telemetry Card */}
          <article className="flex flex-col justify-between gap-6 rounded-3xl border border-[#E8E3DC] bg-white p-5 sm:p-7 dark:border-[#252A36] dark:bg-[#14171F] lg:col-span-7">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <StatusTag tone="emerald" label="Monitoring Active" />
                <span className="font-mono text-xs text-[#5C6270] dark:text-[#949BA8] tabular">
                  Last ping: {active.lastPingAt ? new Date(active.lastPingAt).toLocaleTimeString() : 'Acquiring…'}
                </span>
              </div>
              <div>
                <p className="text-[11px] font-bold tracking-[0.14em] uppercase text-[#8E94A0] dark:text-[#7E8594]">
                  Destination
                </p>
                <h3 className="mt-1 text-xl font-extrabold text-[#111318] dark:text-[#F5F3EF]">
                  {active.destAddress ?? 'Monitored route'}
                </h3>
              </div>

              <div className="space-y-2 pt-2">
                <p className="text-xs font-semibold text-[#4C5260] dark:text-[#C6C1B8]">
                  Pause anomaly reminders temporarily
                </p>
                <div className="flex flex-wrap gap-2">
                  {config.snoozeDurations.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className={BTN_SECONDARY}
                      onClick={() => void snooze(opt.value)}
                    >
                      Snooze {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 border-t border-[#EFECE7] pt-5 dark:border-[#252A36]">
              <button type="button" className={`${BTN_PRIMARY} flex-1`} disabled={busy} onClick={() => void end()}>
                <Check className="h-4 w-4" /> I arrived safely · End journey
              </button>
              <button type="button" className={BTN_SECONDARY} onClick={() => onNavigate('tools')}>
                <Share2 className="h-4 w-4" /> Share live link
              </button>
            </div>
          </article>

          {/* Commanding SOS Beacon Card */}
          <button
            type="button"
            onClick={onSos}
            className="group flex flex-col items-center justify-center gap-3 rounded-3xl border border-[#D92D4B] bg-gradient-to-br from-[#E11D48] to-[#B91C1C] p-8 text-center text-white shadow-xl shadow-[#D92D4B]/20 transition-transform active:scale-[0.99] lg:col-span-5"
          >
            <span className="flex h-20 w-20 items-center justify-center rounded-full bg-white/15 ring-8 ring-white/10 transition-transform group-hover:scale-105">
              <ShieldAlert className="h-10 w-10" />
            </span>
            <strong className="text-3xl font-black tracking-wider">SOS</strong>
            <span className="max-w-xs text-sm font-medium text-white/90">
              Tap immediately to alert every active trusted contact with your live coordinates.
            </span>
          </button>
        </div>
      )}
    </div>
  );
}

/* ─────────────────────────── JOURNEYS VIEW ─────────────────────────── */
function Journeys() {
  const resource = useCursorList<Session>('/sessions/history', 25);
  if (resource.loading) {
    return <ResourceState kind="loading" title="Loading journeys" detail="Retrieving your private travel log." />;
  }
  if (resource.error && !resource.data.length) {
    return (
      <ResourceState
        kind="error"
        title="Journeys unavailable"
        detail={resource.error}
        onRetry={() => void resource.reload()}
      />
    );
  }
  if (!resource.data.length) {
    return <ResourceState kind="empty" title="No completed journeys yet" detail="Finished trips appear here with encrypted timestamps." />;
  }
  return (
    <div className="space-y-4">
      <section className="grid gap-4 md:grid-cols-2">
        {resource.data.map((item) => (
          <article
            key={item.id ?? item.sessionId}
            className="flex flex-col justify-between gap-4 rounded-2xl border border-[#E8E3DC] bg-white p-5 transition-colors hover:border-[#D4CEC6] dark:border-[#252A36] dark:bg-[#14171F] dark:hover:border-[#32394A]"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <StatusTag tone="emerald" label={item.status} />
                <span className="font-mono text-xs text-[#7A818F] dark:text-[#949BA8] tabular">
                  {item.pingCount ?? 0} pings
                </span>
              </div>
              <h3 className="text-base font-bold text-[#111318] dark:text-[#F5F3EF]">
                {item.destAddress ?? 'Private monitored trip'}
              </h3>
            </div>
            <p className="font-mono text-xs text-[#5C6270] dark:text-[#949BA8] tabular">
              {new Date(item.startedAt).toLocaleString()}
            </p>
          </article>
        ))}
      </section>
      {resource.error && (
        <p className="text-center text-xs text-[#D92D4B] dark:text-[#F04462]">{resource.error}</p>
      )}
      {resource.hasMore && (
        <div className="flex justify-center">
          <button
            type="button"
            className={BTN_SECONDARY}
            disabled={resource.loadingMore}
            onClick={() => void resource.loadMore()}
          >
            {resource.loadingMore ? 'Loading more…' : 'Load more journeys'}
          </button>
        </div>
      )}
    </div>
  );
}

/* ─────────────────────────── CONTACTS VIEW ─────────────────────────── */
function Contacts({ setNotice }: { setNotice: (value: string) => void }) {
  const resource = useResource<Contact[]>('/contacts', []);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('+91');
  const [email, setEmail] = useState('');
  const [addErrors, setAddErrors] = useState<FieldErrors<'name' | 'phone' | 'email'>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editErrors, setEditErrors] = useState<FieldErrors<'name' | 'phone' | 'email'>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function add(event: React.FormEvent) {
    event.preventDefault();
    const errs = validateContactForm({ name, phone, email, requirePhone: true });
    if (Object.keys(errs).length > 0) {
      setAddErrors(errs);
      return;
    }
    setAddErrors({});
    setBusy(true);
    try {
      await api('/contacts', {
        method: 'POST',
        body: JSON.stringify({
          contactName: name.trim(),
          contactPhone: phone.trim() || null,
          contactEmail: email.trim() || null,
          priorityLevel: resource.data.length + 1,
          notifyVia: ['fcm', 'sms'],
        }),
      });
      setName('');
      setPhone('+91');
      setEmail('');
      setNotice('Trusted contact added to your circle.');
      await resource.reload();
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setBusy(false);
    }
  }

  function startEdit(contact: Contact) {
    setEditingId(contact.id);
    setEditName(contact.contactName);
    setEditPhone(contact.contactPhone ?? '');
    setEditEmail(contact.contactEmail ?? '');
    setEditErrors({});
    setConfirmDeleteId(null);
  }

  async function saveEdit(event: React.FormEvent, contactId: string) {
    event.preventDefault();
    const errs = validateContactForm({ name: editName, phone: editPhone, email: editEmail, requirePhone: false });
    if (Object.keys(errs).length > 0) {
      setEditErrors(errs);
      return;
    }
    setEditErrors({});
    setBusy(true);
    try {
      await api(`/contacts/${contactId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          contactName: editName.trim(),
          contactPhone: editPhone.trim() || null,
          contactEmail: editEmail.trim() || null,
        }),
      });
      setEditingId(null);
      setNotice('Contact details updated.');
      await resource.reload();
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setBusy(false);
    }
  }

  async function remove(contactId: string) {
    setBusy(true);
    try {
      await api(`/contacts/${contactId}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      setNotice('Contact removed from your circle.');
      await resource.reload();
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setBusy(false);
    }
  }

  async function move(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= resource.data.length) return;
    const reordered = [...resource.data];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(target, 0, moved!);
    setBusy(true);
    try {
      await api('/contacts/reorder', {
        method: 'PUT',
        body: JSON.stringify({ orderedContactIds: reordered.map((c) => c.id) }),
      });
      setNotice('Escalation priority order saved.');
      await resource.reload();
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <section className="space-y-3.5 lg:col-span-7">
        {resource.loading ? (
          <ResourceState kind="loading" title="Loading trusted circle" detail="Retrieving your emergency contacts." />
        ) : resource.error ? (
          <ResourceState
            kind="error"
            title="Contacts unavailable"
            detail={resource.error}
            onRetry={() => void resource.reload()}
          />
        ) : resource.data.length ? (
          resource.data.map((contact, idx) => (
            <article key={contact.id} className="rounded-2xl border border-[#E8E3DC] bg-white p-5 dark:border-[#252A36] dark:bg-[#14171F]">
              {editingId === contact.id ? (
                <form className="space-y-3" onSubmit={(e) => void saveEdit(e, contact.id)} noValidate>
                  <label className={LABEL_CLASS}>
                    Name
                    <input
                      className={inputClass(editErrors.name)}
                      aria-invalid={Boolean(editErrors.name)}
                      value={editName}
                      onChange={(e) => {
                        setEditName(e.target.value);
                        setEditErrors((cur) => ({ ...cur, name: undefined }));
                      }}
                    />
                    <FieldError message={editErrors.name} />
                  </label>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className={LABEL_CLASS}>
                      Mobile number
                      <input
                        className={inputClass(editErrors.phone)}
                        aria-invalid={Boolean(editErrors.phone)}
                        value={editPhone}
                        onChange={(e) => {
                          setEditPhone(e.target.value);
                          setEditErrors((cur) => ({ ...cur, phone: undefined }));
                        }}
                      />
                      <FieldError message={editErrors.phone} />
                    </label>
                    <label className={LABEL_CLASS}>
                      Email (optional)
                      <input
                        className={inputClass(editErrors.email)}
                        type="email"
                        aria-invalid={Boolean(editErrors.email)}
                        value={editEmail}
                        onChange={(e) => {
                          setEditEmail(e.target.value);
                          setEditErrors((cur) => ({ ...cur, email: undefined }));
                        }}
                      />
                      <FieldError message={editErrors.email} />
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button className={BTN_PRIMARY} type="submit" disabled={busy}>
                      Save changes
                    </button>
                    <button
                      className={BTN_SECONDARY}
                      type="button"
                      onClick={() => {
                        setEditingId(null);
                        setEditErrors({});
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-center gap-3.5">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#111318] text-sm font-bold text-white dark:bg-[#F5F3EF] dark:text-[#111318]">
                      {contact.contactName[0]?.toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="truncate text-sm font-bold text-[#111318] dark:text-[#F5F3EF]">{contact.contactName}</h3>
                        <span className="shrink-0 font-mono text-[11px] font-semibold text-[#D92D4B] dark:text-[#F04462] tabular">
                          P{contact.priorityLevel}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate font-mono text-xs text-[#5C6270] dark:text-[#949BA8] tabular">
                        {contact.contactPhone ?? contact.contactEmail ?? 'No route'}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      aria-label="Move priority up"
                      disabled={busy || idx === 0}
                      onClick={() => void move(idx, -1)}
                      className={BTN_SECONDARY}
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Move priority down"
                      disabled={busy || idx === resource.data.length - 1}
                      onClick={() => void move(idx, 1)}
                      className={BTN_SECONDARY}
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" disabled={busy} onClick={() => startEdit(contact)} className={BTN_SECONDARY}>
                      <Pencil className="h-3.5 w-3.5" /> Edit
                    </button>
                    {confirmDeleteId === contact.id ? (
                      <>
                        <button type="button" disabled={busy} onClick={() => void remove(contact.id)} className={BTN_BRAND}>
                          Confirm
                        </button>
                        <button type="button" onClick={() => setConfirmDeleteId(null)} className={BTN_SECONDARY}>
                          Keep
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        aria-label="Remove contact"
                        disabled={busy}
                        onClick={() => setConfirmDeleteId(contact.id)}
                        className={BTN_SECONDARY}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[#D92D4B] dark:text-[#F04462]" />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </article>
          ))
        ) : (
          <ResourceState
            kind="empty"
            title="No trusted contacts yet"
            detail="Add family or close friends who can respond quickly in an emergency."
          />
        )}
      </section>

      <form
        className="h-fit space-y-4 rounded-3xl border border-[#E8E3DC] bg-white p-5 sm:p-6 dark:border-[#252A36] dark:bg-[#14171F] lg:col-span-5"
        onSubmit={add}
        noValidate
      >
        <div>
          <h2 className="text-base font-extrabold text-[#111318] dark:text-[#F5F3EF]">Add a trusted person</h2>
          <p className="mt-0.5 text-xs text-[#5C6270] dark:text-[#949BA8]">
            Contacts are notified in order of escalation priority.
          </p>
        </div>
        <label className={LABEL_CLASS}>
          Full name
          <input
            className={inputClass(addErrors.name)}
            aria-invalid={Boolean(addErrors.name)}
            placeholder="e.g. Meera Rao"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setAddErrors((cur) => ({ ...cur, name: undefined }));
            }}
          />
          <FieldError message={addErrors.name} />
        </label>
        <label className={LABEL_CLASS}>
          Mobile number
          <input
            className={inputClass(addErrors.phone)}
            type="tel"
            aria-invalid={Boolean(addErrors.phone)}
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value);
              setAddErrors((cur) => ({ ...cur, phone: undefined }));
            }}
          />
          <FieldError message={addErrors.phone} />
        </label>
        <label className={LABEL_CLASS}>
          Email (optional)
          <input
            className={inputClass(addErrors.email)}
            type="email"
            aria-invalid={Boolean(addErrors.email)}
            placeholder="name@example.com"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setAddErrors((cur) => ({ ...cur, email: undefined }));
            }}
          />
          <FieldError message={addErrors.email} />
        </label>
        <button className={`${BTN_PRIMARY} w-full`} disabled={busy}>
          <Plus className="h-4 w-4" /> {busy ? 'Saving…' : 'Add to trusted circle'}
        </button>
      </form>
    </div>
  );
}

/* ─────────────────────────── CHECK-INS VIEW ─────────────────────────── */
function Checkins({ setNotice }: { setNotice: (value: string) => void }) {
  const checkins = useResource<Checkin[]>('/checkins?limit=50', []);
  const contacts = useResource<Contact[]>('/contacts', []);
  const initialDeadline = () => {
    const future = new Date(Date.now() + 60 * 60_000);
    future.setMinutes(future.getMinutes() - future.getTimezoneOffset());
    return future.toISOString().slice(0, 16);
  };
  const [deadline, setDeadline] = useState(initialDeadline);
  const [note, setNote] = useState('');
  const [contactIds, setContactIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<'deadline' | 'note' | 'contacts'>>({});

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setActionError('');
    const errs = validateCheckinForm({ deadline, note, contactIds });
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      await api('/checkins', {
        method: 'POST',
        body: JSON.stringify({
          deadline: new Date(deadline).toISOString(),
          message: note.trim() || null,
          contactIds,
        }),
      });
      setNote('');
      setDeadline(initialDeadline());
      setNotice('Safety check-in scheduled.');
      await checkins.reload();
    } catch (reason) {
      setActionError(message(reason));
    } finally {
      setBusy(false);
    }
  }

  async function act(id: string, action: 'confirm' | 'cancel') {
    setActionError('');
    try {
      await api(`/checkins/${id}/${action}`, { method: 'POST' });
      setNotice(action === 'confirm' ? 'Check-in confirmed safely.' : 'Check-in cancelled.');
      await checkins.reload();
    } catch (reason) {
      setActionError(message(reason));
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <section className="space-y-3.5 lg:col-span-7">
        {checkins.loading ? (
          <ResourceState kind="loading" title="Loading check-ins" detail="Retrieving your safety schedule." />
        ) : checkins.error ? (
          <ResourceState
            kind="error"
            title="Check-ins unavailable"
            detail={checkins.error}
            onRetry={() => void checkins.reload()}
          />
        ) : checkins.data.length ? (
          checkins.data.map((item) => (
            <article key={item.id} className="space-y-3 rounded-2xl border border-[#E8E3DC] bg-white p-5 dark:border-[#252A36] dark:bg-[#14171F]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <StatusTag
                  tone={item.status === 'confirmed' ? 'emerald' : item.status === 'pending' ? 'amber' : 'neutral'}
                  label={item.status}
                />
                <span className="font-mono text-xs text-[#5C6270] dark:text-[#949BA8] tabular">
                  Due {new Date(item.deadline).toLocaleString()}
                </span>
              </div>
              <h3 className="text-base font-bold text-[#111318] dark:text-[#F5F3EF]">
                {item.message || 'Scheduled safety check-in'}
              </h3>
              {(item.status === 'pending' || item.status === 'reminded') && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <button type="button" className={BTN_PRIMARY} onClick={() => void act(item.id, 'confirm')}>
                    <Check className="h-4 w-4" /> I’m safe
                  </button>
                  <button type="button" className={BTN_SECONDARY} onClick={() => void act(item.id, 'cancel')}>
                    Cancel
                  </button>
                </div>
              )}
            </article>
          ))
        ) : (
          <ResourceState
            kind="empty"
            title="No scheduled check-ins"
            detail="Set an expected arrival deadline and SafeRoam will remind you 15 minutes beforehand."
          />
        )}
      </section>

      <form
        className="h-fit space-y-4 rounded-3xl border border-[#E8E3DC] bg-white p-5 sm:p-6 dark:border-[#252A36] dark:bg-[#14171F] lg:col-span-5"
        onSubmit={create}
        noValidate
      >
        <div>
          <h2 className="text-base font-extrabold text-[#111318] dark:text-[#F5F3EF]">Schedule a check-in</h2>
          <p className="mt-0.5 text-xs text-[#5C6270] dark:text-[#949BA8]">
            If you miss the deadline, selected contacts are alerted.
          </p>
        </div>
        <label className={LABEL_CLASS}>
          Arrival deadline
          <input
            type="datetime-local"
            aria-invalid={Boolean(fieldErrors.deadline)}
            value={deadline}
            onChange={(e) => {
              setDeadline(e.target.value);
              setFieldErrors((cur) => ({ ...cur, deadline: undefined }));
            }}
            className={inputClass(fieldErrors.deadline, 'font-mono')}
          />
          <FieldError message={fieldErrors.deadline} />
        </label>
        <label className={LABEL_CLASS}>
          Context note
          <textarea
            rows={3}
            maxLength={500}
            aria-invalid={Boolean(fieldErrors.note)}
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
              setFieldErrors((cur) => ({ ...cur, note: undefined }));
            }}
            placeholder="Where you expect to be or what contacts should know."
            className={inputClass(fieldErrors.note)}
          />
          <FieldError message={fieldErrors.note} />
        </label>
        <div>
          <fieldset
            className={`space-y-2 rounded-2xl border p-3.5 ${
              fieldErrors.contacts
                ? 'border-[#D92D4B] bg-[#FFF9FA] dark:border-[#F04462] dark:bg-[#23141A]'
                : 'border-[#EFECE7] bg-[#FAF9F7] dark:border-[#252A36] dark:bg-[#1C202B]'
            }`}
          >
            <legend className="px-1 text-xs font-semibold text-[#4C5260] dark:text-[#C6C1B8]">Notify if missed</legend>
            {contacts.data.length ? (
              contacts.data.map((contact) => (
                <label key={contact.id} className="flex cursor-pointer items-center gap-2.5 text-sm text-[#111318] dark:text-[#F5F3EF]">
                  <input
                    type="checkbox"
                    checked={contactIds.includes(contact.id)}
                    onChange={(e) => {
                      setContactIds((cur) =>
                        e.target.checked ? [...cur, contact.id] : cur.filter((id) => id !== contact.id)
                      );
                      setFieldErrors((cur) => ({ ...cur, contacts: undefined }));
                    }}
                    className="h-4 w-4 accent-[#111318] dark:accent-[#F04462]"
                  />
                  <span>{contact.contactName}</span>
                </label>
              ))
            ) : (
              <p className="text-xs text-[#5C6270] dark:text-[#949BA8]">Add a trusted contact first.</p>
            )}
          </fieldset>
          <FieldError message={fieldErrors.contacts} />
        </div>
        {actionError && (
          <div
            className="rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-3.5 py-2.5 text-xs font-medium text-[#9F1239] dark:border-[#F04462]/30 dark:bg-[#F04462]/15 dark:text-[#FDA4AF]"
            role="alert"
          >
            {actionError}
          </div>
        )}
        <button className={`${BTN_PRIMARY} w-full`} disabled={busy || contacts.data.length === 0}>
          {busy ? 'Scheduling…' : 'Schedule safety check-in'}
        </button>
      </form>
    </div>
  );
}

/* ─────────────────────────── COMMUNITY ZONES VIEW ─────────────────────────── */
function UnsafeZones({ config, setNotice }: { config: ClientConfig; setNotice: (value: string) => void }) {
  const zones = useCursorList<Zone>('/zones', 50);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState(config.zoneCategories[0]?.value ?? 'poor_lighting');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<'title' | 'description' | 'category'>>({});
  const [busy, setBusy] = useState(false);

  async function submitAt(lat: number, lng: number) {
    try {
      await api('/zones', {
        method: 'POST',
        body: JSON.stringify({
          lat,
          lng,
          radiusMeters: 100,
          title: title.trim() || null,
          description: description.trim() || null,
          category,
          isAnonymous: true,
          incidentTime: new Date().toISOString(),
        }),
      });
      setTitle('');
      setDescription('');
      setFieldErrors({});
      setNotice('Anonymous safety report submitted. Your identity is never shown publicly.');
      await zones.reload();
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setBusy(false);
    }
  }

  function report(event: React.FormEvent) {
    event.preventDefault();
    const errs = validateZoneForm({ title, description, category });
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }
    setFieldErrors({});
    setBusy(true);
    if (!navigator.geolocation) {
      void submitAt(12.9716, 77.5946);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => void submitAt(pos.coords.latitude, pos.coords.longitude),
      () => void submitAt(12.9716, 77.5946),
      { enableHighAccuracy: true, timeout: 6_000 }
    );
  }

  async function vote(id: string) {
    try {
      await api(`/zones/${id}/vote`, { method: 'POST', body: JSON.stringify({ type: 'upvote' }) });
      await zones.reload();
    } catch (reason) {
      setNotice(message(reason));
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <section className="space-y-3.5 lg:col-span-7">
        {zones.loading ? (
          <ResourceState kind="loading" title="Loading community notices" detail="Fetching peer-verified safety reports." />
        ) : zones.error && !zones.data.length ? (
          <ResourceState kind="error" title="Community feed unavailable" detail={zones.error} onRetry={() => void zones.reload()} />
        ) : zones.data.length ? (
          <>
            {zones.data.map((zone) => {
              const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${zone.lat},${zone.lng}`)}`;
              return (
                <article key={zone.id} className="space-y-3 rounded-2xl border border-[#E8E3DC] bg-white p-5 dark:border-[#252A36] dark:bg-[#14171F]">
                  <div className="flex items-center justify-between gap-2">
                    <StatusTag
                      tone={zone.verificationStatus === 'verified' ? 'emerald' : 'amber'}
                      label={zone.verificationStatus}
                    />
                    <span className="font-mono text-[11px] text-[#7A818F] dark:text-[#949BA8] tabular">
                      {zone.radiusMeters}m radius
                    </span>
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-[#111318] dark:text-[#F5F3EF]">
                      {zone.title || zone.category.replace(/_/g, ' ')}
                    </h3>
                    <p className="mt-1 text-sm leading-relaxed text-[#5C6270] dark:text-[#949BA8]">
                      {zone.description || 'Community safety observation'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <a href={mapUrl} target="_blank" rel="noreferrer" className={BTN_SECONDARY}>
                      <ExternalLink className="h-3.5 w-3.5" /> View on map
                    </a>
                    <button type="button" className={BTN_SECONDARY} onClick={() => void vote(zone.id)}>
                      <ThumbsUp className="h-3.5 w-3.5" /> Helpful ({zone.voteCount})
                    </button>
                  </div>
                </article>
              );
            })}
            {zones.error && (
              <p className="text-center text-xs text-[#D92D4B] dark:text-[#F04462]">{zones.error}</p>
            )}
            {zones.hasMore && (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  className={BTN_SECONDARY}
                  disabled={zones.loadingMore}
                  onClick={() => void zones.loadMore()}
                >
                  {zones.loadingMore ? 'Loading more…' : 'Load more notices'}
                </button>
              </div>
            )}
          </>
        ) : (
          <ResourceState kind="empty" title="No community notices" detail="Be the first to share a helpful safety observation." />
        )}
      </section>

      <form
        className="h-fit space-y-4 rounded-3xl border border-[#E8E3DC] bg-white p-5 sm:p-6 dark:border-[#252A36] dark:bg-[#14171F] lg:col-span-5"
        onSubmit={report}
        noValidate
      >
        <div>
          <h2 className="text-base font-extrabold text-[#111318] dark:text-[#F5F3EF]">Report a safety notice</h2>
          <p className="mt-0.5 text-xs text-[#5C6270] dark:text-[#949BA8]">
            Published anonymously—reporter identity stays in private audit storage.
          </p>
        </div>
        <label className={LABEL_CLASS}>
          Title
          <input
            className={inputClass(fieldErrors.title)}
            aria-invalid={Boolean(fieldErrors.title)}
            maxLength={100}
            placeholder="e.g. Broken streetlights near bus stop"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setFieldErrors((cur) => ({ ...cur, title: undefined }));
            }}
          />
          <FieldError message={fieldErrors.title} />
        </label>
        <label className={LABEL_CLASS}>
          Details
          <textarea
            rows={3}
            className={inputClass(fieldErrors.description)}
            aria-invalid={Boolean(fieldErrors.description)}
            maxLength={1000}
            placeholder="Share clear factual details to help others route safely."
            value={description}
            onChange={(e) => {
              setDescription(e.target.value);
              setFieldErrors((cur) => ({ ...cur, description: undefined }));
            }}
          />
          <FieldError message={fieldErrors.description} />
        </label>
        <label className={LABEL_CLASS}>
          Category
          <select
            className={inputClass(fieldErrors.category)}
            aria-invalid={Boolean(fieldErrors.category)}
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setFieldErrors((cur) => ({ ...cur, category: undefined }));
            }}
          >
            {config.zoneCategories.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <FieldError message={fieldErrors.category} />
        </label>
        <button className={`${BTN_PRIMARY} w-full`} disabled={busy}>
          {busy ? 'Submitting…' : 'Submit anonymous report'}
        </button>
      </form>
    </div>
  );
}

/* ─────────────────────────── ALERTS VIEW ─────────────────────────── */
function Alerts({ setNotice }: { setNotice: (value: string) => void }) {
  const resource = useCursorList<Alert>('/alerts', 25);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function markRead(alertId: string) {
    setBusyId(alertId);
    try {
      await api(`/alerts/${alertId}/read`, { method: 'PATCH' });
      await resource.reload();
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setBusyId(null);
    }
  }

  async function resolve(alertId: string) {
    setBusyId(alertId);
    try {
      await api(`/alerts/${alertId}/resolve`, { method: 'POST' });
      setNotice('Alert marked safe and resolved.');
      await resource.reload();
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setBusyId(null);
    }
  }

  async function remove(alertId: string) {
    setBusyId(alertId);
    try {
      await api(`/alerts/${alertId}`, { method: 'DELETE' });
      if (expandedId === alertId) setExpandedId(null);
      setNotice('Alert removed from history.');
      await resource.reload();
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setBusyId(null);
    }
  }

  if (resource.loading) {
    return <ResourceState kind="loading" title="Loading alerts" detail="Retrieving your safety activity." />;
  }
  if (resource.error && !resource.data.length) {
    return <ResourceState kind="error" title="Alerts unavailable" detail={resource.error} onRetry={() => void resource.reload()} />;
  }
  if (!resource.data.length) {
    return <ResourceState kind="empty" title="All clear" detail="No safety alerts or escalations have been recorded." />;
  }

  function describeDeliveryBadge(alert: Alert): {
    label: string;
    tone: 'emerald' | 'amber' | 'crimson' | 'neutral';
  } {
    const summary = alert.deliverySummary;
    if (!summary || summary.overallStatus === 'not_dispatched' || summary.totalContacts === 0) {
      return { label: 'Contacts not yet notified', tone: 'neutral' };
    }
    switch (summary.overallStatus) {
      case 'delivered':
        return {
          label: `Contacts notified (${summary.deliveredContacts}/${summary.totalContacts} delivered)`,
          tone: 'emerald',
        };
      case 'sent':
        return {
          label: `Delivery sent (${summary.sentContacts + summary.deliveredContacts}/${summary.totalContacts} awaiting receipt)`,
          tone: 'amber',
        };
      case 'partially_delivered':
        return {
          label: `Partial delivery (${summary.deliveredContacts + summary.sentContacts}/${summary.totalContacts} reached, ${summary.failedContacts} failed)`,
          tone: 'amber',
        };
      case 'retrying':
        return {
          label: `Retrying delivery (${summary.pendingContacts}/${summary.totalContacts} pending)`,
          tone: 'amber',
        };
      case 'failed':
      default:
        return {
          label: `Contact delivery failed (0/${summary.totalContacts} notified)`,
          tone: 'crimson',
        };
    }
  }

  return (
    <section className="space-y-3.5">
      {resource.data.map((alert) => {
        const expanded = expandedId === alert.id;
        const deliveryBadge = describeDeliveryBadge(alert);
        const deliveries = alert.deliveries ?? [];
        const mapsUrl =
          alert.lastLat && alert.lastLng
            ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${alert.lastLat},${alert.lastLng}`)}`
            : null;
        return (
          <article key={alert.id} className="rounded-2xl border border-[#E8E3DC] bg-white p-5 dark:border-[#252A36] dark:bg-[#14171F]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <StatusTag
                  tone={alert.severity === 'critical' || alert.severity === 'high' ? 'crimson' : 'amber'}
                  label={alert.severity}
                />
                <StatusTag
                  tone={alert.status === 'resolved' ? 'emerald' : 'neutral'}
                  label={alert.status}
                />
                <StatusTag tone={deliveryBadge.tone} label={deliveryBadge.label} />
              </div>
              <span className="font-mono text-xs text-[#7A818F] dark:text-[#949BA8] tabular">
                {alert.isRead ? 'Read' : 'Unread'} · {new Date(alert.createdAt).toLocaleString()}
              </span>
            </div>

            <h3 className="mt-3 text-base font-bold capitalize text-[#111318] dark:text-[#F5F3EF]">
              {alert.alertType.replace(/_/g, ' ')}
            </h3>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                className={BTN_SECONDARY}
                onClick={() => setExpandedId(expanded ? null : alert.id)}
              >
                {expanded ? 'Hide details' : 'Inspect details'}
              </button>
              {!alert.isRead && (
                <button
                  type="button"
                  className={BTN_SECONDARY}
                  disabled={busyId === alert.id}
                  onClick={() => void markRead(alert.id)}
                >
                  Mark read
                </button>
              )}
              {alert.status !== 'resolved' && (
                <button
                  type="button"
                  className={BTN_PRIMARY}
                  disabled={busyId === alert.id}
                  onClick={() => void resolve(alert.id)}
                >
                  <Check className="h-4 w-4" /> I’m safe · Resolve
                </button>
              )}
              <button
                type="button"
                className={BTN_SECONDARY}
                disabled={busyId === alert.id}
                onClick={() => void remove(alert.id)}
              >
                <Trash2 className="h-3.5 w-3.5 text-[#D92D4B] dark:text-[#F04462]" /> Delete
              </button>
            </div>

            {expanded && (
              <div className="mt-4 space-y-2 rounded-xl border border-[#EFECE7] bg-[#FAF9F7] p-4 font-mono text-xs text-[#5C6270] dark:border-[#252A36] dark:bg-[#1C202B] dark:text-[#949BA8] tabular">
                <p className="break-all">Alert ID: {alert.id}</p>
                <p>
                  Coordinates:{' '}
                  {alert.lastLat && alert.lastLng
                    ? `${Number(alert.lastLat).toFixed(5)}, ${Number(alert.lastLng).toFixed(5)}`
                    : 'Not captured'}
                </p>
                <div className="space-y-1.5 border-t border-[#E8E3DC] pt-2.5 font-sans dark:border-[#252A36]">
                  <p className="font-semibold text-[#111318] dark:text-[#F5F3EF]">
                    Trusted Contact Delivery Status
                  </p>
                  {deliveries.length === 0 ? (
                    <p className="text-[#7A818F] dark:text-[#949BA8]">
                      No contact delivery attempts recorded yet.
                    </p>
                  ) : (
                    <ul className="space-y-1.5">
                      {deliveries.map((d) => (
                        <li
                          key={d.id}
                          className="rounded-lg border border-[#E8E3DC] bg-white px-3 py-2 dark:border-[#252A36] dark:bg-[#14171F]"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-[#111318] dark:text-[#F5F3EF]">
                              {d.contactName} · {d.channel.toUpperCase()} ({d.provider})
                            </span>
                            <span className="font-mono text-[11px] uppercase">
                              {d.status} · {d.attempts}/{d.maxAttempts} attempts
                            </span>
                          </div>
                          {d.providerMessageId && (
                            <p className="mt-0.5 break-all font-mono text-[11px] text-[#7A818F] dark:text-[#949BA8]">
                              Message ID: {d.providerMessageId}
                            </p>
                          )}
                          {d.failureReason && (
                            <p className="mt-0.5 text-[11px] text-[#D92D4B] dark:text-[#F04462]">
                              Failure: {d.failureReason}
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="flex flex-wrap gap-3 pt-1 font-sans">
                  {mapsUrl && (
                    <a href={mapsUrl} target="_blank" rel="noreferrer" className="font-semibold text-[#D92D4B] hover:underline dark:text-[#F04462]">
                      Open coordinates on map
                    </a>
                  )}
                  {alert.responseToken && (
                    <a
                      href={`/respond/${encodeURIComponent(alert.responseToken)}`}
                      className="font-semibold text-[#111318] hover:underline dark:text-[#F5F3EF]"
                    >
                      Open trusted contact view
                    </a>
                  )}
                </div>
              </div>
            )}
          </article>
        );
      })}
      {resource.error && (
        <p className="text-center text-xs text-[#D92D4B] dark:text-[#F04462]">{resource.error}</p>
      )}
      {resource.hasMore && (
        <div className="flex justify-center pt-1">
          <button
            type="button"
            className={BTN_SECONDARY}
            disabled={resource.loadingMore}
            onClick={() => void resource.loadMore()}
          >
            {resource.loadingMore ? 'Loading more…' : 'Load more alerts'}
          </button>
        </div>
      )}
    </section>
  );
}

/* ─────────────────────────── SAFETY TOOLS VIEW ─────────────────────────── */
function Tools({
  config,
  active,
  shareToken,
  setShareToken,
  enableShake,
  setFakeCall,
  setNotice,
}: {
  config: ClientConfig;
  active: Session | null;
  shareToken: string | null;
  setShareToken: (token: string) => void;
  enableShake: () => Promise<void>;
  setFakeCall: (v: boolean) => void;
  setNotice: (v: string) => void;
}) {
  const pqc = usePqcSession();
  const [evidence, setEvidence] = useState('');
  const [evidenceError, setEvidenceError] = useState<string | undefined>();
  const [callDelay, setCallDelay] = useState<number>(config.fakeCallDelays[0]?.value ?? 5);
  const [evidenceBusy, setEvidenceBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const recordingLimitRef = useRef<number | null>(null);
  const evidenceEntries = useCursorList<Evidence>('/evidence', 25);

  async function saveEvidence() {
    const err = validateEvidenceNote(evidence);
    if (err) {
      setEvidenceError(err);
      return;
    }
    setEvidenceError(undefined);
    setEvidenceBusy(true);
    try {
      const pqcEnvelope = await encryptWithPqc(evidence.trim());
      if (!pqcEnvelope) {
        const errMsg =
          'Quantum-encrypted handshake did not complete. Retry the ML-KEM handshake in the top cipher badge before saving this note.';
        setEvidenceError(errMsg);
        setNotice(errMsg);
        return;
      }
      const saved = await api<{ pqcVerified?: boolean; cipherMode?: string | null }>('/evidence', {
        method: 'POST',
        body: JSON.stringify({
          type: 'text',
          title: 'Safety note',
          pqcEnvelope,
          sessionId: active?.sessionId ?? null,
        }),
      });
      setEvidence('');
      await evidenceEntries.reload();
      setNotice(
        saved?.pqcVerified && saved?.cipherMode
          ? `Evidence note quantum encrypted with ${saved.cipherMode} and saved to vault.`
          : 'Evidence note saved to vault.'
      );
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setEvidenceBusy(false);
    }
  }

  async function exportEvidence() {
    if (evidenceEntries.data.length === 0) {
      setNotice('Save at least one evidence entry before exporting.');
      return;
    }
    const { jsPDF } = await import('jspdf');
    const pdf = new jsPDF();
    pdf.setFontSize(18);
    pdf.text('SafeRoam Encrypted Evidence Record', 16, 18);
    pdf.setFontSize(9);
    pdf.text(`Exported ${new Date().toLocaleString()}`, 16, 25);
    let y = 36;
    for (const entry of evidenceEntries.data) {
      const lines = pdf.splitTextToSize(
        `${entry.title ?? entry.type} — ${new Date(entry.createdAt).toLocaleString()}\n${
          entry.content ?? '[Media evidence stored securely]'
        }`,
        176
      );
      if (y + lines.length * 5 > 280) {
        pdf.addPage();
        y = 18;
      }
      pdf.text(lines, 16, y);
      y += lines.length * 5 + 8;
    }
    pdf.save(`saferoam-evidence-${new Date().toISOString().slice(0, 10)}.pdf`);
  }

  async function persistMedia(file: File, type: 'photo' | 'audio', title: string) {
    setEvidenceBusy(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const uploaded = await api<{ uploadToken: string }>('/evidence/upload', { method: 'POST', body: form });
      await api('/evidence', {
        method: 'POST',
        body: JSON.stringify({ type, title, sessionId: active?.sessionId ?? null, uploadToken: uploaded.uploadToken }),
      });
      await evidenceEntries.reload();
      setNotice(`Encrypted ${type} evidence stored.`);
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setEvidenceBusy(false);
    }
  }

  async function downloadEvidenceFile(entry: Evidence) {
    setEvidenceBusy(true);
    try {
      const grant = await api<{
        downloadUrl: string;
        originalFilename: string;
        expiresAt: string;
      }>(`/evidence/${encodeURIComponent(entry.id)}/download-grant`, { method: 'POST' });
      const anchor = document.createElement('a');
      anchor.href = grant.downloadUrl;
      anchor.download = grant.originalFilename || `${entry.type}-${entry.id}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setNotice(`Downloading encrypted ${entry.type} evidence (link expires in 60s).`);
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setEvidenceBusy(false);
    }
  }

  async function startAudio() {
    if (!navigator.mediaDevices?.getUserMedia || !('MediaRecorder' in window)) {
      setNotice('Audio recording is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordingStreamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '';
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onstop = () => {
        recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
        recordingStreamRef.current = null;
        setRecording(false);
        if (recordingLimitRef.current) clearTimeout(recordingLimitRef.current);
        if (chunks.length > 0) {
          const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
          void persistMedia(new File([blob], `saferoam-audio-${Date.now()}.webm`, { type: blob.type }), 'audio', 'Audio evidence');
        }
      };
      recorderRef.current = recorder;
      recorder.start(1_000);
      setRecording(true);
      recordingLimitRef.current = window.setTimeout(() => recorder.state === 'recording' && recorder.stop(), 120_000);
      setNotice('Foreground audio recording started (max 2 minutes).');
    } catch (reason) {
      setNotice(message(reason));
    }
  }

  function stopAudio() {
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
  }

  function scheduleCall() {
    setNotice(`Incoming fake call scheduled in ${callDelay} seconds.`);
    setTimeout(() => setFakeCall(true), callDelay * 1_000);
  }

  async function shareJourney() {
    if (!active) return;
    try {
      let token = shareToken;
      if (!token) {
        const created = await api<{ shareToken: string }>(`/sessions/${active.sessionId}/tracking-token`, { method: 'POST' });
        token = created.shareToken;
        setShareToken(token);
      }
      const shareUrl = `${location.origin}/track/${token}`;
      if (navigator.share) {
        await navigator.share({ title: 'SafeRoam Live Journey', text: 'Follow my active SafeRoam journey.', url: shareUrl });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(shareUrl);
        setNotice('Live one-session tracking link copied to clipboard.');
      } else {
        setNotice(`Live journey link: ${shareUrl}`);
      }
    } catch (reason) {
      if ((reason as DOMException)?.name !== 'AbortError') setNotice(message(reason));
    }
  }

  return (
    <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
      {/* Shake SOS */}
      <article className="flex flex-col justify-between gap-4 rounded-3xl border border-[#E8E3DC] bg-white p-5 sm:p-6 dark:border-[#252A36] dark:bg-[#14171F]">
        <div className="space-y-2">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#FFF1F2] text-[#D92D4B] dark:bg-[#F04462]/15 dark:text-[#F04462]">
            <ShieldAlert className="h-5 w-5" />
          </span>
          <h3 className="text-base font-extrabold text-[#111318] dark:text-[#F5F3EF]">Shake SOS Gesture</h3>
          <p className="text-xs leading-relaxed text-[#5C6270] dark:text-[#949BA8]">
            Three firm shakes in 1.5 seconds triggers a 2-second cancellable SOS countdown.
          </p>
        </div>
        <button type="button" className={BTN_SECONDARY} onClick={() => void enableShake()}>
          Arm shake sensor
        </button>
      </article>

      {/* Fake Call */}
      <article className="flex flex-col justify-between gap-4 rounded-3xl border border-[#E8E3DC] bg-white p-5 sm:p-6 dark:border-[#252A36] dark:bg-[#14171F]">
        <div className="space-y-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#ECFDF5] text-[#0F9D68] dark:bg-[#22C58B]/15 dark:text-[#22C58B]">
            <PhoneCall className="h-5 w-5" />
          </span>
          <h3 className="text-base font-extrabold text-[#111318] dark:text-[#F5F3EF]">Discreet Fake Call</h3>
          <p className="text-xs leading-relaxed text-[#5C6270] dark:text-[#949BA8]">
            Simulate a realistic incoming phone call locally on this device to step away calmly.
          </p>
          <select
            className={INPUT_CLASS}
            value={callDelay}
            onChange={(e) => setCallDelay(Number(e.target.value))}
          >
            {config.fakeCallDelays.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
        <button type="button" className={BTN_PRIMARY} onClick={scheduleCall}>
          Trigger fake call
        </button>
      </article>

      {/* Live Share */}
      <article className="flex flex-col justify-between gap-4 rounded-3xl border border-[#E8E3DC] bg-white p-5 sm:p-6 dark:border-[#252A36] dark:bg-[#14171F]">
        <div className="space-y-2">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#F3F0EC] text-[#111318] dark:bg-[#1C202B] dark:text-[#F5F3EF]">
            <Share2 className="h-5 w-5" />
          </span>
          <h3 className="text-base font-extrabold text-[#111318] dark:text-[#F5F3EF]">One-Session Live Link</h3>
          <p className="text-xs leading-relaxed text-[#5C6270] dark:text-[#949BA8]">
            {active
              ? 'Share a read-only link that expires the moment you end your journey.'
              : 'Start a monitored journey from Home to generate a live link.'}
          </p>
        </div>
        <button type="button" className={BTN_SECONDARY} disabled={!active} onClick={() => void shareJourney()}>
          {typeof navigator.share === 'function' ? 'Share live link' : 'Copy live link'}
        </button>
      </article>

      {/* Encrypted Vault (Full-width span) */}
      <article className="space-y-4 rounded-3xl border border-[#E8E3DC] bg-white p-5 sm:p-6 dark:border-[#252A36] dark:bg-[#14171F] md:col-span-2 lg:col-span-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-[#111318] dark:text-[#F5F3EF]">Evidence Vault</h3>
            <p className="text-xs text-[#5C6270] dark:text-[#949BA8]">
              {pqc.status === 'active' && pqc.keyId ? (
                <>
                  Quantum encrypted with{' '}
                  <span className="font-mono font-semibold text-[#047857] dark:text-[#6EE7B7]">
                    {pqc.cipherLabel}
                  </span>{' '}
                  after verified ML-KEM handshake.
                </>
              ) : (
                <>
                  Encryption status:{' '}
                  <span className="font-mono font-semibold text-[#B45309] dark:text-[#FDE68A]">
                    {pqc.cipherLabel}
                  </span>
                  . Notes refuse to downgrade silently if ML-KEM handshake has not succeeded.
                </>
              )}
            </p>
          </div>
          <span className="font-mono text-xs font-semibold text-[#5C6270] dark:text-[#949BA8] tabular">
            {evidenceEntries.data.length} stored
          </span>
        </div>

        <div>
          <textarea
            rows={3}
            value={evidence}
            aria-invalid={Boolean(evidenceError)}
            onChange={(e) => {
              setEvidence(e.target.value);
              if (evidenceError) setEvidenceError(undefined);
            }}
            placeholder="Record vehicle numbers, locations, timestamps, or details you may need later…"
            className={inputClass(evidenceError)}
          />
          <FieldError message={evidenceError} />
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button type="button" className={BTN_PRIMARY} disabled={evidenceBusy} onClick={() => void saveEvidence()}>
            <Lock className="h-4 w-4" /> Save encrypted note
          </button>
          <label className={`${BTN_SECONDARY} cursor-pointer`}>
            <Camera className="h-3.5 w-3.5" /> Add photo
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture="environment"
              className="hidden"
              disabled={evidenceBusy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void persistMedia(file, 'photo', 'Safety photo');
                e.target.value = '';
              }}
            />
          </label>
          <button
            type="button"
            className={recording ? BTN_BRAND : BTN_SECONDARY}
            disabled={evidenceBusy}
            onClick={recording ? stopAudio : () => void startAudio()}
          >
            <Mic className="h-3.5 w-3.5" /> {recording ? 'Stop recording' : 'Record audio'}
          </button>
          <button type="button" className={BTN_SECONDARY} onClick={() => void exportEvidence()}>
            <FileText className="h-3.5 w-3.5" /> Export PDF
          </button>
        </div>

        {evidenceEntries.data.length > 0 && (
          <div className="space-y-2 border-t border-[#EFECE7] pt-4 dark:border-[#252A36]">
            <p className="text-[11px] font-bold tracking-wider uppercase text-[#7A818F] dark:text-[#949BA8]">
              Recent vault entries
            </p>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {evidenceEntries.data.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-2xl border border-[#EFECE7] bg-[#FAF9F7] p-3.5 dark:border-[#252A36] dark:bg-[#1C202B]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-bold text-[#111318] dark:text-[#F5F3EF]">
                      {entry.title ?? entry.type}
                    </span>
                    <span
                      className={`shrink-0 font-mono text-[10px] font-semibold ${
                        entry.pqcVerified && entry.cipherMode
                          ? 'text-[#047857] dark:text-[#6EE7B7]'
                          : 'text-[#7A818F] dark:text-[#949BA8]'
                      }`}
                    >
                      {entry.pqcVerified && entry.cipherMode
                        ? `Quantum encrypted · ${entry.cipherMode}`
                        : 'Standard at-rest'}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-[#5C6270] dark:text-[#949BA8]">
                    {entry.content ??
                      (entry.originalFilename
                        ? `${entry.originalFilename}${entry.fileSizeBytes ? ` (${Math.max(1, Math.round(entry.fileSizeBytes / 1024))} KB)` : ''}`
                        : '[Encrypted media attachment stored]')}
                  </p>
                  {entry.sha256Checksum && (
                    <p className="mt-1 truncate font-mono text-[10px] text-[#7A818F] dark:text-[#949BA8]">
                      SHA-256: {entry.sha256Checksum.slice(0, 16)}…
                    </p>
                  )}
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <p className="font-mono text-[10px] text-[#7A818F] dark:text-[#949BA8] tabular">
                      {new Date(entry.createdAt).toLocaleString()}
                    </p>
                    {(entry.hasFile || entry.type === 'photo' || entry.type === 'audio') && (
                      <button
                        type="button"
                        disabled={evidenceBusy}
                        onClick={() => void downloadEvidenceFile(entry)}
                        className="rounded-lg border border-[#DDD9D0] px-2 py-0.5 text-[11px] font-semibold text-[#111318] transition hover:bg-[#EFECE7] disabled:opacity-50 dark:border-[#323847] dark:text-[#F5F3EF] dark:hover:bg-[#252A36]"
                      >
                        Download
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
            {evidenceEntries.error && (
              <p className="text-center text-xs text-[#D92D4B] dark:text-[#F04462]">{evidenceEntries.error}</p>
            )}
            {evidenceEntries.hasMore && (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  className={BTN_SECONDARY}
                  disabled={evidenceEntries.loadingMore}
                  onClick={() => void evidenceEntries.loadMore()}
                >
                  {evidenceEntries.loadingMore ? 'Loading more…' : 'Load more evidence'}
                </button>
              </div>
            )}
          </div>
        )}
      </article>
    </div>
  );
}

/* ─────────────────────────── SETTINGS VIEW ─────────────────────────── */
function Settings({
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
    const { enablePushNotifications } = await import('./lib/push');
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
    const { disablePushNotifications } = await import('./lib/push');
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
  );
}

/* ─────────────────────────── PUBLIC TRACKING & RESPONSE ─────────────────────────── */
function PublicTracking({ token, config }: { token: string; config: ClientConfig }) {
  const [tracking, setTracking] = useState<TrackingPage | null>(null);
  const [live, setLive] = useState<LiveLocation | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setTracking(await api<TrackingPage>(`/sessions/track/${encodeURIComponent(token)}`));
      setError('');
    } catch (reason) {
      setError(message(reason));
    }
  }, [token]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 15_000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    let stop: () => void = () => {};
    void import('./lib/tracking')
      .then(({ connectLiveTracking }) => connectLiveTracking(token, setLive))
      .then((cleanup) => {
        stop = cleanup;
      })
      .catch(() => undefined);
    return () => stop();
  }, [token]);

  if (error) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-[#FAF9F7] p-6 dark:bg-[#0D0F14]">
        <div className="w-full max-w-md rounded-3xl border border-[#E8E3DC] bg-white p-8 text-center dark:border-[#252A36] dark:bg-[#14171F]">
          <BrandMark size="lg" />
          <h2 className="mt-4 text-xl font-extrabold text-[#111318] dark:text-[#F5F3EF]">Journey link unavailable</h2>
          <p className="mt-2 text-sm text-[#D92D4B] dark:text-[#FDA4AF]">{error}</p>
          <p className="mt-2 text-xs text-[#5C6270] dark:text-[#949BA8]">
            Links expire automatically the moment a journey ends.
          </p>
        </div>
      </main>
    );
  }
  if (!tracking) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-[#FAF9F7] dark:bg-[#0D0F14]">
        <BrandMark size="lg" />
        <p className="text-sm text-[#5C6270] dark:text-[#949BA8]">Opening live journey…</p>
      </div>
    );
  }
  const lat = live?.lat ?? tracking.lastLat;
  const lng = live?.lng ?? tracking.lastLng;
  const mapsUrl = lat && lng ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}` : null;

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[#FAF9F7] p-4 sm:p-6 dark:bg-[#0D0F14]">
      <section className="w-full max-w-lg space-y-6 rounded-3xl border border-[#E8E3DC] bg-white p-6 shadow-sm sm:p-8 dark:border-[#252A36] dark:bg-[#14171F]">
        <div className="flex items-center justify-between">
          <BrandMark size="md" />
          <div className="flex items-center gap-2">
            <StatusTag tone={tracking.hasAlert ? 'crimson' : 'emerald'} label={tracking.status} />
            <ThemeToggle compact />
          </div>
        </div>
        <div>
          <h1 className="text-2xl font-extrabold text-[#111318] dark:text-[#F5F3EF]">
            {tracking.userName} is sharing a journey
          </h1>
          <p className="mt-1 text-sm text-[#5C6270] dark:text-[#949BA8]">
            Destination: {tracking.destAddress ?? 'Not specified'}
          </p>
        </div>
        <dl className="divide-y divide-[#EFECE7] rounded-2xl border border-[#EFECE7] bg-[#FAF9F7] px-4 text-sm dark:divide-[#252A36] dark:border-[#252A36] dark:bg-[#1C202B]">
          <div className="flex flex-wrap justify-between gap-2 py-3">
            <dt className="text-[#5C6270] dark:text-[#949BA8]">Last update</dt>
            <dd className="font-mono text-xs font-semibold text-[#111318] dark:text-[#F5F3EF] tabular">
              {live?.pingedAt ?? tracking.lastPingAt
                ? new Date(live?.pingedAt ?? tracking.lastPingAt!).toLocaleString()
                : 'Waiting…'}
            </dd>
          </div>
          <div className="flex flex-wrap justify-between gap-2 py-3">
            <dt className="text-[#5C6270] dark:text-[#949BA8]">Coordinates</dt>
            <dd className="font-mono text-xs font-semibold text-[#111318] dark:text-[#F5F3EF] tabular">
              {lat && lng ? `${Number(lat).toFixed(5)}, ${Number(lng).toFixed(5)}` : 'Acquiring…'}
            </dd>
          </div>
        </dl>
        <div className="flex flex-wrap gap-3">
          {mapsUrl && (
            <a href={mapsUrl} target="_blank" rel="noreferrer" className={`${BTN_PRIMARY} flex-1`}>
              Open on map
            </a>
          )}
          <a href={`tel:${config.market.emergencyNumber}`} className={BTN_BRAND}>
            Call {config.market.emergencyNumber}
          </a>
        </div>
      </section>
    </main>
  );
}

function ContactResponse({ token, config }: { token: string; config: ClientConfig }) {
  const [alert, setAlert] = useState<EmergencyPage | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    void api<EmergencyPage>(`/alerts/emergency/${encodeURIComponent(token)}`)
      .then(setAlert)
      .catch((reason) => setError(message(reason)));
  }, [token]);

  async function acknowledge(outcome: 'acknowledged' | 'called_emergency' = 'acknowledged') {
    try {
      await api(`/alerts/emergency/${encodeURIComponent(token)}/acknowledge`, {
        method: 'POST',
        body: JSON.stringify({ outcome }),
      });
      setDone(true);
    } catch (reason) {
      setError(message(reason));
    }
  }

  if (error) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-[#FAF9F7] p-6 dark:bg-[#0D0F14]">
        <div className="w-full max-w-md rounded-3xl border border-[#E8E3DC] bg-white p-8 text-center dark:border-[#252A36] dark:bg-[#14171F]">
          <BrandMark size="lg" />
          <h2 className="mt-4 text-xl font-extrabold text-[#111318] dark:text-[#F5F3EF]">Response link unavailable</h2>
          <p className="mt-2 text-sm text-[#D92D4B] dark:text-[#FDA4AF]">{error}</p>
        </div>
      </main>
    );
  }
  if (!alert) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-[#FAF9F7] dark:bg-[#0D0F14]">
        <BrandMark size="lg" />
        <p className="text-sm text-[#5C6270] dark:text-[#949BA8]">Verifying secure response link…</p>
      </div>
    );
  }
  const mapsUrl =
    alert.lastLat && alert.lastLng
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${alert.lastLat},${alert.lastLng}`)}`
      : null;

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[#FAF9F7] p-4 sm:p-6 dark:bg-[#0D0F14]">
      <section className="w-full max-w-lg space-y-6 rounded-3xl border border-[#FECDD3] bg-white p-6 shadow-lg sm:p-8 dark:border-[#F04462]/40 dark:bg-[#14171F]">
        <div className="flex items-center justify-between">
          <BrandMark size="md" />
          <div className="flex items-center gap-2">
            <StatusTag tone="crimson" label={alert.severity} />
            <ThemeToggle compact />
          </div>
        </div>
        <div>
          <p className="text-xs font-bold tracking-[0.16em] uppercase text-[#D92D4B] dark:text-[#F04462]">
            Trusted Contact Alert
          </p>
          <h1 className="mt-1 text-2xl font-extrabold text-[#111318] dark:text-[#F5F3EF]">
            {alert.userName} may need you.
          </h1>
          <p className="mt-1 text-sm text-[#5C6270] dark:text-[#949BA8]">
            {alert.alertType.replace(/_/g, ' ')} · triggered{' '}
            <span className="font-mono tabular">{new Date(alert.triggeredAt).toLocaleString()}</span>
          </p>
        </div>
        {mapsUrl && (
          <a href={mapsUrl} target="_blank" rel="noreferrer" className={`${BTN_SECONDARY} w-full`}>
            <ExternalLink className="h-4 w-4" /> Open last known coordinates
          </a>
        )}
        {done ? (
          <div className="rounded-2xl border border-[#A7F3D0] bg-[#ECFDF5] p-4 text-sm font-semibold text-[#065F46] dark:border-[#22C58B]/30 dark:bg-[#22C58B]/12 dark:text-[#6EE7B7]">
            Response recorded. Further automated escalation levels have been paused.
          </div>
        ) : (
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <button type="button" className={`${BTN_PRIMARY} flex-1`} onClick={() => void acknowledge()}>
              I’m responding
            </button>
            <button type="button" className={BTN_BRAND} onClick={() => void acknowledge('called_emergency')}>
              I called {config.market.emergencyNumber}
            </button>
          </div>
        )}
      </section>
    </main>
  );
}
