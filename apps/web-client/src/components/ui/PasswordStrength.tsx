import { Check, Circle, CircleAlert, ShieldCheck } from 'lucide-react';

export function PasswordStrength({ value }: { value: string }) {
  if (!value) return null;

  const checks = [
    { label: '8+ characters', met: value.length >= 8 },
    { label: 'Uppercase letter', met: /[A-Z]/.test(value) },
    { label: 'Number', met: /\d/.test(value) },
    { label: 'Symbol or 12+ chars', met: /[^A-Za-z0-9]/.test(value) || value.length >= 12 },
  ];

  const score = checks.filter((c) => c.met).length;
  const label = score <= 1 ? 'Weak' : score === 2 ? 'Fair' : score === 3 ? 'Good' : 'Strong';
  const barColor =
    score <= 2 ? 'bg-sr-warning' : score === 3 ? 'bg-sr-brand' : 'bg-sr-success';
  const labelTone =
    score <= 2
      ? 'text-sr-warning-soft-ink'
      : score === 3
      ? 'text-sr-brand-text'
      : 'text-sr-success-soft-ink';

  return (
    <div
      className="mt-2 space-y-2 rounded-[14px] border border-sr-border-card bg-sr-inset p-3.5"
      aria-live="polite"
    >
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-medium text-sr-ink-secondary">Password strength</span>
        <span className={`inline-flex items-center gap-1 font-bold ${labelTone}`}>
          {score >= 3 ? (
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <CircleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>{label}</span>
        </span>
      </div>
      <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
        {[1, 2, 3, 4].map((step) => (
          <div
            key={step}
            className={`h-1.5 rounded-full transition-colors ${
              step <= score ? barColor : 'bg-sr-border-subtle'
            }`}
          />
        ))}
      </div>
      <ul className="grid grid-cols-1 gap-1.5 pt-0.5 text-xs sm:grid-cols-2">
        {checks.map((check) => (
          <li
            key={check.label}
            className={`flex items-center gap-1.5 ${
              check.met ? 'font-bold text-sr-success-soft-ink' : 'text-sr-ink-muted'
            }`}
          >
            {check.met ? (
              <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-sr-success text-sr-success-ink">
                <Check className="h-3 w-3" strokeWidth={3} aria-hidden="true" />
              </span>
            ) : (
              <Circle className="h-4 w-4 shrink-0 text-sr-ink-muted" aria-hidden="true" />
            )}
            <span>{check.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
