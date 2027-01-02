import type { ReactNode } from 'react';

export interface SectionHeaderProps {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: ReactNode;
  as?: 'h2' | 'h3';
  id?: string;
  className?: string;
}

export function SectionHeader({
  eyebrow,
  title,
  description,
  action,
  as: Heading = 'h2',
  id,
  className = '',
}: SectionHeaderProps) {
  return (
    <div className={`flex flex-wrap items-end justify-between gap-3 ${className}`}>
      <div className="min-w-0 flex-1 space-y-1">
        {eyebrow && (
          <p className="text-caption-1 font-bold uppercase tracking-wider text-sr-brand-text [overflow-wrap:anywhere]">
            {eyebrow}
          </p>
        )}
        <Heading id={id} className="text-title-3 text-sr-ink [overflow-wrap:anywhere]">
          {title}
        </Heading>
        {description && (
          <p className="text-subhead text-sr-ink-muted [overflow-wrap:anywhere]">
            {description}
          </p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
