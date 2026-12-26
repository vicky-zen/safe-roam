import { useCursorList } from '../../hooks/useResources';
import { BTN_SECONDARY, StatusTag, ResourceState } from '../../lib/ui';
import type { Session } from '../../types/app';

export function Journeys() {
  const resource = useCursorList<Session>('/sessions/history', 25);
  if (resource.loading) {
    return <ResourceState kind="loading" title="Loading journeys" detail="Retrieving your private travel log." />;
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
    return <ResourceState kind="empty" title="No completed journeys yet" detail="Finished trips appear here with encrypted timestamps." />;
  }
  return (
    <div className="space-y-4">
      <section className="grid gap-4 md:grid-cols-2">
        {resource.data.map((item) => (
          <article
            key={item.id ?? item.sessionId}
            className="flex flex-col justify-between gap-4 rounded-2xl border border-[#E8E3DC] bg-white p-5 transition-colors hover:border-[#D4CEC6] dark:border-[#252A36] dark:bg-[#14171F] dark:hover:border-[#32394A]"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <StatusTag tone="emerald" label={item.status} />
                <span className="font-mono text-xs text-[#7A818F] dark:text-[#949BA8] tabular">
                  {item.pingCount ?? 0} pings
                </span>
              </div>
              <h3 className="text-base font-bold text-[#111318] dark:text-[#F5F3EF]">
                {item.destAddress ?? 'Private monitored trip'}
              </h3>
            </div>
            <p className="font-mono text-xs text-[#5C6270] dark:text-[#949BA8] tabular">
              {new Date(item.startedAt).toLocaleString()}
            </p>
          </article>
        ))}
      </section>
      {resource.error && (
        <p className="text-center text-xs text-[#D92D4B] dark:text-[#F04462]">{resource.error}</p>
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
  );
}

export default Journeys;
