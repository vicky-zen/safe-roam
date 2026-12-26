import {
  BellRing,
  Bike,
  Car,
  CircleAlert,
  CircleCheck,
  Footprints,
  House,
  Inbox,
  LoaderCircle,
  Map,
  Route,
  TrainFront,
  Users,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import type { View } from '../types/app';
import saferoamLogo from '../assets/safe-roam.svg';

export const NAV_ITEMS: Array<{ id: View; label: string; icon: LucideIcon }> = [
  { id: 'home', label: 'Home', icon: House },
  { id: 'journeys', label: 'Journeys', icon: Route },
  { id: 'contacts', label: 'Trusted Circle', icon: Users },
  { id: 'checkins', label: 'Check-ins', icon: CircleCheck },
  { id: 'zones', label: 'Community', icon: Map },
  { id: 'alerts', label: 'Alerts', icon: BellRing },
  { id: 'tools', label: 'Safety Tools', icon: Wrench },
];

export const VIEW_META: Record<View, { eyebrow: string; title: string; description: string }> = {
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

export const TRANSPORT_ICONS: Record<string, LucideIcon> = {
  walk: Footprints,
  car: Car,
  bike: Bike,
  transit: TrainFront,
};

export const INPUT_CLASS =
  'w-full rounded-xl border border-[#E4DFD7] bg-white px-3.5 py-2.5 text-base text-[#111318] placeholder:text-[#8E94A0] transition-colors focus:border-[#111318] focus:outline-none focus:ring-2 focus:ring-[#111318]/10 sm:text-sm dark:border-[#252A36] dark:bg-[#14171F] dark:text-[#F5F3EF] dark:placeholder:text-[#7E8594] dark:focus:border-[#F5F3EF] dark:focus:ring-white/10';
export const INPUT_ERROR_CLASS =
  'w-full rounded-xl border border-[#D92D4B] bg-[#FFF9FA] px-3.5 py-2.5 text-base text-[#111318] placeholder:text-[#8E94A0] transition-colors focus:border-[#D92D4B] focus:outline-none focus:ring-2 focus:ring-[#D92D4B]/15 sm:text-sm dark:border-[#F04462] dark:bg-[#23141A] dark:text-[#F5F3EF] dark:placeholder:text-[#7E8594] dark:focus:border-[#F04462] dark:focus:ring-[#F04462]/20';
export const LABEL_CLASS = 'block space-y-1.5 text-xs font-semibold tracking-wide text-[#4C5260] dark:text-[#C6C1B8]';

export function inputClass(hasError?: string, extra = ''): string {
  return `${hasError ? INPUT_ERROR_CLASS : INPUT_CLASS}${extra ? ` ${extra}` : ''}`;
}

export function FieldError({ message: errorMessage }: { message?: string }) {
  if (!errorMessage) return null;
  return (
    <p role="alert" className="mt-1 flex items-center gap-1.5 text-[11px] font-medium text-[#BE123C] dark:text-[#FDA4AF]">
      <CircleAlert className="h-3.5 w-3.5 shrink-0 text-[#D92D4B] dark:text-[#F04462]" />
      <span>{errorMessage}</span>
    </p>
  );
}

export const BTN_PRIMARY =
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#111318] px-4 py-2.5 text-sm font-semibold text-white transition-all hover:bg-[#232733] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#F5F3EF] dark:text-[#111318] dark:hover:bg-[#E5E2DC]';
export const BTN_BRAND =
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#D92D4B] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-all hover:bg-[#B8203B] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#F04462] dark:hover:bg-[#D92D4B]';
export const BTN_SECONDARY =
  'inline-flex min-h-[42px] sm:min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-[#E4DFD7] bg-white px-3.5 py-2 text-xs font-semibold text-[#111318] transition-colors hover:bg-[#F5F2EE] disabled:cursor-not-allowed disabled:opacity-40 dark:border-[#252A36] dark:bg-[#14171F] dark:text-[#F5F3EF] dark:hover:bg-[#1C202B]';

export function message(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.';
}

export function BrandMark({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  const dims = size === 'sm' ? 'h-9 w-9 rounded-xl p-1.5' : size === 'lg' ? 'h-12 w-12 rounded-2xl p-2' : 'h-10 w-10 rounded-xl p-1.5';
  const px = size === 'sm' ? 24 : size === 'lg' ? 32 : 28;
  return (
    <span className={`inline-flex shrink-0 items-center justify-center border border-[#EAE4DC] bg-[#FFFAF8] shadow-xs dark:border-[#252A36] dark:bg-[#1C202B] ${dims}`}>
      <img
        src={saferoamLogo}
        alt="SafeRoam"
        width={px}
        height={px}
        decoding="async"
        className="h-full w-full object-contain"
      />
    </span>
  );
}

export function StatusTag({ tone, label }: { tone: 'emerald' | 'crimson' | 'amber' | 'neutral'; label: string }) {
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

export function ResourceState({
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
