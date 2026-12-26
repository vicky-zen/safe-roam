import { LoaderCircle } from 'lucide-react';

export function FeatureLoader({ label = 'Loading view…', fullScreen = false }: { label?: string; fullScreen?: boolean }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={
        fullScreen
          ? 'flex min-h-dvh flex-col items-center justify-center gap-3 bg-sr-canvas p-6 text-sr-ink-muted'
          : 'flex min-h-[280px] flex-col items-center justify-center gap-3 rounded-xl border border-sr-border-card bg-sr-surface p-8 text-sr-ink-muted'
      }
    >
      <LoaderCircle className="h-5 w-5 animate-spin text-sr-brand-text" aria-hidden="true" />
      <p className="text-sm font-medium">{label}</p>
    </div>
  );
}
