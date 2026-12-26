import { useState } from 'react';
import {
  Check,
  CircleAlert,
  CircleCheck,
  Clock,
  ExternalLink,
  Mail,
  Trash2,
} from 'lucide-react';
import { api } from '../../lib/api';
import { formatCoords, hasFiniteCoords } from '../../lib/location';
import { useCursorList } from '../../hooks/useResources';
import { BTN_PRIMARY, BTN_SECONDARY, ResourceState, StatusTag, message } from '../../lib/ui';
import { useOnlineStatus } from '../../components/pwa/usePWA';
import { ActionSheet } from '../../components/ui/ActionSheet';
import { SwipeRow } from '../../components/ui/SwipeRow';
import { ContextMenu } from '../../components/ui/ContextMenu';
import { PullToRefresh } from '../../components/ui/PullToRefresh';
import type { Alert } from '../../types/app';
import illSuccess from '../../assets/ill-success.svg';

const ENUM_LABELS: Record<string, string> = {
  called_emergency: 'called emergency services',
  sos_triggered: 'SOS triggered',
  manual_sos: 'manual SOS',
  shake_sos: 'shake SOS',
  duress_login: 'urgent alert',
  missed_checkin: 'missed check-in',
  unexpected_stop: 'unexpected stop',
  route_deviation: 'route deviation',
  battery_low: 'low battery alert',
  not_dispatched: 'not yet sent',
  partially_delivered: 'partially delivered',
  acknowledged: 'acknowledged',
  resolved: 'resolved',
  open: 'open',
  active: 'active',
  pending: 'pending',
  sent: 'sent',
  delivered: 'delivered',
  retrying: 'retrying',
  failed: 'failed',
  provider_error: 'delivery error',
  fcm: 'push notification',
  sms: 'SMS',
  email: 'email',
};

function formatPlainLabel(raw: string): string {
  const key = raw.trim().toLowerCase();
  return ENUM_LABELS[key] ?? raw.replace(/_/g, ' ');
}

