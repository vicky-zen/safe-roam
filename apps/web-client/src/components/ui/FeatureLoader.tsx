import { Skeleton } from './Skeleton';

export function FeatureLoader({ label = 'Loading view…', fullScreen = false }: { label?: string; fullScreen?: boolean }) {
  return (
    <div
      className={
        fullScreen
          ? 'mx-auto flex min-h-dvh w-full max-w-4xl flex-col justify-center bg-sr-canvas p-6'
          : 'w-full py-2'
      }
    >
      <Skeleton label={label} variant="view" rows={3} />
    </div>
  );
}
