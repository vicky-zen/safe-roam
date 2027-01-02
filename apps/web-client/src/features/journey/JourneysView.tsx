import { useCursorList } from '../../hooks/useResources';
import { ResourceState, StatusTag } from '../../lib/ui';
import illEmptyJourneys from '../../assets/ill-empty-journeys.svg';
import { useOnlineStatus } from '../../components/pwa/usePWA';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { PullToRefresh } from '../../components/ui/PullToRefresh';
import { SectionHeader } from '../../components/ui/SectionHeader';
import type { Session } from '../../types/app';

function formatJourneyStatus(status: string): string {
  switch (status.toLowerCase()) {
    case 'completed':
      return 'Completed';
    case 'sos':
      return 'SOS triggered';
    case 'active':
      return 'Active';
    case 'cancelled':
      return 'Cancelled';
    default:
      return status.replace(/_/g, ' ');
  }
}

export function Journeys({ onStartJourney }: { onStartJourney?: () => void } = {}) {
  const { isOnline } = useOnlineStatus();
  const resource = useCursorList<Session>('/sessions/history', 25);

  if (resource.loading) {
    return (
      <ResourceState
        kind="loading"
        title="Loading journeys"
        detail="Retrieving your private travel log."
        skeletonVariant="cards"
      />
    );
  }
  if (resource.error && !resource.data.length) {
    return (
      <ResourceState
        kind={isOnline ? 'error' : 'offline'}
        title={isOnline ? 'Journeys unavailable' : 'You are offline'}
        detail={
          isOnline
            ? resource.error
            : 'Cannot load your journey history while offline. Reconnect to view completed trips.'
        }
        onRetry={() => void resource.reload()}
      />
    );
  }
  if (!resource.data.length) {
    return (
      <ResourceState
        kind="empty"
        title="No completed journeys yet"
        detail="Finished trips appear here with timestamps."
        illustrationSrc={illEmptyJourneys}
        action={
          onStartJourney ? (
            <Button variant="primary" onClick={onStartJourney}>
              Start a journey
            </Button>
          ) : undefined
        }
      />
    );
  }

  return (
    <PullToRefresh onRefresh={() => resource.reload()}>
      <div className="space-y-5">
        <SectionHeader
          eyebrow="Travel archive"
          title="Recorded journeys"
          description="Monitored trips saved to your account with arrival timestamps."
          action={
            onStartJourney ? (
              <Button variant="secondary" onClick={onStartJourney}>
                Start a journey
              </Button>
            ) : undefined
          }
        />

        <section className="grid gap-4 md:grid-cols-2" aria-label="Completed journeys">
          {resource.data.map((item, idx) => (
            <Card
              key={item.id ?? item.sessionId}
              as="article"
              padding="md"
              style={idx < 9 ? ({ '--sr-stagger-index': idx } as React.CSSProperties) : undefined}
              className={`flex flex-col justify-between gap-4 ${
                idx < 9 ? 'sr-stagger-item' : ''
              }`}
            >
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <StatusTag
                    tone={item.status === 'sos' ? 'crimson' : item.status === 'active' ? 'amber' : 'emerald'}
                    label={formatJourneyStatus(item.status)}
                  />
                  <span className="font-mono text-xs font-medium text-sr-ink-muted tabular">
                    {item.pingCount ?? 0} {item.pingCount === 1 ? 'ping' : 'pings'}
                  </span>
                </div>
                <h3 className="text-base font-bold text-sr-ink [overflow-wrap:anywhere]">
                  {item.destAddress ?? 'Private monitored trip'}
                </h3>
              </div>
              <div className="border-t border-sr-border-subtle pt-3">
                <p className="font-mono text-xs text-sr-ink-muted tabular [overflow-wrap:anywhere]">
                  {new Date(item.startedAt).toLocaleString()}
                </p>
              </div>
            </Card>
          ))}
        </section>

        {resource.error && (
          <p role="alert" className="text-center text-xs font-bold text-sr-emergency-text">
            {resource.error}
          </p>
        )}

        {resource.hasMore && (
          <div className="flex justify-center pt-1">
            <Button
              variant="secondary"
              loading={resource.loadingMore}
              onClick={() => void resource.loadMore()}
            >
              {resource.loadingMore ? 'Loading more…' : 'Load more journeys'}
            </Button>
          </div>
        )}
      </div>
    </PullToRefresh>
  );
}

export default Journeys;
