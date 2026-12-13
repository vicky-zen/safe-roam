import { Check } from 'lucide-react';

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
    score <= 1
      ? 'bg-[#D92D4B]'
      : score === 2
      ? 'bg-[#D97706]'
      : score === 3
      ? 'bg-[#0F9D68]'
      : 'bg-[#0F9D68]';

  return (
    <div className="mt-2 space-y-2 rounded-xl border border-[#EAE4DC] bg-[#FAF9F7] p-3 dark:border-[#252A36] dark:bg-[#1C202B]">
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-medium text-[#5C6270] dark:text-[#949BA8]">Password strength</span>
        <span className="font-semibold text-[#111318] dark:text-[#F5F3EF]">{label}</span>
      </div>
      <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
        {[1, 2, 3, 4].map((step) => (
          <div
            key={step}
            className={`h-1.5 rounded-full transition-colors ${
              step <= score ? barColor : 'bg-[#E4DFD7] dark:bg-[#2E3442]'
            }`}
          />
        ))}
      </div>
      <ul className="grid grid-cols-2 gap-1.5 pt-0.5 text-[11px]">
        {checks.map((check) => (
          <li
            key={check.label}
            className={`flex items-center gap-1.5 ${
              check.met
                ? 'font-medium text-[#065F46] dark:text-[#6EE7B7]'
                : 'text-[#6C7280] dark:text-[#949BA8]'
            }`}
          >
            <span
              className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full ${
                check.met
                  ? 'bg-[#0F9D68] text-white'
                  : 'border border-[#D4CEC6] dark:border-[#3A4152]'
              }`}
            >
              {check.met && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
            </span>
            <span>{check.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
