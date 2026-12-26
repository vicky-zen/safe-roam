import { useId } from 'react';

export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  id,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
  id?: string;
}) {
  const generatedId = useId();
  const controlId = id ?? generatedId;
  const labelId = `${controlId}-label`;
  const descId = description ? `${controlId}-desc` : undefined;

  return (
    <div className="flex min-h-[56px] items-center justify-between gap-4 py-3">
      <div className="min-w-0 flex-1">
        <label
          id={labelId}
          htmlFor={controlId}
          className="block cursor-pointer text-sm font-semibold text-sr-ink"
        >
          {label}
        </label>
        {description && (
          <p id={descId} className="mt-0.5 text-xs leading-relaxed text-sr-ink-muted">
            {description}
          </p>
        )}
      </div>
      <button
        id={controlId}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        aria-describedby={descId}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className="sr-press group relative flex min-h-[44px] min-w-[56px] shrink-0 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <span
          aria-hidden="true"
          className={`flex h-7 w-12 items-center rounded-full p-0.5 transition-colors duration-[var(--motion-quick,160ms)] ${
            checked ? 'bg-sr-brand' : 'bg-sr-border-subtle dark:bg-sr-border-card'
          }`}
        >
          <span
            className={`h-6 w-6 rounded-full bg-sr-surface shadow-sm transition-transform duration-[var(--motion-quick,160ms)] ease-[var(--ease-spring,cubic-bezier(0.22,1,0.36,1))] ${
              checked ? 'translate-x-5' : 'translate-x-0'
            }`}
          />
        </span>
      </button>
    </div>
  );
}
