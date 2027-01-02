export type SkeletonVariant = 'list' | 'cards' | 'form' | 'view';

export function Skeleton({
  label = 'Loading content…',
  variant = 'list',
  rows = 3,
  className = '',
}: {
  label?: string;
  variant?: SkeletonVariant;
  rows?: number;
  className?: string;
}) {
  const count = Math.max(1, Math.min(rows, 6));

  return (
    <div
      role="status"
      aria-live="polite"
      className={`w-full space-y-3 ${className}`}
    >
      <span className="sr-only">{label}</span>

      {variant === 'cards' && (
        <div className="grid gap-3 sm:grid-cols-2" aria-hidden="true">
          {Array.from({ length: count }).map((_, idx) => (
            <div
              key={idx}
              className="space-y-3 rounded-[14px] border border-sr-border-card bg-sr-surface p-5"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="sr-skeleton h-4 w-2/5 rounded-md" />
                <div className="sr-skeleton h-6 w-20 rounded-full" />
              </div>
              <div className="sr-skeleton h-3.5 w-full rounded-md" />
              <div className="sr-skeleton h-3.5 w-3/4 rounded-md" />
            </div>
          ))}
        </div>
      )}

      {variant === 'form' && (
        <div
          className="space-y-4 rounded-[14px] border border-sr-border-card bg-sr-surface p-5"
          aria-hidden="true"
        >
          <div className="sr-skeleton h-5 w-1/3 rounded-md" />
          {Array.from({ length: count }).map((_, idx) => (
            <div key={idx} className="space-y-2">
              <div className="sr-skeleton h-3.5 w-1/4 rounded-md" />
              <div className="sr-skeleton h-12 w-full rounded-[10px]" />
            </div>
          ))}
          <div className="sr-skeleton h-11 w-40 rounded-[10px]" />
        </div>
      )}

      {variant === 'view' && (
        <div className="space-y-4" aria-hidden="true">
          <div className="rounded-[14px] border border-sr-border-card bg-sr-surface p-5">
            <div className="sr-skeleton h-6 w-1/2 rounded-md" />
            <div className="sr-skeleton mt-2.5 h-4 w-3/4 rounded-md" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-[14px] border border-sr-border-card bg-sr-surface p-5">
              <div className="sr-skeleton h-4 w-2/5 rounded-md" />
              <div className="sr-skeleton mt-3 h-20 w-full rounded-xl" />
            </div>
            <div className="rounded-[14px] border border-sr-border-card bg-sr-surface p-5">
              <div className="sr-skeleton h-4 w-1/2 rounded-md" />
              <div className="sr-skeleton mt-3 h-20 w-full rounded-xl" />
            </div>
          </div>
        </div>
      )}

      {variant === 'list' && (
        <div
          className="divide-y divide-sr-border-subtle rounded-[14px] border border-sr-border-card bg-sr-surface"
          aria-hidden="true"
        >
          {Array.from({ length: count }).map((_, idx) => (
            <div key={idx} className="flex items-center gap-3.5 p-4">
              <div className="sr-skeleton h-11 w-11 shrink-0 rounded-xl" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="sr-skeleton h-4 w-2/5 rounded-md" />
                <div className="sr-skeleton h-3.5 w-3/5 rounded-md" />
              </div>
              <div className="sr-skeleton h-9 w-16 shrink-0 rounded-[10px]" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
