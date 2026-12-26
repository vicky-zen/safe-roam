import { lazy, Suspense } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FeatureLoader } from './components/ui/FeatureLoader';
import { useResource } from './hooks/useResources';
import { BrandMark, ResourceState } from './lib/ui';
import type { ClientConfig } from './types/app';

const AuthenticatedApp = lazy(() => import('./app/AuthenticatedApp'));
const PublicTracking = lazy(() => import('./features/tracking/PublicTrackingView'));
const ContactResponse = lazy(() => import('./features/tracking/ContactResponseView'));

export default function App() {
  const config = useResource<ClientConfig | null>('/config/client', null);

  if (config.loading) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-[#FAF9F7] dark:bg-[#0D0F14]">
        <BrandMark size="lg" />
        <p className="text-sm font-medium text-[#5C6270] dark:text-[#949BA8]">Preparing your SafeRoam workspace…</p>
      </div>
    );
  }

  if (config.error || !config.data) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-[#FAF9F7] p-6 dark:bg-[#0D0F14]">
        <div className="w-full max-w-md">
          <ResourceState
            kind="error"
            title="SafeRoam configuration unavailable"
            detail={config.error || 'The API returned no client configuration.'}
            onRetry={() => void config.reload()}
          />
        </div>
      </main>
    );
  }

  const match = location.pathname.match(/^\/(track|respond)\/([^/]+)\/?$/);
  const routeKey = match ? `${match[1]}:${match[2]}` : 'app';

  return (
    <ErrorBoundary variant="page" resetKey={routeKey}>
      <Suspense fallback={<FeatureLoader fullScreen label="Loading SafeRoam…" />}>
        {match?.[1] === 'track' ? (
          <PublicTracking token={decodeURIComponent(match[2]!)} config={config.data} />
        ) : match?.[1] === 'respond' ? (
          <ContactResponse token={decodeURIComponent(match[2]!)} config={config.data} />
        ) : (
          <AuthenticatedApp config={config.data} />
        )}
      </Suspense>
    </ErrorBoundary>
  );
}
