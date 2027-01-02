import { useEffect, useMemo, useState } from 'react';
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
import { ResourceState, StatusTag, message } from '../../lib/ui';
import { useOnlineStatus } from '../../components/pwa/usePWA';
import { ActionSheet } from '../../components/ui/ActionSheet';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ContextMenu } from '../../components/ui/ContextMenu';
import { PullToRefresh } from '../../components/ui/PullToRefresh';
import { SectionHeader } from '../../components/ui/SectionHeader';
import { SwipeRow } from '../../components/ui/SwipeRow';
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

function isEmergencyAlert(alert: Alert): boolean {
  return (
    alert.status !== 'resolved' &&
    (alert.severity === 'critical' || alert.alertType.includes('sos'))
  );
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

function emitAlertsChanged(items: Alert[]) {
  if (typeof window === 'undefined') return;
  const unreadCount = items.filter((a) => !a.isRead).length;
  window.dispatchEvent(
    new CustomEvent('saferoam:alerts-changed', { detail: { unreadCount } })
  );
}

export function Alerts({ setNotice }: { setNotice: (value: string) => void }) {
  const { isOnline } = useOnlineStatus();
  const resource = useCursorList<Alert>('/alerts', 25);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!resource.loading) {
      emitAlertsChanged(resource.data);
    }
  }, [resource.data, resource.loading]);

  const sortedAlerts = useMemo(() => {
    return [...resource.data].sort((a, b) => {
      const aResolved = a.status === 'resolved' ? 1 : 0;
      const bResolved = b.status === 'resolved' ? 1 : 0;
      if (aResolved !== bResolved) return aResolved - bResolved;

      const aEmergency = isEmergencyAlert(a) ? 0 : 1;
      const bEmergency = isEmergencyAlert(b) ? 0 : 1;
      if (aEmergency !== bEmergency) return aEmergency - bEmergency;

      return Date.parse(b.createdAt) - Date.parse(a.createdAt);
    });
  }, [resource.data]);

  const unresolvedAlerts = sortedAlerts.filter((a) => a.status !== 'resolved');
  const resolvedAlerts = sortedAlerts.filter((a) => a.status === 'resolved');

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
    return (
      <ResourceState
        kind="loading"
        title="Loading alerts"
        detail="Retrieving your safety activity."
      />
    );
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

  function renderAlertCard(alert: Alert) {
    const expanded = expandedId === alert.id;
    const isResolved = alert.status === 'resolved';
    const isActiveEmergency = isEmergencyAlert(alert);
    const statusTone: 'emerald' | 'crimson' | 'amber' | 'neutral' = isResolved
      ? 'emerald'
      : isActiveEmergency
        ? 'crimson'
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
      <Card
        key={alert.id}
        as="article"
        padding="none"
        className={`overflow-hidden ${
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
              <span className="inline-flex items-center gap-1.5 font-mono text-xs text-sr-ink-muted tabular [overflow-wrap:anywhere]">
                {!alert.isRead && (
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0 rounded-full bg-sr-brand-text"
                  />
                )}
                <span>
                  {alert.isRead ? 'Read' : 'Unread'} ·{' '}
                  {new Date(alert.createdAt).toLocaleString()}
                </span>
              </span>
            </div>

            <h3 className="mt-3 text-base font-bold text-sr-ink [overflow-wrap:anywhere]">
              {capitalize(formatPlainLabel(alert.alertType))}
            </h3>

            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-sr-ink-secondary">
              <span className="inline-flex items-center gap-1.5">
                {delivery.isSuccess ? (
                  <CircleCheck className="h-3.5 w-3.5 shrink-0 text-sr-success" aria-hidden="true" />
                ) : delivery.isFailure ? (
                  <CircleAlert
                    className="h-3.5 w-3.5 shrink-0 text-sr-emergency-text"
                    aria-hidden="true"
                  />
                ) : (
                  <Clock className="h-3.5 w-3.5 shrink-0 text-sr-ink-muted" aria-hidden="true" />
                )}
                <span
                  className={`min-w-0 [overflow-wrap:anywhere] ${
                    delivery.isFailure ? 'font-bold text-sr-emergency-text' : ''
                  }`}
                >
                  {delivery.label}
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-sr-ink-muted">
                Priority:{' '}
                <strong className="font-semibold text-sr-ink">
                  {capitalize(formatPlainLabel(alert.severity))}
                </strong>
              </span>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {!isResolved && (
                  <Button
                    variant="primary"
                    disabled={busyId === alert.id}
                    icon={<Check className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => void resolve(alert.id)}
                  >
                    I’m safe · Resolve
                  </Button>
                )}
                <Button
                  variant="secondary"
                  aria-expanded={expanded}
                  onClick={() => setExpandedId(expanded ? null : alert.id)}
                >
                  {expanded ? 'Hide details' : 'Inspect details'}
                </Button>
              </div>

              <ContextMenu
                ariaLabel={`More actions for ${formatPlainLabel(alert.alertType)} alert`}
                disabled={busyId === alert.id}
                items={[
                  ...(!alert.isRead
                    ? [
                        {
                          label: 'Mark read',
                          onSelect: () => void markRead(alert.id),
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
              <div className="mt-4 space-y-3 rounded-[12px] border border-sr-border-subtle bg-sr-inset p-4 text-xs text-sr-ink-secondary">
                <div className="space-y-1 font-mono tabular">
                  <p className="[overflow-wrap:anywhere]">Alert ID: {alert.id}</p>
                  <p className="[overflow-wrap:anywhere]">
                    Coordinates: {formattedCoords ?? 'Location unknown (not shared)'}
                  </p>
                </div>

                <div className="space-y-2 border-t border-sr-border-subtle pt-3">
                  <p className="text-xs font-bold text-sr-ink">
                    Trusted Contact Delivery Status
                  </p>
                  {deliveries.length === 0 ? (
                    <p className="text-sr-ink-muted">
                      No contact delivery attempts recorded yet.
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {deliveries.map((d) => (
                        <li
                          key={d.id}
                          className="rounded-[10px] border border-sr-border-card bg-sr-surface px-3.5 py-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex min-w-0 items-center gap-1.5 font-bold text-sr-ink [overflow-wrap:anywhere]">
                              <Mail
                                className="h-3.5 w-3.5 shrink-0 text-sr-ink-muted"
                                aria-hidden="true"
                              />
                              <span>
                                {d.contactName} · {capitalize(formatPlainLabel(d.channel))} (
                                {d.provider})
                              </span>
                            </span>
                            <span className="font-mono text-xs text-sr-ink-secondary tabular [overflow-wrap:anywhere]">
                              {capitalize(formatPlainLabel(d.status))} · {d.attempts}/
                              {d.maxAttempts} attempts
                            </span>
                          </div>
                          {d.providerMessageId && (
                            <p className="mt-1 font-mono text-xs text-sr-ink-muted [overflow-wrap:anywhere]">
                              Message ID: {d.providerMessageId}
                            </p>
                          )}
                          {d.failureReason && (
                            <p className="mt-1 flex items-center gap-1.5 text-xs font-bold text-sr-emergency-text [overflow-wrap:anywhere]">
                              <CircleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>Failure: {formatPlainLabel(d.failureReason)}</span>
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {(mapsUrl || alert.responseToken) && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {mapsUrl && (
                      <a
                        href={mapsUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="sr-press inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[10px] border-[1.5px] border-sr-border-control bg-sr-surface px-3.5 py-2 text-sm font-bold text-sr-ink transition-[background-color,border-color,transform] hover:bg-sr-inset"
                      >
                        <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Open coordinates on map</span>
                      </a>
                    )}
                    {alert.responseToken && (
                      <a
                        href={`/respond/${encodeURIComponent(alert.responseToken)}`}
                        className="sr-press inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[10px] border-[1.5px] border-sr-border-control bg-sr-surface px-3.5 py-2 text-sm font-bold text-sr-ink transition-[background-color,border-color,transform] hover:bg-sr-inset"
                      >
                        <span>Open trusted contact view</span>
                      </a>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </SwipeRow>
      </Card>
    );
  }

  return (
    <PullToRefresh onRefresh={() => resource.reload()}>
      <section className="space-y-6" aria-label="Safety alerts">
        {unresolvedAlerts.length > 0 && (
          <div className="space-y-3.5">
            <SectionHeader
              eyebrow="Needs attention"
              title="Unresolved alerts"
              description="Confirm you are safe to resolve an active alert."
            />
            <div className="space-y-3.5">{unresolvedAlerts.map(renderAlertCard)}</div>
          </div>
        )}

        {resolvedAlerts.length > 0 && (
          <div className="space-y-3.5">
            <SectionHeader eyebrow="History" title="Resolved alerts" />
            <div className="space-y-3.5">{resolvedAlerts.map(renderAlertCard)}</div>
          </div>
        )}

        {resource.error && (
          <p
            role="alert"
            className="flex items-center justify-center gap-1.5 text-center text-xs font-bold text-sr-emergency-text"
          >
            <CircleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{resource.error}</span>
          </p>
        )}

        {resource.hasMore && (
          <div className="flex justify-center pt-1">
            <Button
              variant="secondary"
              loading={resource.loadingMore}
              onClick={() => void resource.loadMore()}
            >
              {resource.loadingMore ? 'Loading more…' : 'Load more alerts'}
            </Button>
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
