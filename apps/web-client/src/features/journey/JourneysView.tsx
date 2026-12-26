import { useCursorList } from '../../hooks/useResources';
import { BTN_SECONDARY, StatusTag, ResourceState } from '../../lib/ui';
import illEmptyJourneys from '../../assets/ill-empty-journeys.svg';
import { PullToRefresh } from '../../components/ui/PullToRefresh';
import type { Session } from '../../types/app';

export function Journeys() {
  const resource = useCursorList<Session>('/sessions/history', 25);
  if (resource.loading) {
    return <ResourceState kind="loading" title="Loading journeys" detail="Retrieving your private travel log." skeletonVariant="cards" />;
  }
  if (resource.error && !resource.data.length) {
    return (
      <ResourceState
        kind="error"
        title="Journeys unavailable"
        detail={resource.error}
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
      />
    );
  }
  return (
    <PullToRefresh onRefresh={() => resource.reload()}>
    <div className="space-y-4">
      <section className="grid gap-4 md:grid-cols-2">
        {resource.data.map((item, idx) => (
          <article
            key={item.id ?? item.sessionId}
            style={idx < 9 ? ({ '--sr-stagger-index': idx } as React.CSSProperties) : undefined}
            className={`flex flex-col justify-between gap-4 rounded-xl border border-sr-border-card bg-sr-surface p-5 transition-colors hover:border-sr-brand-text ${
              idx < 9 ? 'sr-stagger-item' : ''
            }`}
          >
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <StatusTag
                  tone={item.status === 'sos' ? 'crimson' : item.status === 'active' ? 'amber' : 'emerald'}
                  label={item.status}
                />
                <span className="font-mono text-xs text-sr-ink-muted tabular">
                  {item.pingCount ?? 0} pings
                </span>
              </div>
              <h3 className="text-base font-bold text-sr-ink">
                {item.destAddress ?? 'Private monitored trip'}
              </h3>
            </div>
            <p className="font-mono text-xs text-sr-ink-muted tabular">
              {new Date(item.startedAt).toLocaleString()}
            </p>
          </article>
        ))}
      </section>
      {resource.error && (
        <p role="alert" className="text-center text-xs font-bold text-sr-emergency-text">
          {resource.error}
        </p>
      )}
      {resource.hasMore && (
        <div className="flex justify-center">
          <button
            type="button"
            className={BTN_SECONDARY}
            disabled={resource.loadingMore}
            onClick={() => void resource.loadMore()}
          >
            {resource.loadingMore ? 'Loading more…' : 'Load more journeys'}
          </button>
        </div>
      )}
    </div>
    </PullToRefresh>
  );
}

export default Journeys;
