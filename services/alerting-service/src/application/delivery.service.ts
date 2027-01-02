import crypto from 'node:crypto';
import {
  PrometheusHistogram,
  PrometheusLabeledCounter,
  SOS_DELIVERY_LATENCY_BUCKETS_SECONDS,
  type OtelTelemetry,
} from '@saferoam/contracts';
import {
  summarizeAlertDeliveries,
  type AlertDeliveryRecord,
  type AlertDeliveryRepository,
  type AlertRecord,
  type AlertRepository,
  type DeliveryChannel,
  type DeliveryStatus,
  type DeliverySummary,
} from '../domain/models.js';
import {
  ProviderDeliveryError,
  type NotificationProvider,
  type NotificationProviderRegistry,
} from '../infrastructure/providers.js';
import { renderNotificationTemplate } from '../templates/notification-templates.js';

export interface ContactNotificationTarget {
  readonly id: string | null;
  readonly contactName: string;
  readonly contactPhone: string | null;
  readonly contactEmail: string | null;
  readonly fcmToken: string | null;
  readonly priorityLevel: number;
}

export interface AlertNotificationTargets {
  readonly userName: string;
  readonly userEmail: string | null;
  readonly userPhone: string | null;
  readonly userFcmToken: string | null;
  readonly contacts: readonly ContactNotificationTarget[];
}

export interface NotificationTargetResolver {
  resolveForUser(userId: string, traceparent?: string): Promise<AlertNotificationTargets>;
}

export interface HttpIdentityTargetResolverOptions {
  readonly identityServiceUrl: string;
  readonly internalAuthSecret: string;
  readonly timeoutMs?: number;
  readonly fetchImpl?: typeof fetch;
}

/**
 * Queries identity-service's internal notification-targets endpoint over mTLS/internal token
 * to fetch active trusted contacts and user metadata for alert dispatch.
 */
