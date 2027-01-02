import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

export interface ListRowProps {
  icon?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  trailing?: ReactNode;
  chevron?: boolean;
  onClick?: () => void;
  href?: string;
  disabled?: boolean;
  grouped?: boolean;
  ariaLabel?: string;
  className?: string;
}

export function ListRow({
  icon,
  title,
  subtitle,
  trailing,
  chevron = false,
  onClick,
  href,
  disabled = false,
  grouped = false,
  ariaLabel,
  className = '',
}: ListRowProps) {
  const isInteractive = Boolean(onClick || href);
  const baseLayout =
    'flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-3 text-left';

  const containerStyle = isInteractive
    ? grouped
      ? 'bg-transparent transition-colors hover:bg-sr-inset focus-visible:z-10 disabled:cursor-not-allowed disabled:opacity-50'
      : 'sr-press rounded-[12px] border-[1.5px] border-sr-border-control bg-sr-surface transition-[background-color,border-color,transform] hover:bg-sr-inset disabled:cursor-not-allowed disabled:opacity-50'
    : grouped
      ? 'bg-transparent'
      : 'rounded-[12px] border border-sr-border-card bg-sr-surface';

  const inner = (
    <>
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {icon && (
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-sr-border-subtle bg-sr-inset text-sr-ink-secondary"
            aria-hidden="true"
          >
            {icon}
          </span>
        )}
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="text-sm font-bold text-sr-ink [overflow-wrap:anywhere]">{title}</div>
          {subtitle && (
            <div className="text-xs leading-relaxed text-sr-ink-muted [overflow-wrap:anywhere]">
              {subtitle}
            </div>
          )}
        </div>
      </div>
      {(trailing || chevron) && (
        <div className="flex shrink-0 items-center gap-2">
          {trailing}
          {chevron && (
            <ChevronRight className="h-4 w-4 shrink-0 text-sr-ink-muted" aria-hidden="true" />
          )}
        </div>
      )}
    </>
  );

  if (href) {
    return (
      <a
        href={href}
        aria-label={ariaLabel}
        aria-disabled={disabled || undefined}
        className={`${baseLayout} ${containerStyle} ${className}`}
      >
        {inner}
      </a>
    );
  }

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label={ariaLabel}
        className={`${baseLayout} ${containerStyle} ${className}`}
      >
        {inner}
      </button>
    );
  }

  return <div className={`${baseLayout} ${containerStyle} ${className}`}>{inner}</div>;
}