function capitalize(text: string): string {
  if (!text) return '';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function describeDelivery(alert: Alert): {
  label: string;
  isFailure: boolean;
  isSuccess: boolean;
} {
  const summary = alert.deliverySummary;
  if (!summary || summary.overallStatus === 'not_dispatched' || summary.totalContacts === 0) {
    return { label: 'Contacts not yet notified', isFailure: false, isSuccess: false };
  }
  switch (summary.overallStatus) {
    case 'delivered':
      return {
        label: `Contacts notified (${summary.deliveredContacts}/${summary.totalContacts} delivered)`,
        isFailure: false,
        isSuccess: true,
      };
    case 'sent':
      return {
        label: `Sent (${summary.sentContacts + summary.deliveredContacts}/${summary.totalContacts} awaiting receipt)`,
        isFailure: false,
        isSuccess: false,
      };
    case 'partially_delivered':
      return {
        label: `Partial delivery (${summary.deliveredContacts + summary.sentContacts}/${summary.totalContacts} reached, ${summary.failedContacts} failed)`,
        isFailure: true,
        isSuccess: false,
      };
    case 'retrying':
      return {
        label: `Retrying delivery (${summary.pendingContacts}/${summary.totalContacts} pending)`,
        isFailure: false,
        isSuccess: false,
      };
    case 'failed':
    default:
      return {
        label: `Delivery failed (0/${summary.totalContacts} notified)`,
        isFailure: true,
        isSuccess: false,
      };
  }
}

export function Alerts({ setNotice }: { setNotice: (value: string) => void }) {
  const { isOnline } = useOnlineStatus();
  const resource = useCursorList<Alert>('/alerts', 25);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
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
      setConfirmDeleteId(null);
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
    return (
      <ResourceState
        kind={isOnline ? 'error' : 'offline'}
        title={isOnline ? 'Alerts unavailable' : 'You are offline'}
        detail={
          isOnline
            ? resource.error
            : 'Cannot load your alert history while offline. Reconnect to check delivery updates.'
        }
        onRetry={() => void resource.reload()}
      />
    );
  }
  if (!resource.data.length) {
    return (
      <ResourceState
        kind="empty"
        illustrationSrc={illSuccess}
        title="All clear"
        detail="No safety alerts or escalations have been recorded."
      />
    );
  }

  const alertToDelete = confirmDeleteId
    ? resource.data.find((a) => a.id === confirmDeleteId) ?? null
    : null;

  return (
    <PullToRefresh onRefresh={() => resource.reload()}>
    <section className="space-y-3.5" aria-label="Safety alerts">
      {resource.data.map((alert) => {
        const expanded = expandedId === alert.id;
        const isResolved = alert.status === 'resolved';
        const isActiveEmergency =
          !isResolved && (alert.severity === 'critical' || alert.alertType.includes('sos'));
        const statusTone: 'emerald' | 'crimson' | 'amber' | 'neutral' = isResolved
          ? 'emerald'
          : isActiveEmergency
          ? 'crimson'
          : alert.status === 'acknowledged'
          ? 'amber'
          : 'amber';
        const statusLabel = isResolved
          ? 'Resolved'
          : isActiveEmergency
          ? 'Active emergency'
          : capitalize(formatPlainLabel(alert.status));

        const delivery = describeDelivery(alert);
        const deliveries = alert.deliveries ?? [];
        const formattedCoords = formatCoords(alert.lastLat, alert.lastLng);
        const mapsUrl = hasFiniteCoords(alert.lastLat, alert.lastLng)
          ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${alert.lastLat},${alert.lastLng}`)}`
          : null;

        return (
          <article
            key={alert.id}
            className={`overflow-hidden rounded-2xl bg-sr-surface ${
              isActiveEmergency
                ? 'border-2 border-sr-emergency-ring'
                : 'border border-sr-border-card'
            }`}
          >
            <SwipeRow
              actions={[
                ...(isResolved
                  ? [
                      {
                        label: alert.isRead ? 'Details' : 'Mark read',
                        onAction: () => {
                          if (alert.isRead) setExpandedId(expanded ? null : alert.id);
                          else void markRead(alert.id);
                        },
                      },
                    ]
                  : [
                      {
                        label: 'Resolve',
                        ariaLabel: 'Mark alert safe and resolved',
                        onAction: () => void resolve(alert.id),
                      },
                    ]),
                {
                  label: 'Delete',
                  ariaLabel: 'Delete alert',
                  onAction: () => setConfirmDeleteId(alert.id),
                },
              ]}
            >
            <div className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <StatusTag tone={statusTone} label={statusLabel} />
              <span className="font-mono text-xs text-sr-ink-muted tabular">
                {alert.isRead ? 'Read' : 'Unread'} · {new Date(alert.createdAt).toLocaleString()}
              </span>
            </div>

            <h3 className="mt-3 text-base font-bold text-sr-ink">
              {capitalize(formatPlainLabel(alert.alertType))}
            </h3>

            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-sr-ink-secondary">
              <span className="inline-flex items-center gap-1.5">
                {delivery.isSuccess ? (
                  <CircleCheck className="h-3.5 w-3.5 shrink-0 text-sr-success" aria-hidden="true" />
                ) : delivery.isFailure ? (
                  <CircleAlert className="h-3.5 w-3.5 shrink-0 text-sr-emergency-text" aria-hidden="true" />
                ) : (
                  <Clock className="h-3.5 w-3.5 shrink-0 text-sr-ink-muted" aria-hidden="true" />
                )}
                <span className={delivery.isFailure ? 'font-bold text-sr-emergency-text' : ''}>
                  {delivery.label}
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-sr-ink-muted">
                Priority: <strong className="font-semibold text-sr-ink">{capitalize(formatPlainLabel(alert.severity))}</strong>
              </span>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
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
              {!isResolved && (
                <button
                  type="button"
                  className={BTN_PRIMARY}
                  disabled={busyId === alert.id}
                  onClick={() => void resolve(alert.id)}
                >
                  <Check className="h-4 w-4 shrink-0" aria-hidden="true" /> I’m safe · Resolve
                </button>
              )}
              <button
                type="button"
                className={BTN_SECONDARY}
                disabled={busyId === alert.id}
                onClick={() => setConfirmDeleteId(alert.id)}
              >
                <Trash2 className="h-4 w-4 shrink-0 text-sr-ink-secondary" aria-hidden="true" /> Delete
              </button>
              <ContextMenu
                ariaLabel={`More actions for ${formatPlainLabel(alert.alertType)} alert`}
                disabled={busyId === alert.id}
                items={[
                  {
                    label: expanded ? 'Hide details' : 'Inspect details',
                    onSelect: () => setExpandedId(expanded ? null : alert.id),
                  },
                  ...(!alert.isRead
                    ? [
                        {
                          label: 'Mark read',
                          onSelect: () => void markRead(alert.id),
                        },
                      ]
                    : []),
                  ...(!isResolved
                    ? [
                        {
                          label: 'Mark safe & resolve',
                          icon: Check,
                          onSelect: () => void resolve(alert.id),
                        },
                      ]
                    : []),
                  {
                    label: 'Delete alert',
                    icon: Trash2,
                    onSelect: () => setConfirmDeleteId(alert.id),
                  },
                ]}
              />
            </div>

            {expanded && (
              <div className="mt-4 space-y-3 rounded-xl border border-sr-border-subtle bg-sr-inset p-4 text-xs text-sr-ink-secondary">
                <div className="space-y-1 font-mono tabular">
                  <p className="break-all">Alert ID: {alert.id}</p>
                  <p>
                    Coordinates:{' '}
                    {formattedCoords ?? 'Location unknown (not shared)'}
                  </p>
                </div>

                <div className="space-y-2 border-t border-sr-border-subtle pt-3">
                  <p className="text-xs font-bold text-sr-ink">Trusted Contact Delivery Status</p>
                  {deliveries.length === 0 ? (
                    <p className="text-sr-ink-muted">No contact delivery attempts recorded yet.</p>
                  ) : (
                    <ul className="space-y-2">
                      {deliveries.map((d) => (
                        <li
                          key={d.id}
                          className="rounded-xl border border-sr-border-card bg-sr-surface px-3.5 py-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-bold text-sr-ink">
                              <Mail className="h-3.5 w-3.5 shrink-0 text-sr-ink-muted" aria-hidden="true" />
                              <span>
                                {d.contactName} · {capitalize(formatPlainLabel(d.channel))} ({d.provider})
                              </span>
                            </span>
                            <span className="font-mono text-xs text-sr-ink-secondary tabular">
                              {capitalize(formatPlainLabel(d.status))} · {d.attempts}/{d.maxAttempts} attempts
                            </span>
                          </div>
                          {d.providerMessageId && (
                            <p className="mt-1 break-all font-mono text-xs text-sr-ink-muted">
                              Message ID: {d.providerMessageId}
                            </p>
                          )}
                          {d.failureReason && (
                            <p className="mt-1 flex items-center gap-1.5 text-xs font-bold text-sr-emergency-text">
                              <CircleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>Failure: {formatPlainLabel(d.failureReason)}</span>
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  {mapsUrl && (
                    <a
                      href={mapsUrl}
                      target="_blank"
                      rel="noreferrer"
                      className={BTN_SECONDARY}
                    >
                      <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
                      Open coordinates on map
                    </a>
                  )}
                  {alert.responseToken && (
                    <a
                      href={`/respond/${encodeURIComponent(alert.responseToken)}`}
                      className={BTN_SECONDARY}
                    >
                      Open trusted contact view
                    </a>
                  )}
                </div>
              </div>
            )}
            </div>
            </SwipeRow>
          </article>
        );
      })}
      {resource.error && (
        <p role="alert" className="flex items-center justify-center gap-1.5 text-center text-xs font-bold text-sr-emergency-text">
          <CircleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{resource.error}</span>
        </p>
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

    <ActionSheet
      open={alertToDelete !== null}
      title="Delete alert from history?"
      message="This removes the alert record permanently and cannot be undone."
      confirmLabel="Delete alert"
      cancelLabel="Keep alert"
      busy={busyId !== null}
      onConfirm={() => {
        if (alertToDelete) void remove(alertToDelete.id);
      }}
      onCancel={() => setConfirmDeleteId(null)}
    />
    </PullToRefresh>
  );
}

export default Alerts;