export class HttpIdentityTargetResolver implements NotificationTargetResolver {
  private readonly baseUrl: string;
  private readonly internalAuthSecret: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: HttpIdentityTargetResolverOptions) {
    this.baseUrl = options.identityServiceUrl.replace(/\/+$/, '');
    this.internalAuthSecret = options.internalAuthSecret;
    this.timeoutMs = options.timeoutMs ?? 5_000;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  public async resolveForUser(userId: string, traceparent?: string): Promise<AlertNotificationTargets> {
    const headers: Record<string, string> = {
      'x-saferoam-internal-token': this.internalAuthSecret,
    };
    if (traceparent) {
      headers.traceparent = traceparent;
    }

    const targetsUrl = `${this.baseUrl}/internal/v1/users/${encodeURIComponent(userId)}/notification-targets`;
    const res = await this.fetchImpl(targetsUrl, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (res.ok) {
      const json = (await res.json()) as {
        data?: {
          userName?: string;
          userEmail?: string | null;
          userPhone?: string | null;
          fcmToken?: string | null;
          contacts?: Array<{
            id: string;
            contactName: string;
            contactPhone: string | null;
            contactEmail: string | null;
            fcmToken?: string | null;
            priorityLevel?: number;
          }>;
        };
      };
      const payload = json.data;
      return {
        userName: payload?.userName || 'SafeRoam user',
        userEmail: payload?.userEmail ?? null,
        userPhone: payload?.userPhone ?? null,
        userFcmToken: payload?.fcmToken ?? null,
        contacts: (payload?.contacts ?? []).map((c) => ({
          id: c.id ?? null,
          contactName: c.contactName,
          contactPhone: c.contactPhone ?? null,
          contactEmail: c.contactEmail ?? null,
          fcmToken: c.fcmToken ?? null,
          priorityLevel: c.priorityLevel ?? 1,
        })),
      };
    }

    // Backwards-compatible fallback to /internal/v1/contacts/:userId if needed
    const fallbackUrl = `${this.baseUrl}/internal/v1/contacts/${encodeURIComponent(userId)}`;
    const fallbackRes = await this.fetchImpl(fallbackUrl, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!fallbackRes.ok) {
      throw new Error(`Identity service contact lookup failed (HTTP ${fallbackRes.status}).`);
    }
    const fallbackJson = (await fallbackRes.json()) as {
      data?: Array<{
        id: string;
        contactName: string;
        contactPhone: string | null;
        contactEmail: string | null;
        priorityLevel?: number;
      }>;
    };
    return {
      userName: 'SafeRoam user',
      userEmail: null,
      userPhone: null,
      userFcmToken: null,
      contacts: (fallbackJson.data ?? []).map((c) => ({
        id: c.id ?? null,
        contactName: c.contactName,
        contactPhone: c.contactPhone ?? null,
        contactEmail: c.contactEmail ?? null,
        fcmToken: null,
        priorityLevel: c.priorityLevel ?? 1,
      })),
    };
  }
}

export interface DeliveryReceiptInput {
  readonly provider: string;
  readonly providerMessageId?: string;
  readonly deliveryId?: string;
  readonly status: 'sent' | 'delivered' | 'failed' | 'bounced';
  readonly failureReason?: string | null;
}

export interface DeliveryOrchestratorOptions {
  readonly maxAttempts?: number;
  readonly retryBaseDelayMs?: number;
  readonly retryMaxDelayMs?: number;
  readonly publicAppUrl?: string;
  readonly telemetry?: OtelTelemetry;
  readonly logger?: {
    info: (msg: string, fields?: Record<string, unknown>) => void;
    warn: (msg: string, fields?: Record<string, unknown>) => void;
    error: (msg: string, fields?: Record<string, unknown>) => void;
  };
}

export interface DeliveryOrchestratorStats {
  readonly sentTotal: number;
  readonly deliveredReceiptsTotal: number;
  readonly retriedTotal: number;
  readonly failedTotal: number;
  readonly fallbackTriggeredTotal: number;
}

interface ChannelCandidate {
  readonly channel: DeliveryChannel;
  readonly destination: string;
}

const CHANNEL_PRIORITY: readonly DeliveryChannel[] = ['sms', 'push', 'email'];

function extractContactChannels(contact: ContactNotificationTarget): ChannelCandidate[] {
  const candidates: ChannelCandidate[] = [];
  for (const ch of CHANNEL_PRIORITY) {
    if (ch === 'sms' && contact.contactPhone?.trim()) {
      candidates.push({ channel: 'sms', destination: contact.contactPhone.trim() });
    } else if (ch === 'push' && contact.fcmToken?.trim()) {
      candidates.push({ channel: 'push', destination: contact.fcmToken.trim() });
    } else if (ch === 'email' && contact.contactEmail?.trim()) {
      candidates.push({ channel: 'email', destination: contact.contactEmail.trim() });
    }
  }
  return candidates;
}

export class AlertDeliveryOrchestrator {
  private readonly maxAttempts: number;
  private readonly retryBaseDelayMs: number;
  private readonly retryMaxDelayMs: number;
  private readonly publicAppUrl: string;
  private readonly responseTokens = new Map<string, string>();
  private readonly contactPlans = new Map<string, ContactNotificationTarget[]>();
  private readonly stats = {
    sentTotal: 0,
    deliveredReceiptsTotal: 0,
    retriedTotal: 0,
    failedTotal: 0,
    fallbackTriggeredTotal: 0,
  };
  private readonly sosDeliveryLatency = new PrometheusHistogram(
    'saferoam_sos_delivery_latency_seconds',
    'End-to-end latency in seconds from alert creation to notification provider dispatch/delivery',
    SOS_DELIVERY_LATENCY_BUCKETS_SECONDS
  );
  private readonly notificationFailures = new PrometheusLabeledCounter(
    'saferoam_notification_failures_total',
    'Total notification delivery failures partitioned by channel, provider, and reason class'
  );

  constructor(
    private readonly alertRepo: AlertRepository,
    private readonly deliveryRepo: AlertDeliveryRepository,
    private readonly providers: NotificationProviderRegistry,
    private readonly targetResolver: NotificationTargetResolver | null,
    private readonly options: DeliveryOrchestratorOptions = {}
  ) {
    this.maxAttempts = Math.max(1, options.maxAttempts ?? 3);
    this.retryBaseDelayMs = Math.max(0, options.retryBaseDelayMs ?? 1_000);
    this.retryMaxDelayMs = Math.max(this.retryBaseDelayMs, options.retryMaxDelayMs ?? 30_000);
    this.publicAppUrl = (
      options.publicAppUrl ??
      process.env.PUBLIC_APP_URL ??
      process.env.FRONTEND_URL ??
      'https://saferoam.app'
    ).replace(/\/+$/, '');
  }

  public getStats(): DeliveryOrchestratorStats {
    return { ...this.stats };
  }

  public getMetricLines(): string[] {
    return [
      ...this.sosDeliveryLatency.toPrometheusLines(),
      ...this.notificationFailures.toPrometheusLines(),
    ];
  }

  private observeAlertLatency(alert: AlertRecord, channel: DeliveryChannel, status: DeliveryStatus): void {
    const createdMs = Date.parse(alert.createdAt);
    if (!Number.isFinite(createdMs)) return;
    const elapsedSeconds = Math.max(0, (Date.now() - createdMs) / 1000);
    this.sosDeliveryLatency.observe(elapsedSeconds, { channel, status });
  }

  private getProvider(channel: DeliveryChannel): NotificationProvider | undefined {
    return this.providers[channel];
  }

  private buildResponseUrl(alertId: string): string {
    const token = this.responseTokens.get(alertId);
    return token
      ? `${this.publicAppUrl}/respond/${encodeURIComponent(token)}`
      : `${this.publicAppUrl}/alerts`;
  }

  private buildNotificationContent(
    alert: AlertRecord,
    contactName: string,
    escalationLevel = 1
  ): {
    subject: string;
    body: string;
    htmlBody?: string;
    responseUrl: string;
  } {
    const responseUrl = this.buildResponseUrl(alert.id);
    const hasCoords =
      alert.lastLat != null &&
      alert.lastLng != null &&
      String(alert.lastLat).trim() !== '' &&
      String(alert.lastLng).trim() !== '' &&
      Number.isFinite(Number(alert.lastLat)) &&
      Number.isFinite(Number(alert.lastLng));

    const templateId =
      alert.isCovert || alert.alertType === 'duress_login'
        ? 'covert_duress_alert'
        : alert.alertType === 'missed_checkin'
          ? 'checkin_missed'
          : 'emergency_alert';

    const rendered = renderNotificationTemplate(templateId, 'email', {
      recipientName: contactName,
      userName: alert.userName,
      alertType: alert.alertType,
      severity: alert.severity,
      escalationLevel,
      responseUrl,
      lastLat: hasCoords ? String(alert.lastLat) : null,
      lastLng: hasCoords ? String(alert.lastLng) : null,
    });
    return {
      subject: rendered.subject,
      body: rendered.text,
      htmlBody: rendered.html,
      responseUrl,
    };
  }

  private orderAndFilterContacts(
    contacts: readonly ContactNotificationTarget[],
    alert: AlertRecord
  ): ContactNotificationTarget[] {
    const baseSorted = [...contacts].sort((a, b) => a.priorityLevel - b.priorityLevel);
    const targetIds = alert.targetContactIds;
    if (!targetIds || targetIds.length === 0) {
      return baseSorted;
    }

    const byId = new Map<string, ContactNotificationTarget>();
    for (const c of baseSorted) {
      if (c.id) byId.set(c.id, c);
    }

    const ordered: ContactNotificationTarget[] = [];
    const included = new Set<string>();
    for (const id of targetIds) {
      const found = byId.get(id);
      if (found && !included.has(id)) {
        ordered.push(found);
        included.add(id);
      }
    }

    // For missed check-ins, respect the exact subset of contacts selected by the user on the check-in.
    if (alert.alertType === 'missed_checkin') {
      return ordered;
    }

    // For SOS / anomaly alerts, prioritize policy contactOrder first, then remaining active contacts.
    for (const c of baseSorted) {
      if (!c.id || !included.has(c.id)) {
        ordered.push(c);
      }
    }
    return ordered;
  }

  private selectContactsForEscalationLevel(
    orderedContacts: readonly ContactNotificationTarget[],
    alert: AlertRecord,
    escalationLevel: number
  ): ContactNotificationTarget[] {
    if (orderedContacts.length === 0) return [];
    if (!alert.stagedEscalation) {
      return [...orderedContacts];
    }
    if (escalationLevel <= orderedContacts.length) {
      return [orderedContacts[escalationLevel - 1]!];
    }
    return [...orderedContacts];
  }

  /**
   * Resolves trusted contacts for an alert and initiates delivery for the given escalation level
   * (default Level 1) on each selected contact's highest-priority available channel.
   */
  public async dispatchForAlert(
    alert: AlertRecord,
    responseToken?: string,
    traceparent?: string
  ): Promise<{ deliveries: AlertDeliveryRecord[]; summary: DeliverySummary }> {
    if (responseToken) {
      this.responseTokens.set(alert.id, responseToken);
    }
    return this.dispatchEscalationLevel(alert, alert.escalationLevel || 1, traceparent);
  }

  public async dispatchEscalationLevel(
    alert: AlertRecord,
    escalationLevel: number,
    traceparent?: string
  ): Promise<{ deliveries: AlertDeliveryRecord[]; summary: DeliverySummary }> {
    if (!this.targetResolver) {
      const existing = await this.deliveryRepo.listByAlertId(alert.id);
      return { deliveries: existing, summary: summarizeAlertDeliveries(existing) };
    }

    let targets: AlertNotificationTargets;
    try {
      targets = await this.targetResolver.resolveForUser(alert.userId, traceparent);
    } catch (err) {
      this.options.logger?.error('Failed to resolve trusted contacts for alert delivery', {
        alertId: alert.id,
        userId: alert.userId,
        escalationLevel,
        error: err instanceof Error ? err.message : String(err),
      });
      const existing = await this.deliveryRepo.listByAlertId(alert.id);
      return { deliveries: existing, summary: summarizeAlertDeliveries(existing) };
    }

    const effectiveAlert: AlertRecord =
      targets.userName && alert.userName === 'SafeRoam user'
        ? { ...alert, userName: targets.userName }
        : alert;

    const sanitizedContacts: ContactNotificationTarget[] = effectiveAlert.isCovert
      ? targets.contacts.map((c) => ({
          ...c,
          // Covert duress alerts must NEVER push to the coerced user's own device token
          fcmToken:
            c.fcmToken && targets.userFcmToken && c.fcmToken === targets.userFcmToken
              ? null
              : c.fcmToken,
        }))
      : [...targets.contacts];

    const orderedContacts = this.orderAndFilterContacts(sanitizedContacts, effectiveAlert);
    this.contactPlans.set(alert.id, orderedContacts);

    const existingDeliveries = await this.deliveryRepo.listByAlertId(alert.id);
    const levelContacts = this.selectContactsForEscalationLevel(
      orderedContacts,
      effectiveAlert,
      escalationLevel
    );

    const contactKey = (c: { contactId?: string | null; destination?: string }) =>
      c.contactId?.trim() || c.destination?.trim() || '';

    for (const contact of levelContacts) {
      const candidates = extractContactChannels(contact);
      if (candidates.length === 0) continue;
      const primary = candidates[0]!;
      const key = contactKey({ contactId: contact.id, destination: primary.destination });
      const matchingExisting = existingDeliveries.filter(
        (d) =>
          (d.escalationLevel ?? 1) === escalationLevel &&
          contactKey({ contactId: d.contactId, destination: d.destination }) === key
      );

      // Never resend to a contact already accepted by a provider, delivered, or actively retrying.
      if (
        matchingExisting.some(
          (d) =>
            d.status === 'sent' ||
            d.status === 'delivered' ||
            d.status === 'retrying' ||
            d.status === 'failed'
        )
      ) {
        continue;
      }

      // Resume an existing queued record created before a crash rather than duplicating it.
      const resumable = matchingExisting.find((d) => d.status === 'queued' && d.attempts === 0);
      if (resumable) {
        await this.attemptDelivery(resumable, effectiveAlert, traceparent);
        continue;
      }

      const now = new Date().toISOString();
      const provider = this.getProvider(primary.channel);
      const record: AlertDeliveryRecord = {
        id: crypto.randomUUID(),
        alertId: alert.id,
        contactId: contact.id,
        contactName: contact.contactName,
        channel: primary.channel,
        destination: primary.destination,
        provider: provider?.providerName ?? `unconfigured_${primary.channel}`,
        status: 'queued',
        escalationLevel,
        attempts: 0,
        maxAttempts: this.maxAttempts,
        providerMessageId: null,
        failureReason: null,
        fallbackFromDeliveryId: null,
        nextAttemptAt: now,
        lastAttemptAt: null,
        sentAt: null,
        deliveredAt: null,
        createdAt: now,
        updatedAt: now,
      };
      const targetRecord = this.deliveryRepo.createOrGetPrimary
        ? (await this.deliveryRepo.createOrGetPrimary(record)).delivery
        : await this.deliveryRepo.create(record);
      await this.attemptDelivery(targetRecord, effectiveAlert, traceparent);
    }

    const finalDeliveries = await this.deliveryRepo.listByAlertId(alert.id);
    return {
      deliveries: finalDeliveries,
      summary: summarizeAlertDeliveries(finalDeliveries),
    };
  }

  /**
   * Sends a pre-deadline check-in reminder directly to the user on their first configured channel
   * (push -> sms -> email), falling back automatically if a channel fails.
   */
  public async dispatchCheckinReminder(input: {
    checkinId: string;
    userId: string;
    deadline: string;
    message: string | null;
    traceparent?: string;
  }): Promise<{
    sent: boolean;
    channel?: DeliveryChannel;
    provider?: string;
    providerMessageId?: string;
    failureReason?: string;
  }> {
    if (!this.targetResolver) {
      return { sent: false, failureReason: 'No identity target resolver configured.' };
    }

    let targets: AlertNotificationTargets;
    try {
      targets = await this.targetResolver.resolveForUser(input.userId, input.traceparent);
    } catch (err) {
      return {
        sent: false,
        failureReason: err instanceof Error ? err.message : String(err),
      };
    }

    const userChannels: ChannelCandidate[] = [];
    if (targets.userFcmToken?.trim()) {
      userChannels.push({ channel: 'push', destination: targets.userFcmToken.trim() });
    }
    if (targets.userPhone?.trim()) {
      userChannels.push({ channel: 'sms', destination: targets.userPhone.trim() });
    }
    if (targets.userEmail?.trim()) {
      userChannels.push({ channel: 'email', destination: targets.userEmail.trim() });
    }

    if (userChannels.length === 0) {
      return { sent: false, failureReason: 'User has no reachable reminder channel.' };
    }

    const responseUrl = `${this.publicAppUrl}/checkins`;

    let lastError = 'No configured notification provider available for check-in reminder.';
    for (const candidate of userChannels) {
      const provider = this.getProvider(candidate.channel);
      if (!provider || !provider.isConfigured()) {
        continue;
      }
      const rendered = renderNotificationTemplate(
        'checkin_reminder',
        candidate.channel === 'email' ? 'email' : 'sms',
        {
          recipientName: targets.userName,
          deadline: input.deadline,
          message: input.message,
          responseUrl,
        }
      );
      try {
        const res = await provider.send({
          deliveryId: `reminder_${input.checkinId}_${candidate.channel}`,
          alertId: input.checkinId,
          destination: candidate.destination,
          contactName: targets.userName,
          subject: rendered.subject,
          body: rendered.text,
          htmlBody: rendered.html,
          responseUrl,
          data: {
            type: 'checkin_reminder',
            checkinId: input.checkinId,
            deadline: input.deadline,
          },
        });
        return {
          sent: true,
          channel: candidate.channel,
          provider: res.provider,
          providerMessageId: res.providerMessageId,
        };
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
    }

    return { sent: false, failureReason: lastError };
  }

  /**
   * Executes one delivery attempt, recording provider message ID, retry schedule, or
   * triggering automatic channel fallback when retries are exhausted or errors are permanent.
   */
  public async attemptDelivery(
    delivery: AlertDeliveryRecord,
    alertOverride?: AlertRecord,
    traceparent?: string
  ): Promise<AlertDeliveryRecord> {
    if (delivery.status === 'sent' || delivery.status === 'delivered') {
      return delivery;
    }

    // Atomically claim with an expiring lease so two concurrent alerting-service
    // instances (or retry workers) can never send the same delivery row twice.
    if (this.deliveryRepo.claimForAttempt) {
      const claimed = await this.deliveryRepo.claimForAttempt(delivery.id, 30_000);
      if (!claimed) {
        return (await this.deliveryRepo.findById(delivery.id)) ?? delivery;
      }
      delivery = claimed;
    }

    const alert = alertOverride ?? (await this.alertRepo.findById(delivery.alertId));
    if (!alert) {
      return delivery;
    }

    const now = new Date().toISOString();
    const provider = this.getProvider(delivery.channel);
    const nextAttempts = delivery.attempts + 1;
    const providerLabel = provider?.providerName ?? `unconfigured_${delivery.channel}`;

    const span = this.options.telemetry?.startSpan('alert.delivery.attempt', {
      parentTraceparent: traceparent,
      kind: 'CLIENT',
      attributes: {
        'saferoam.channel': delivery.channel,
        'saferoam.provider': providerLabel,
        'saferoam.alert_type': alert.alertType,
        'saferoam.severity': alert.severity,
        'saferoam.attempt': nextAttempts,
        'saferoam.escalation_level': delivery.escalationLevel ?? 1,
      },
    });

    if (!provider || !provider.isConfigured()) {
      const reason = `No configured ${delivery.channel} provider available.`;
      const failed: AlertDeliveryRecord = {
        ...delivery,
        attempts: nextAttempts,
        status: 'failed',
        failureReason: reason,
        lastAttemptAt: now,
        updatedAt: now,
      };
      await this.deliveryRepo.update(failed);
      this.stats.failedTotal += 1;
      this.notificationFailures.inc({
        channel: delivery.channel,
        provider: providerLabel,
        reason_class: 'unconfigured',
      });
      span?.setAttribute('saferoam.delivery_status', 'failed');
      span?.setAttribute('saferoam.failure_reason_class', 'unconfigured');
      span?.setStatus('ERROR', reason);
      span?.end();
      await this.triggerFallbackIfAvailable(failed, alert);
      return failed;
    }

    const content = this.buildNotificationContent(
      alert,
      delivery.contactName,
      delivery.escalationLevel ?? 1
    );
    try {
      const result = await provider.send({
        deliveryId: delivery.id,
        alertId: alert.id,
        destination: delivery.destination,
        contactName: delivery.contactName,
        subject: content.subject,
        body: content.body,
        htmlBody: content.htmlBody,
        responseUrl: content.responseUrl,
        data: {
          alertType: alert.alertType,
          severity: alert.severity,
        },
      });

      const updated: AlertDeliveryRecord = {
        ...delivery,
        provider: result.provider,
        providerMessageId: result.providerMessageId,
        status: result.status,
        attempts: nextAttempts,
        failureReason: null,
        lastAttemptAt: now,
        sentAt: delivery.sentAt ?? now,
        deliveredAt: result.status === 'delivered' ? now : delivery.deliveredAt,
        updatedAt: now,
      };
      await this.deliveryRepo.update(updated);
      this.stats.sentTotal += 1;
      this.observeAlertLatency(alert, delivery.channel, result.status);
      if (result.status === 'delivered') {
        this.stats.deliveredReceiptsTotal += 1;
      }
      span?.setAttribute('saferoam.provider', result.provider);
      span?.setAttribute('saferoam.delivery_status', result.status);
      span?.setStatus('OK');
      span?.end();
      return updated;
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      const retryable = err instanceof ProviderDeliveryError ? err.retryable : true;
      const canRetry = retryable && nextAttempts < delivery.maxAttempts;

      if (canRetry) {
        const delayMs =
          this.retryBaseDelayMs > 0
            ? Math.min(this.retryMaxDelayMs, this.retryBaseDelayMs * 2 ** (nextAttempts - 1))
            : 0;
        const retrying: AlertDeliveryRecord = {
          ...delivery,
          provider: provider.providerName,
          attempts: nextAttempts,
          status: 'retrying',
          failureReason: reason,
          nextAttemptAt: new Date(Date.now() + delayMs).toISOString(),
          lastAttemptAt: now,
          updatedAt: now,
        };
        await this.deliveryRepo.update(retrying);
        this.stats.retriedTotal += 1;
        this.notificationFailures.inc({
          channel: delivery.channel,
          provider: provider.providerName,
          reason_class: 'retryable_error',
        });
        span?.setAttribute('saferoam.delivery_status', 'retrying');
        span?.setAttribute('saferoam.failure_reason_class', 'retryable_error');
        span?.setStatus('ERROR', 'Retryable delivery error');
        span?.end();
        this.options.logger?.warn('Alert delivery attempt failed; scheduled retry', {
          deliveryId: delivery.id,
          alertId: delivery.alertId,
          channel: delivery.channel,
          provider: provider.providerName,
          attempt: nextAttempts,
          maxAttempts: delivery.maxAttempts,
          error: reason,
        });
        return retrying;
      }

      const reasonClass = retryable ? 'retries_exhausted' : 'permanent_error';
      const failed: AlertDeliveryRecord = {
        ...delivery,
        provider: provider.providerName,
        attempts: nextAttempts,
        status: 'failed',
        failureReason: reason,
        lastAttemptAt: now,
        updatedAt: now,
      };
      await this.deliveryRepo.update(failed);
      this.stats.failedTotal += 1;
      this.notificationFailures.inc({
        channel: delivery.channel,
        provider: provider.providerName,
        reason_class: reasonClass,
      });
      span?.setAttribute('saferoam.delivery_status', 'failed');
      span?.setAttribute('saferoam.failure_reason_class', reasonClass);
      span?.setStatus('ERROR', reasonClass);
      span?.end();
      this.options.logger?.error('Alert delivery failed permanently; checking channel fallback', {
        deliveryId: delivery.id,
        alertId: delivery.alertId,
        channel: delivery.channel,
        provider: provider.providerName,
        attempts: nextAttempts,
        error: reason,
      });

      await this.triggerFallbackIfAvailable(failed, alert);
      return failed;
    }
  }

  /**
   * Finds the next untried channel for the same contact and dispatches a fallback delivery.
   */
  private async triggerFallbackIfAvailable(
    failedDelivery: AlertDeliveryRecord,
    alert: AlertRecord
  ): Promise<AlertDeliveryRecord | null> {
    let contacts = this.contactPlans.get(alert.id);
    if (!contacts && this.targetResolver) {
      try {
        const resolved = await this.targetResolver.resolveForUser(alert.userId);
        contacts = [...resolved.contacts].sort((a, b) => a.priorityLevel - b.priorityLevel);
        this.contactPlans.set(alert.id, contacts);
      } catch {
        return null;
      }
    }
    if (!contacts) return null;

    const contact = contacts.find(
      (c) =>
        (failedDelivery.contactId && c.id === failedDelivery.contactId) ||
        c.contactName === failedDelivery.contactName
    );
    if (!contact) return null;

    const existingForAlert = await this.deliveryRepo.listByAlertId(alert.id);
    const failedLevel = failedDelivery.escalationLevel ?? 1;
    const sameContactDeliveries = existingForAlert.filter(
      (d) =>
        (d.escalationLevel ?? 1) === failedLevel &&
        (failedDelivery.contactId
          ? d.contactId === failedDelivery.contactId
          : d.contactName === failedDelivery.contactName)
    );

    // Do not fall back if another channel already succeeded or is actively retrying for this contact at this level
    if (
      sameContactDeliveries.some(
        (d) => d.status === 'delivered' || d.status === 'sent' || d.status === 'queued' || d.status === 'retrying'
      )
    ) {
      return null;
    }

    const triedChannels = new Set(sameContactDeliveries.map((d) => d.channel));
    const candidates = extractContactChannels(contact);
    const nextCandidate = candidates.find((c) => !triedChannels.has(c.channel));
    if (!nextCandidate) {
      return null;
    }

    const now = new Date().toISOString();
    const provider = this.getProvider(nextCandidate.channel);
    const fallbackRecord: AlertDeliveryRecord = {
      id: crypto.randomUUID(),
      alertId: alert.id,
      contactId: contact.id,
      contactName: contact.contactName,
      channel: nextCandidate.channel,
      destination: nextCandidate.destination,
      provider: provider?.providerName ?? `unconfigured_${nextCandidate.channel}`,
      status: 'queued',
      escalationLevel: failedLevel,
      attempts: 0,
      maxAttempts: this.maxAttempts,
      providerMessageId: null,
      failureReason: null,
      fallbackFromDeliveryId: failedDelivery.id,
      nextAttemptAt: now,
      lastAttemptAt: null,
      sentAt: null,
      deliveredAt: null,
      createdAt: now,
      updatedAt: now,
    };

    await this.deliveryRepo.create(fallbackRecord);
    this.stats.fallbackTriggeredTotal += 1;
    this.options.logger?.info('Triggering alert delivery channel fallback', {
      alertId: alert.id,
      fromDeliveryId: failedDelivery.id,
      fromChannel: failedDelivery.channel,
      toDeliveryId: fallbackRecord.id,
      toChannel: fallbackRecord.channel,
    });

    return this.attemptDelivery(fallbackRecord, alert);
  }

  /**
   * Processes an asynchronous delivery receipt (Twilio StatusCallback, SendGrid webhook,
   * or internal receipt). Automatically triggers channel fallback if a carrier reports failure/bounce.
   */
  public async processDeliveryReceipt(
    receipt: DeliveryReceiptInput
  ): Promise<{ updated: boolean; delivery: AlertDeliveryRecord | null }> {
    let existing: AlertDeliveryRecord | null = null;
    if (receipt.deliveryId) {
      existing = await this.deliveryRepo.findById(receipt.deliveryId);
    }
    if (!existing && receipt.providerMessageId) {
      existing = await this.deliveryRepo.findByProviderMessageId(
        receipt.provider,
        receipt.providerMessageId
      );
    }
    if (!existing) {
      return { updated: false, delivery: null };
    }

    // Never downgrade an already-delivered receipt
    if (existing.status === 'delivered' && receipt.status !== 'delivered') {
      return { updated: false, delivery: existing };
    }

    const now = new Date().toISOString();
    const nextStatus: DeliveryStatus = receipt.status;
    const updated: AlertDeliveryRecord = {
      ...existing,
      status: nextStatus,
      failureReason:
        nextStatus === 'failed' || nextStatus === 'bounced'
          ? receipt.failureReason || existing.failureReason || `Provider reported ${nextStatus}`
          : null,
      sentAt: existing.sentAt ?? (nextStatus === 'sent' || nextStatus === 'delivered' ? now : null),
      deliveredAt: nextStatus === 'delivered' ? (existing.deliveredAt ?? now) : existing.deliveredAt,
      updatedAt: now,
    };
    await this.deliveryRepo.update(updated);

    if (nextStatus === 'delivered' && existing.status !== 'delivered') {
      this.stats.deliveredReceiptsTotal += 1;
      const alert = await this.alertRepo.findById(updated.alertId);
      if (alert) {
        this.observeAlertLatency(alert, updated.channel, 'delivered');
      }
    }

    if (nextStatus === 'failed' || nextStatus === 'bounced') {
      this.stats.failedTotal += 1;
      this.notificationFailures.inc({
        channel: updated.channel,
        provider: updated.provider,
        reason_class: nextStatus === 'bounced' ? 'provider_receipt_bounced' : 'provider_receipt_failed',
      });
      const alert = await this.alertRepo.findById(updated.alertId);
      if (alert) {
        await this.triggerFallbackIfAvailable(updated, alert);
      }
    }

    return { updated: true, delivery: updated };
  }

  public async retryDueDeliveries(limit = 25): Promise<{ processed: number }> {
    const due = await this.deliveryRepo.listDueRetries(limit);
    let processed = 0;
    for (const item of due) {
      await this.attemptDelivery(item);
      processed += 1;
    }
    return { processed };
  }
}

export class DeliveryRetryWorker {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private flushing: Promise<{ processed: number }> | null = null;

  constructor(
    private readonly orchestrator: AlertDeliveryOrchestrator,
    private readonly pollIntervalMs = 2_000,
    private readonly batchSize = 25
  ) {}

  public isRunning(): boolean {
    return this.running;
  }

  public async flushOnce(): Promise<{ processed: number }> {
    if (this.flushing) return this.flushing;
    this.flushing = this.orchestrator.retryDueDeliveries(this.batchSize).finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  public start(): void {
    if (this.running) return;
    this.running = true;
    this.timer = setInterval(() => {
      void this.flushOnce().catch(() => undefined);
    }, this.pollIntervalMs);
    this.timer.unref?.();
  }

  public stop(): void {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
