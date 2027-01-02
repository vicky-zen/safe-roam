import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructiveText';
export type ButtonSize = 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: ReactNode;
  fullWidth?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-sr-brand text-sr-brand-ink hover:bg-sr-brand-hover disabled:opacity-55',
  secondary:
    'border-[1.5px] border-sr-border-control bg-sr-surface text-sr-ink hover:bg-sr-inset disabled:opacity-50',
  ghost:
    'border border-transparent bg-transparent text-sr-ink-secondary hover:bg-sr-inset hover:text-sr-ink disabled:opacity-50',
  destructiveText:
    'border-[1.5px] border-sr-border-control bg-sr-surface text-sr-ink underline decoration-sr-border-control underline-offset-4 hover:bg-sr-inset disabled:opacity-50',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  md: 'min-h-[44px] px-4 py-2.5 text-sm',
  lg: 'min-h-[52px] px-5 py-3 text-base',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'primary',
    size = 'md',
    loading = false,
    disabled = false,
    icon,
    fullWidth = false,
    type = 'button',
    className = '',
    children,
    ...rest
  },
  ref
) {
  const isDisabled = disabled || loading;

  return (
    <button
      ref={ref}
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={`sr-press inline-flex items-center justify-center gap-2 rounded-[10px] font-bold transition-[background-color,border-color,color,transform] disabled:cursor-not-allowed [overflow-wrap:anywhere] ${
        VARIANT_CLASSES[variant]
      } ${SIZE_CLASSES[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...rest}
    >
      {icon && (
        <span className="inline-flex shrink-0 items-center justify-center" aria-hidden="true">
          {icon}
        </span>
      )}
      {children != null && <span className="min-w-0 leading-snug">{children}</span>}
    </button>
  );
});
