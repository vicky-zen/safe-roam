import type { ReactNode } from 'react';
import {
  BellRing,
  Bike,
  Car,
  CircleAlert,
  CircleCheck,
  Clock,
  Footprints,
  House,
  Inbox,
  Map,
  Route,
  TrainFront,
  Users,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import type { View } from '../types/app';
import { Skeleton, type SkeletonVariant } from '../components/ui/Skeleton';
import saferoamLogo from '../assets/safe-roam.svg';
import illError from '../assets/ill-error.svg';
import illOffline from '../assets/ill-offline.svg';

export const NAV_ITEMS: Array<{ id: View; label: string; shortLabel?: string; icon: LucideIcon }> = [
  { id: 'home', label: 'Home', icon: House },
  { id: 'journeys', label: 'Journeys', icon: Route },
  { id: 'contacts', label: 'Trusted Contacts', shortLabel: 'Contacts', icon: Users },
  { id: 'checkins', label: 'Check-ins', icon: CircleCheck },
  { id: 'zones', label: 'Community', icon: Map },
  { id: 'alerts', label: 'Alerts', icon: BellRing },
  { id: 'tools', label: 'Safety Tools', icon: Wrench },
];

export const VIEW_META: Record<View, { eyebrow: string; title: string; description: string }> = {
  home: {
    eyebrow: 'Personal Safety',
    title: 'Home',
    description: 'Start, monitor, and share a protected journey clearly and calmly.',
  },
  journeys: {
    eyebrow: 'Travel Archive',
    title: 'Journeys',
    description: 'Completed monitored trips saved to your account.',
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
    eyebrow: 'Community Map',
    title: 'Community',
    description: 'Anonymous peer-verified safety notices around your routes.',
  },
  alerts: {
    eyebrow: 'Safety Activity',
    title: 'Alerts',
    description: 'Inspect, acknowledge, or resolve recorded safety events.',
  },
  tools: {
    eyebrow: 'Safety Toolkit',
    title: 'Safety Tools',
    description: 'Evidence vault, fake call exit, shake SOS, and live share link.',
  },
  settings: {
    eyebrow: 'Account Security',
    title: 'Settings',
    description: 'Manage account security, password, and device alerts.',
  },
};

export const TRANSPORT_ICONS: Record<string, LucideIcon> = {
  walk: Footprints,
  car: Car,
  bike: Bike,
  transit: TrainFront,
};

export const INPUT_CLASS =
  'min-h-[48px] w-full rounded-[10px] border-[1.5px] border-sr-border-control bg-sr-surface px-3.5 py-2.5 text-base text-sr-ink placeholder:text-sr-ink-muted transition-colors focus:border-sr-brand-text focus:outline-none';
export const INPUT_ERROR_CLASS =
  'min-h-[48px] w-full rounded-[10px] border-[1.5px] border-sr-emergency-ring bg-sr-emergency-soft px-3.5 py-2.5 text-base text-sr-ink placeholder:text-sr-ink-muted transition-colors focus:border-sr-emergency-ring focus:outline-none';
export const LABEL_CLASS = 'block space-y-1.5 text-sm font-bold text-sr-ink';

export function inputClass(hasError?: string, extra = ''): string {
  return `${hasError ? INPUT_ERROR_CLASS : INPUT_CLASS}${extra ? ` ${extra}` : ''}`;
}

export function FieldError({ message: errorMessage }: { message?: string }) {
  if (!errorMessage || !errorMessage.trim()) return null;
  return (
    <p role="alert" className="mt-1 flex items-center gap-1.5 text-xs font-bold text-sr-emergency-text">
      <CircleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{errorMessage}</span>
    </p>
  );
}

/* Primary everyday action — black in light mode, off-white in dark mode */
export const BTN_PRIMARY =
  'sr-press inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[10px] bg-sr-brand px-4 py-2.5 text-sm font-bold text-sr-brand-ink transition-[background-color,transform] hover:bg-sr-brand-hover disabled:cursor-not-allowed disabled:opacity-55';

/* Brand alias kept for existing consumers — maps to neutral primary action */
export const BTN_BRAND = BTN_PRIMARY;

/* Emergency button — SOLID #D92D4B reserved for SOS and Call 112 ONLY. Zero transition/animation delay. */
export const BTN_EMERGENCY =
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[10px] border-2 border-sr-emergency-ring ring-2 ring-inset ring-white dark:ring-0 bg-sr-emergency px-4 py-2.5 text-sm font-bold text-sr-emergency-ink hover:bg-sr-emergency-hover disabled:cursor-not-allowed disabled:opacity-55';

export const BTN_SECONDARY =
  'sr-press inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[10px] border-[1.5px] border-sr-border-control bg-sr-surface px-3.5 py-2 text-sm font-bold text-sr-ink transition-[background-color,border-color,transform] hover:bg-sr-inset disabled:cursor-not-allowed disabled:opacity-50';

export function message(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.';
}

export function BrandMark({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  const dims = size === 'sm' ? 'h-9 w-9 rounded-[10px] p-1.5' : size === 'lg' ? 'h-12 w-12 rounded-xl p-2' : 'h-10 w-10 rounded-[10px] p-1.5';
  const px = size === 'sm' ? 24 : size === 'lg' ? 32 : 28;
  return (
    <span className={`inline-flex shrink-0 items-center justify-center border border-sr-border-card bg-sr-surface ${dims}`}>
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

/* StatusTag ALWAYS pairs an icon with visible text — never color alone, minimum 12px */
export function StatusTag({ tone, label }: { tone: 'emerald' | 'crimson' | 'amber' | 'neutral'; label: string }) {
  const config = {
    emerald: {
      cls: 'bg-sr-success-soft text-sr-success-soft-ink border-sr-success',
      Icon: CircleCheck,
    },
    crimson: {
      cls: 'bg-sr-emergency-soft text-sr-emergency-soft-ink border-sr-emergency-ring',
      Icon: CircleAlert,
    },
    amber: {
      cls: 'bg-sr-warning-soft text-sr-warning-soft-ink border-sr-warning',
      Icon: Clock,
    },
    neutral: {
      cls: 'bg-sr-inset text-sr-ink-secondary border-sr-border-control',
      Icon: Inbox,
    },
  }[tone];
  const Icon = config.Icon;
  return (
    <span className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold leading-snug capitalize ${config.cls}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
    </span>
  );
}

export function ResourceState({
  kind,
  title,
  detail,
  illustrationSrc,
  skeletonVariant = 'list',
  onRetry,
  action,
}: {
  kind: 'loading' | 'empty' | 'error' | 'offline';
  title: string;
  detail: string;
  illustrationSrc?: string;
  skeletonVariant?: SkeletonVariant;
  onRetry?: () => void;
  action?: ReactNode;
}) {
  if (kind === 'loading') {
    return (
      <div className="space-y-3" aria-busy="true">
        <Skeleton label={title} variant={skeletonVariant} rows={3} />
        <p className="sr-only">{detail}</p>
      </div>
    );
  }

  const resolvedIllustration =
    illustrationSrc ?? (kind === 'offline' ? illOffline : kind === 'error' ? illError : undefined);

  return (
    <div
      className="flex flex-col items-center justify-center rounded-[14px] border border-sr-border-card bg-sr-surface px-6 py-12 text-center"
      role={kind === 'error' || kind === 'offline' ? 'alert' : 'status'}
      aria-live="polite"
    >
      {resolvedIllustration ? (
        <img
          src={resolvedIllustration}
          alt=""
          width={144}
          height={108}
          decoding="async"
          className="mb-4 h-[108px] w-[144px] object-contain"
        />
      ) : (
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-sr-border-control bg-sr-inset text-sr-ink">
          <Inbox className="h-5 w-5" aria-hidden="true" />
        </div>
      )}
      <h3 className="text-base font-bold text-sr-ink [overflow-wrap:anywhere]">{title}</h3>
      <p className="mt-1 max-w-sm text-sm text-sr-ink-muted [overflow-wrap:anywhere]">{detail}</p>
      {((kind === 'error' || kind === 'offline') && onRetry) || action ? (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          {(kind === 'error' || kind === 'offline') && onRetry && (
            <button type="button" className={BTN_SECONDARY} onClick={onRetry}>
              Try again
            </button>
          )}
          {action}
        </div>
      ) : null}
    </div>
  );
}
