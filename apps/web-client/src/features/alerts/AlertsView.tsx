import { useState } from 'react';
import { Check, Trash2 } from 'lucide-react';
import { api } from '../../lib/api';
import { useCursorList } from '../../hooks/useResources';
import { BTN_PRIMARY, BTN_SECONDARY, message, StatusTag, ResourceState } from '../../lib/ui';
import type { Alert } from '../../types/app';

export function Alerts({ setNotice }: { setNotice: (value: string) => void }) {
  const resource = useCursorList<Alert>('/alerts', 25);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function markRead(alertId: string) {
    setBusyId(alertId);
    try {
      await api(`/alerts/${alertId}/read`, { method: 'PATCH' });
      await resource.reload();
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setBusyId(null);
    }
  }

  async function resolve(alertId: string) {
    setBusyId(alertId);
    try {
      await api(`/alerts/${alertId}/resolve`, { method: 'POST' });
      setNotice('Alert marked safe and resolved.');
      await resource.reload();
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setBusyId(null);
    }
  }

  async function remove(alertId: string) {
    setBusyId(alertId);
    try {
      await api(`/alerts/${alertId}`, { method: 'DELETE' });
      if (expandedId === alertId) setExpandedId(null);
      setNotice('Alert removed from history.');
      await resource.reload();
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setBusyId(null);
    }
  }

  if (resource.loading) {
    return <ResourceState kind="loading" title="Loading alerts" detail="Retrieving your safety activity." />;
  }
  if (resource.error && !resource.data.length) {
    return <ResourceState kind="error" title="Alerts unavailable" detail={resource.error} onRetry={() => void resource.reload()} />;
  }
  if (!resource.data.length) {
    return <ResourceState kind="empty" title="All clear" detail="No safety alerts or escalations have been recorded." />;
  }

  function describeDeliveryBadge(alert: Alert): {
    label: string;
    tone: 'emerald' | 'amber' | 'crimson' | 'neutral';
  } {
    const summary = alert.deliverySummary;
    if (!summary || summary.overallStatus === 'not_dispatched' || summary.totalContacts === 0) {
      return { label: 'Contacts not yet notified', tone: 'neutral' };
    }
    switch (summary.overallStatus) {
      case 'delivered':
        return {
          label: `Contacts notified (${summary.deliveredContacts}/${summary.totalContacts} delivered)`,
          tone: 'emerald',
        };
      case 'sent':
        return {
          label: `Delivery sent (${summary.sentContacts + summary.deliveredContacts}/${summary.totalContacts} awaiting receipt)`,
          tone: 'amber',
        };
      case 'partially_delivered':
        return {
          label: `Partial delivery (${summary.deliveredContacts + summary.sentContacts}/${summary.totalContacts} reached, ${summary.failedContacts} failed)`,
          tone: 'amber',
        };
      case 'retrying':
        return {
          label: `Retrying delivery (${summary.pendingContacts}/${summary.totalContacts} pending)`,
          tone: 'amber',
        };
      case 'failed':
      default:
        return {
          label: `Contact delivery failed (0/${summary.totalContacts} notified)`,
          tone: 'crimson',
        };
    }
  }

  return (
    <section className="space-y-3.5">
      {resource.data.map((alert) => {
        const expanded = expandedId === alert.id;
        const deliveryBadge = describeDeliveryBadge(alert);
        const deliveries = alert.deliveries ?? [];
        const mapsUrl =
          alert.lastLat && alert.lastLng
            ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${alert.lastLat},${alert.lastLng}`)}`
            : null;
        return (
          <article key={alert.id} className="rounded-2xl border border-[#E8E3DC] bg-white p-5 dark:border-[#252A36] dark:bg-[#14171F]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <StatusTag
                  tone={alert.severity === 'critical' || alert.severity === 'high' ? 'crimson' : 'amber'}
                  label={alert.severity}
                />
                <StatusTag
                  tone={alert.status === 'resolved' ? 'emerald' : 'neutral'}
                  label={alert.status}
                />
                <StatusTag tone={deliveryBadge.tone} label={deliveryBadge.label} />
              </div>
              <span className="font-mono text-xs text-[#7A818F] dark:text-[#949BA8] tabular">
                {alert.isRead ? 'Read' : 'Unread'} · {new Date(alert.createdAt).toLocaleString()}
              </span>
            </div>

            <h3 className="mt-3 text-base font-bold capitalize text-[#111318] dark:text-[#F5F3EF]">
              {alert.alertType.replace(/_/g, ' ')}
            </h3>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                className={BTN_SECONDARY}
                onClick={() => setExpandedId(expanded ? null : alert.id)}
              >
                {expanded ? 'Hide details' : 'Inspect details'}
              </button>
              {!alert.isRead && (
                <button
                  type="button"
                  className={BTN_SECONDARY}
                  disabled={busyId === alert.id}
                  onClick={() => void markRead(alert.id)}
                >
                  Mark read
                </button>
              )}
              {alert.status !== 'resolved' && (
                <button
                  type="button"
                  className={BTN_PRIMARY}
                  disabled={busyId === alert.id}
                  onClick={() => void resolve(alert.id)}
                >
                  <Check className="h-4 w-4" /> I’m safe · Resolve
                </button>
              )}
              <button
                type="button"
                className={BTN_SECONDARY}
                disabled={busyId === alert.id}
                onClick={() => void remove(alert.id)}
              >
                <Trash2 className="h-3.5 w-3.5 text-[#D92D4B] dark:text-[#F04462]" /> Delete
              </button>
            </div>

            {expanded && (
              <div className="mt-4 space-y-2 rounded-xl border border-[#EFECE7] bg-[#FAF9F7] p-4 font-mono text-xs text-[#5C6270] dark:border-[#252A36] dark:bg-[#1C202B] dark:text-[#949BA8] tabular">
                <p className="break-all">Alert ID: {alert.id}</p>
                <p>
                  Coordinates:{' '}
                  {alert.lastLat && alert.lastLng
                    ? `${Number(alert.lastLat).toFixed(5)}, ${Number(alert.lastLng).toFixed(5)}`
                    : 'Not captured'}
                </p>
                <div className="space-y-1.5 border-t border-[#E8E3DC] pt-2.5 font-sans dark:border-[#252A36]">
                  <p className="font-semibold text-[#111318] dark:text-[#F5F3EF]">
                    Trusted Contact Delivery Status
                  </p>
                  {deliveries.length === 0 ? (
                    <p className="text-[#7A818F] dark:text-[#949BA8]">
                      No contact delivery attempts recorded yet.
                    </p>
                  ) : (
                    <ul className="space-y-1.5">
                      {deliveries.map((d) => (
                        <li
                          key={d.id}
                          className="rounded-lg border border-[#E8E3DC] bg-white px-3 py-2 dark:border-[#252A36] dark:bg-[#14171F]"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-[#111318] dark:text-[#F5F3EF]">
                              {d.contactName} · {d.channel.toUpperCase()} ({d.provider})
                            </span>
                            <span className="font-mono text-[11px] uppercase">
                              {d.status} · {d.attempts}/{d.maxAttempts} attempts
                            </span>
                          </div>
                          {d.providerMessageId && (
                            <p className="mt-0.5 break-all font-mono text-[11px] text-[#7A818F] dark:text-[#949BA8]">
                              Message ID: {d.providerMessageId}
                            </p>
                          )}
                          {d.failureReason && (
                            <p className="mt-0.5 text-[11px] text-[#D92D4B] dark:text-[#F04462]">
                              Failure: {d.failureReason}
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="flex flex-wrap gap-3 pt-1 font-sans">
                  {mapsUrl && (
                    <a href={mapsUrl} target="_blank" rel="noreferrer" className="font-semibold text-[#D92D4B] hover:underline dark:text-[#F04462]">
                      Open coordinates on map
                    </a>
                  )}
                  {alert.responseToken && (
                    <a
                      href={`/respond/${encodeURIComponent(alert.responseToken)}`}
                      className="font-semibold text-[#111318] hover:underline dark:text-[#F5F3EF]"
                    >
                      Open trusted contact view
                    </a>
                  )}
                </div>
              </div>
            )}
          </article>
        );
      })}
      {resource.error && (
        <p className="text-center text-xs text-[#D92D4B] dark:text-[#F04462]">{resource.error}</p>
      )}
      {resource.hasMore && (
        <div className="flex justify-center pt-1">
          <button
            type="button"
            className={BTN_SECONDARY}
            disabled={resource.loadingMore}
            onClick={() => void resource.loadMore()}
          >
            {resource.loadingMore ? 'Loading more…' : 'Load more alerts'}
          </button>
        </div>
      )}
    </section>
  );
}

export default Alerts;
