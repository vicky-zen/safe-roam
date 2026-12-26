import { LoaderCircle } from 'lucide-react';

export function FeatureLoader({ label = 'Loading view…', fullScreen = false }: { label?: string; fullScreen?: boolean }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={
        fullScreen
          ? 'flex min-h-dvh flex-col items-center justify-center gap-3 bg-[#FAF9F7] p-6 text-[#5C6270] dark:bg-[#0D0F14] dark:text-[#949BA8]'
          : 'flex min-h-[280px] flex-col items-center justify-center gap-3 rounded-2xl border border-[#E8E3DC] bg-white p-8 text-[#5C6270] dark:border-[#252A36] dark:bg-[#14171F] dark:text-[#949BA8]'
      }
    >
      <LoaderCircle className="h-5 w-5 animate-spin text-[#D92D4B] dark:text-[#F04462]" />
      <p className="text-sm font-medium">{label}</p>
    </div>
  );
}
