import type { HTMLAttributes, ReactNode } from 'react';

export type CardVariant = 'default' | 'inset' | 'emergency' | 'success' | 'warning';
export type CardPadding = 'none' | 'sm' | 'md' | 'lg';

export interface CardProps extends HTMLAttributes<HTMLElement> {
  variant?: CardVariant;
  padding?: CardPadding;
  as?: 'div' | 'section' | 'article';
  children: ReactNode;
}

const VARIANT_CLASSES: Record<CardVariant, string> = {
  default: 'border border-sr-border-card bg-sr-surface text-sr-ink',
  inset: 'border border-sr-border-subtle bg-sr-inset text-sr-ink',
  emergency: 'border-2 border-sr-emergency-ring bg-sr-emergency-soft text-sr-emergency-soft-ink',
  success: 'border border-sr-success bg-sr-success-soft text-sr-success-soft-ink',
  warning: 'border border-sr-warning bg-sr-warning-soft text-sr-warning-soft-ink',
};

const PADDING_CLASSES: Record<CardPadding, string> = {
  none: '',
  sm: 'p-4',
  md: 'p-5',
  lg: 'p-6',
};

export function Card({
  variant = 'default',
  padding = 'md',
  as: Component = 'div',
  className = '',
  children,
  ...rest
}: CardProps) {
  return (
    <Component
      className={`rounded-[14px] ${VARIANT_CLASSES[variant]} ${PADDING_CLASSES[padding]} ${className}`}
      {...rest}
    >
      {children}
    </Component>
  );
}
