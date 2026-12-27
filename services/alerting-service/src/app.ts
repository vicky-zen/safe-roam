import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import {
  adminAlertsQuerySchema,
  adminEscalationsQuerySchema,
  adminResolveAlertBodySchema,
  alertsListQuerySchema,
  createMicroserviceServer,
  deliveryReceiptBodySchema,
  emergencyAcknowledgeBodySchema,
  escalationPolicyBodySchema,
  InMemoryOutbox,
  internalAdminAlertEmailBodySchema,
  internalSendTransactionalEmailBodySchema,
  internalSendVerificationBodySchema,
  KAFKA_TOPICS,
  KafkaEventConsumer,
  KafkaEventPublisher,
  OutboxRelayWorker,
  parseKafkaBrokers,
  parseQueryWithSchema,
  parseWithSchema,
  PayloadTooLargeError,
  resolveInternalServiceSecret,
  sendGridWebhookBodySchema,
  toDeadLetterTopic,
  triggerAlertBodySchema,
  UnauthorizedError,
  ValidationError,
  type DeadLetterPublisher,
  type EventBusPublisher,
  type EventConsumer,
  type EventConsumerHandler,
  type EventConsumerOptions,
  type OutboxStore,
  type SqlExecutor,
} from '@saferoam/contracts';
import { AlertingApplicationService } from './application/alerting.service.js';
import {
  AlertDeliveryOrchestrator,
  DeliveryRetryWorker,
  HttpIdentityTargetResolver,
  type NotificationTargetResolver,
} from './application/delivery.service.js';
import { AlertEscalationScheduler } from './application/escalation-scheduler.js';
import {
  parseEscalationIntervalsSeconds,
  type AlertDeliveryRepository,
  type AlertRepository,
  type DeadLetterRepository,
  type EscalationPolicyRepository,
} from './domain/models.js';
import {
  createNotificationProvidersFromEnv,
  verifySendGridWebhookSecret,
  verifyTwilioWebhookSignature,
  type NotificationProviderRegistry,
} from './infrastructure/providers.js';
import {
  InMemoryAlertDeliveryRepository,
  InMemoryAlertRepository,
  InMemoryDeadLetterRepository,
  InMemoryEscalationPolicyRepository,
} from './infrastructure/repositories.js';
import {
  ALL_NOTIFICATION_TEMPLATE_IDS,
  renderNotificationTemplate,
  type NotificationTemplateId,
  type TemplateChannel,
  type TemplateVariables,
} from './templates/notification-templates.js';

export interface AlertingAppOptions {
  readonly port?: number;
  readonly version?: string;
  readonly internalAuthSecret?: string;
  readonly repository?: AlertRepository;
  readonly deliveryRepository?: AlertDeliveryRepository;
  readonly policyRepository?: EscalationPolicyRepository;
  readonly outbox?: OutboxStore;
  readonly deadLetters?: DeadLetterRepository;
  readonly db?: SqlExecutor;
  readonly providers?: NotificationProviderRegistry;
  readonly targetResolver?: NotificationTargetResolver | null;
  readonly identityServiceUrl?: string;
  readonly publicAppUrl?: string;
  readonly twilioAuthToken?: string;
  readonly twilioStatusCallbackUrl?: string;
  readonly sendGridWebhookSecret?: string;
  readonly now?: () => number;
  readonly responseTokenTtlSeconds?: number;
  readonly escalationIntervalsSeconds?: readonly number[];
  readonly escalationStaged?: boolean;
  readonly escalationPollIntervalMs?: number;
  readonly autoStartEscalationScheduler?: boolean;
  readonly deliveryMaxAttempts?: number;
  readonly deliveryRetryBaseDelayMs?: number;
  readonly deliveryRetryMaxDelayMs?: number;
  readonly deliveryRetryPollIntervalMs?: number;
  readonly publisher?: EventBusPublisher & Partial<DeadLetterPublisher>;
  readonly consumerFactory?: (
    options: EventConsumerOptions,
    handler: EventConsumerHandler
  ) => EventConsumer;
  readonly kafkaBrokers?: readonly string[];
  readonly consumerGroupId?: string;
  readonly outboxPollIntervalMs?: number;
  readonly outboxMaxAttempts?: number;
  readonly outboxBaseBackoffMs?: number;
  readonly outboxMaxBackoffMs?: number;
  readonly consumerMaxRetries?: number;
  readonly consumerRetryBaseDelayMs?: number;
  readonly consumerRetryMaxDelayMs?: number;
  readonly autoStartWorkers?: boolean;
  readonly otelEndpoint?: string;
  readonly otelFetchImpl?: typeof fetch;
}

const MAX_WEBHOOK_BYTES = 65_536;

async function readRawTextBody(req: IncomingMessage, maxBytes = MAX_WEBHOOK_BYTES): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
    total += buf.length;
    if (total > maxBytes) {
      throw new PayloadTooLargeError(`Webhook payload exceeds limit of ${maxBytes} bytes.`);
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function mapTwilioStatus(
  raw: string | undefined
): 'sent' | 'delivered' | 'failed' | 'bounced' | null {
  const normalized = (raw ?? '').trim().toLowerCase();
  if (normalized === 'delivered') return 'delivered';
  if (normalized === 'sent' || normalized === 'queued' || normalized === 'sending' || normalized === 'accepted') {
    return 'sent';
  }
  if (normalized === 'undelivered' || normalized === 'failed' || normalized === 'canceled') {
    return 'failed';
  }
  return null;
}

function mapSendGridEvent(
  raw: string | undefined
): 'sent' | 'delivered' | 'failed' | 'bounced' | null {
  const normalized = (raw ?? '').trim().toLowerCase();
  if (normalized === 'delivered') return 'delivered';
  if (normalized === 'processed') return 'sent';
  if (normalized === 'bounce' || normalized === 'dropped') return 'bounced';
  return null;
}

export function createAlertingApp(options: AlertingAppOptions = {}) {
  const port = options.port ?? parseInt(process.env.PORT ?? '4003', 10);
  const version = options.version ?? process.env.APP_VERSION ?? '2.0.0';
  const internalAuthSecret = resolveInternalServiceSecret(options.internalAuthSecret);
  const repository = options.repository ?? new InMemoryAlertRepository();
  const deliveryRepository = options.deliveryRepository ?? new InMemoryAlertDeliveryRepository();
  const policyRepository = options.policyRepository ?? new InMemoryEscalationPolicyRepository();
  const outbox = options.outbox ?? new InMemoryOutbox();
  const deadLetters = options.deadLetters ?? new InMemoryDeadLetterRepository();
  const providers = options.providers ?? createNotificationProvidersFromEnv(process.env);
  if (
    !options.providers &&
    process.env.NODE_ENV?.trim().toLowerCase() === 'production' &&
    (!providers.email || !providers.email.isConfigured())
  ) {
    throw new Error(
      'Missing required email provider configuration in production environment. Set SENDGRID_API_KEY + SENDGRID_FROM_EMAIL or SMTP_HOST + SMTP_FROM for verification and password-reset emails.'
    );
  }

  const identityUrl = (options.identityServiceUrl ?? process.env.IDENTITY_SERVICE_URL ?? '').trim();
  const targetResolver: NotificationTargetResolver | null =
    options.targetResolver !== undefined
      ? options.targetResolver
      : identityUrl
        ? new HttpIdentityTargetResolver({
            identityServiceUrl: identityUrl,
            internalAuthSecret,
          })
        : null;

  const twilioAuthToken = options.twilioAuthToken ?? process.env.TWILIO_AUTH_TOKEN ?? '';
  const twilioStatusCallbackUrl =
    options.twilioStatusCallbackUrl ?? process.env.TWILIO_STATUS_CALLBACK_URL ?? '';
  const sendGridWebhookSecret =
    options.sendGridWebhookSecret ?? process.env.SENDGRID_WEBHOOK_SECRET ?? '';

  const defaultEscalationIntervalsSeconds =
    options.escalationIntervalsSeconds ??
    parseEscalationIntervalsSeconds(process.env.ALERT_ESCALATION_INTERVALS_SECONDS);
  const defaultStagedEscalation =
    options.escalationStaged ?? process.env.ALERT_ESCALATION_STAGED === 'true';

  const configuredBrokers =
    options.kafkaBrokers !== undefined ? [...options.kafkaBrokers] : parseKafkaBrokers();
  const consumerGroupId =
    options.consumerGroupId ?? process.env.KAFKA_CONSUMER_GROUP ?? 'alerting-escalation-workers';

  const ownedKafkaPublisher =
    !options.publisher && configuredBrokers.length > 0
      ? new KafkaEventPublisher({ clientId: 'alerting-service', brokers: configuredBrokers })
      : null;
  const publisher: (EventBusPublisher & Partial<DeadLetterPublisher>) | null =
    options.publisher ?? ownedKafkaPublisher;

  let outboxRelay: OutboxRelayWorker | null = null;
  let consumer: EventConsumer | null = null;
  let deliveryRetryWorker: DeliveryRetryWorker | null = null;
  let deliveryOrchestrator: AlertDeliveryOrchestrator | null = null;
  let escalationScheduler: AlertEscalationScheduler | null = null;
  let consumerReconnectTimer: NodeJS.Timeout | null = null;
  let shuttingDown = false;

  const clearReconnectTimer = () => {
    if (consumerReconnectTimer) {
      clearTimeout(consumerReconnectTimer);
      consumerReconnectTimer = null;
    }
  };

  const stopWorkers = async () => {
    clearReconnectTimer();
    outboxRelay?.stop();
    deliveryRetryWorker?.stop();
    escalationScheduler?.stop();
    if (consumer) {
      await consumer.stop();
    }
  };

  let useCases!: AlertingApplicationService;

  const server = createMicroserviceServer(
    {
      serviceName: 'alerting-service',
      domain: 'safety',
      port,
      version,
      internalAuthSecret,
      otelEndpoint: options.otelEndpoint,
      otelFetchImpl: options.otelFetchImpl,
      readinessCheck: options.db ? () => options.db!.ping() : undefined,
      onShutdown: async () => {
        shuttingDown = true;
        await stopWorkers();
        if (ownedKafkaPublisher) {
          await ownedKafkaPublisher.disconnect();
        }
        if (options.db) {
          await options.db.close();
        }
      },
      customMetrics: () => {
        const lines: string[] = [];
        if (outboxRelay) {
          lines.push(...outboxRelay.getMetricLines('alerting-service'));
        }
        if (consumer) {
          const cStats = consumer.getStats();
          lines.push(
            `# HELP saferoam_consumer_processed_total Kafka events successfully processed`,
            `# TYPE saferoam_consumer_processed_total counter`,
            `saferoam_consumer_processed_total{service="alerting-service"} ${cStats.processedTotal}`,
            `# HELP saferoam_consumer_retried_total Kafka event handler retries`,
            `# TYPE saferoam_consumer_retried_total counter`,
            `saferoam_consumer_retried_total{service="alerting-service"} ${cStats.retriedTotal}`,
            `# HELP saferoam_consumer_dead_lettered_total Kafka events routed to dead-letter topic`,
            `# TYPE saferoam_consumer_dead_lettered_total counter`,
            `saferoam_consumer_dead_lettered_total{service="alerting-service"} ${cStats.deadLetteredTotal}`,
            `# HELP saferoam_consumer_transient_errors_total Kafka events left uncommitted due to transient outages`,
            `# TYPE saferoam_consumer_transient_errors_total counter`,
            `saferoam_consumer_transient_errors_total{service="alerting-service"} ${cStats.transientErrorsTotal}`
          );
        }
        if (deliveryOrchestrator) {
          const dStats = deliveryOrchestrator.getStats();
          lines.push(
            `# HELP saferoam_alert_deliveries_sent_total Trusted contact alert deliveries accepted by providers`,
            `# TYPE saferoam_alert_deliveries_sent_total counter`,
            `saferoam_alert_deliveries_sent_total{service="alerting-service"} ${dStats.sentTotal}`,
            `# HELP saferoam_alert_deliveries_delivered_receipts_total Confirmed delivery receipts received from providers`,
            `# TYPE saferoam_alert_deliveries_delivered_receipts_total counter`,
            `saferoam_alert_deliveries_delivered_receipts_total{service="alerting-service"} ${dStats.deliveredReceiptsTotal}`,
            `# HELP saferoam_alert_deliveries_failed_total Alert deliveries that failed or bounced`,
            `# TYPE saferoam_alert_deliveries_failed_total counter`,
            `saferoam_alert_deliveries_failed_total{service="alerting-service"} ${dStats.failedTotal}`,
            `# HELP saferoam_alert_deliveries_fallback_total Automatic channel fallbacks triggered after delivery failure`,
            `# TYPE saferoam_alert_deliveries_fallback_total counter`,
            `saferoam_alert_deliveries_fallback_total{service="alerting-service"} ${dStats.fallbackTriggeredTotal}`,
            ...deliveryOrchestrator.getMetricLines()
          );
        }
        if (escalationScheduler) {
          const eStats = escalationScheduler.getStats();
          lines.push(
            `# HELP saferoam_alert_escalations_total Unanswered alert escalations triggered by scheduler`,
            `# TYPE saferoam_alert_escalations_total counter`,
            `saferoam_alert_escalations_total{service="alerting-service"} ${eStats.escalationsTriggeredTotal}`
          );
        }
        return lines;
      },
    },
    async (ctx) => {
      // ── Internal mTLS endpoints ─────────────────────────────────
      if (ctx.method === 'POST' && ctx.pathname === '/internal/v1/alerts/trigger') {
        const body = parseWithSchema(triggerAlertBodySchema, await ctx.readJson(), 'alert trigger');
        const result = await useCases.triggerAlert(body, ctx.traceparent);
        ctx.sendJson(result.deduplicated ? 200 : 201, { success: true, data: result });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/internal/v1/alerts/deliveries/receipt') {
        const body = parseWithSchema(deliveryReceiptBodySchema, await ctx.readJson(), 'delivery receipt');
        const result = await useCases.processDeliveryReceipt({
          provider: body.provider,
          providerMessageId: body.providerMessageId,
          deliveryId: body.deliveryId,
          status: body.status,
          failureReason: body.failureReason ?? null,
        });
        ctx.sendJson(200, { success: true, data: result });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/internal/v1/outbox/pending') {
        ctx.sendJson(200, { success: true, data: await outbox.listPending(50, { includeScheduled: true }) });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/internal/v1/outbox/failed') {
        const failed = outbox.listFailed ? await outbox.listFailed(50) : [];
        ctx.sendJson(200, { success: true, data: failed });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/internal/v1/dlq') {
        ctx.sendJson(200, { success: true, data: await deadLetters.list(50) });
        return true;
      }

      const internalUserAlertsMatch = ctx.pathname.match(/^\/internal\/v1\/users\/([^/]+)\/alerts$/);
      if (ctx.method === 'GET' && internalUserAlertsMatch) {
        const query = parseQueryWithSchema(alertsListQuerySchema, ctx.query, 'alerts query');
        const page = await useCases.listUserAlertsPage(decodeURIComponent(internalUserAlertsMatch[1]!), {
          includeCovert: true,
          limit: query.limit,
          cursor: query.cursor,
          status: query.status,
        });
        ctx.sendJson(200, { success: true, data: page.items, meta: page.meta });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/internal/v1/admin/alerts') {
        const query = parseQueryWithSchema(adminAlertsQuerySchema, ctx.query, 'admin alerts query');
        const userId = ctx.query.get('userId')?.trim() || undefined;
        const includeLocation = ctx.query.get('includeLocation') === 'true';
        const page = await useCases.listAlertsForAdmin({
          status: query.status,
          userId,
          includeCovert: true,
          limit: query.limit,
          cursor: query.cursor,
          includeLocation,
        });
        ctx.sendJson(200, { success: true, data: page.items, meta: page.meta });
        return true;
      }

      const internalAdminGetAlertMatch = ctx.pathname.match(/^\/internal\/v1\/admin\/alerts\/([^/]+)$/);
      if (ctx.method === 'GET' && internalAdminGetAlertMatch) {
        const includeLocation = ctx.query.get('includeLocation') === 'true';
        const data = await useCases.getAlertForAdmin(
          decodeURIComponent(internalAdminGetAlertMatch[1]!),
          includeLocation
        );
        ctx.sendJson(200, { success: true, data });
        return true;
      }

      const internalAdminResolveAlertMatch = ctx.pathname.match(
        /^\/internal\/v1\/admin\/alerts\/([^/]+)\/resolve$/
      );
      if (ctx.method === 'PUT' && internalAdminResolveAlertMatch) {
        const body = parseWithSchema(
          adminResolveAlertBodySchema,
          await ctx.readJson().catch(() => ({})),
          'admin resolve alert'
        );
        const actorId = ctx.userId || (ctx.req.headers['x-saferoam-actor-id'] as string | undefined) || 'admin';
        const resolved = await useCases.resolveAlertForAdmin(
          decodeURIComponent(internalAdminResolveAlertMatch[1]!),
          actorId,
          body.note,
          ctx.traceparent
        );
        ctx.sendJson(200, { success: true, data: resolved });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/internal/v1/admin/escalations/active') {
        const query = parseQueryWithSchema(
          adminEscalationsQuerySchema,
          ctx.query,
          'admin escalations query'
        );
        const includeLocation = ctx.query.get('includeLocation') === 'true';
        const page = await useCases.listActiveEscalationsForAdmin({
          limit: query.limit,
          cursor: query.cursor,
          includeLocation,
        });
        ctx.sendJson(200, { success: true, data: page.items, meta: page.meta });
        return true;
      }

      const internalAdminEscalateMatch = ctx.pathname.match(
        /^\/internal\/v1\/admin\/escalations\/([^/]+)\/escalate$/
      );
      if (ctx.method === 'POST' && internalAdminEscalateMatch) {
        const actorId = ctx.userId || (ctx.req.headers['x-saferoam-actor-id'] as string | undefined) || 'admin';
        const escalated = await useCases.forceEscalateAlertForAdmin(
          decodeURIComponent(internalAdminEscalateMatch[1]!),
          actorId,
          ctx.traceparent
        );
        ctx.sendJson(200, { success: true, data: escalated });
        return true;
      }

      const internalAdminEscResolveMatch = ctx.pathname.match(
        /^\/internal\/v1\/admin\/escalations\/([^/]+)\/resolve$/
      );
      if (ctx.method === 'POST' && internalAdminEscResolveMatch) {
        const body = parseWithSchema(
          adminResolveAlertBodySchema,
          await ctx.readJson().catch(() => ({})),
          'admin resolve escalation'
        );
        const actorId = ctx.userId || (ctx.req.headers['x-saferoam-actor-id'] as string | undefined) || 'admin';
        const resolved = await useCases.resolveAlertForAdmin(
          decodeURIComponent(internalAdminEscResolveMatch[1]!),
          actorId,
          body.note,
          ctx.traceparent
        );
        ctx.sendJson(200, { success: true, data: resolved });
        return true;
      }

      // ── Isolated Verification & Transactional Notification Routes (never touch SOS queues) ──
      if (ctx.method === 'POST' && ctx.pathname === '/internal/v1/notifications/verification') {
        const body = parseWithSchema(
          internalSendVerificationBodySchema,
          await ctx.readJson(),
          'verification notification'
        );
        const provider = body.channel === 'email' ? providers.email : providers.sms;
        if (!provider || !provider.isConfigured()) {
          ctx.sendJson(200, {
            success: true,
            data: {
              status: 'not_configured',
              provider: provider?.providerName ?? 'none',
              channel: body.channel,
            },
          });
          return true;
        }

        const rendered = renderNotificationTemplate(
          'verification_code',
          body.channel === 'email' ? 'email' : 'sms',
          {
            code: body.code,
            recipientName: body.recipientName ?? 'SafeRoam user',
            expiryMinutes: 10,
          }
        );

        try {
          const dispatched = await provider.send({
            deliveryId: `verify-${body.eventKey}-${crypto.randomUUID()}`,
            alertId: body.eventKey,
            destination: body.target,
            contactName: body.recipientName ?? 'SafeRoam user',
            subject: rendered.subject,
            body: rendered.text,
            htmlBody: rendered.html,
            responseUrl: '',
          });
          ctx.sendJson(200, {
            success: true,
            data: {
              status: 'sent',
              provider: dispatched.provider,
              providerMessageId: dispatched.providerMessageId,
              channel: body.channel,
            },
          });
        } catch (err) {
          server.logger.warn('Verification delivery failed', {
            channel: body.channel,
            provider: provider.providerName,
            error: err instanceof Error ? err.message : String(err),
          });
          ctx.sendJson(200, {
            success: true,
            data: {
              status: 'failed',
              provider: provider.providerName,
              channel: body.channel,
            },
          });
        }
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/internal/v1/notifications/templated') {
        const raw = (await ctx.readJson()) as {
          templateId?: string;
          channel?: string;
          to?: string;
          recipientName?: string;
          eventKey?: string;
          variables?: TemplateVariables;
        };
        const templateId = String(raw.templateId ?? '').trim() as NotificationTemplateId;
        const channel = String(raw.channel ?? '').trim() as TemplateChannel;
        const destination = String(raw.to ?? '').trim();
        const eventKey = String(raw.eventKey ?? crypto.randomUUID()).trim();
        if (!ALL_NOTIFICATION_TEMPLATE_IDS.includes(templateId)) {
          throw new ValidationError(`Unknown notification templateId: ${templateId || '(empty)'}`);
        }
        if (channel !== 'email' && channel !== 'sms') {
          throw new ValidationError('channel must be "email" or "sms".');
        }
        if (!destination) {
          throw new ValidationError('to destination is required.');
        }

        const provider = channel === 'email' ? providers.email : providers.sms;
        if (!provider || !provider.isConfigured()) {
          ctx.sendJson(200, {
            success: true,
            data: {
              status: 'not_configured',
              provider: provider?.providerName ?? 'none',
              channel,
              templateId,
            },
          });
          return true;
        }

        const rendered = renderNotificationTemplate(templateId, channel, {
          ...(raw.variables ?? {}),
          recipientName: raw.recipientName ?? raw.variables?.recipientName ?? 'SafeRoam user',
        });

        try {
          const dispatched = await provider.send({
            deliveryId: `tpl-${templateId}-${eventKey}-${crypto.randomUUID()}`,
            alertId: eventKey,
            destination,
            contactName: String(raw.recipientName ?? 'SafeRoam user'),
            subject: rendered.subject,
            body: rendered.text,
            htmlBody: rendered.html,
            responseUrl: String(raw.variables?.responseUrl ?? ''),
          });
          ctx.sendJson(200, {
            success: true,
            data: {
              status: 'sent',
              provider: dispatched.provider,
              providerMessageId: dispatched.providerMessageId,
              channel,
              templateId,
            },
          });
        } catch (err) {
          server.logger.warn('Templated notification delivery failed', {
            templateId,
            channel,
            provider: provider.providerName,
            error: err instanceof Error ? err.message : String(err),
          });
          ctx.sendJson(200, {
            success: true,
            data: {
              status: 'failed',
              provider: provider.providerName,
              channel,
              templateId,
            },
          });
        }
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/internal/v1/notifications/templates') {
        ctx.sendJson(200, {
          success: true,
          data: { templates: ALL_NOTIFICATION_TEMPLATE_IDS },
        });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/internal/v1/notifications/transactional-email') {
        const body = parseWithSchema(
          internalSendTransactionalEmailBodySchema,
          await ctx.readJson(),
          'transactional email'
        );
        const emailProvider = providers.email;
        if (!emailProvider || !emailProvider.isConfigured()) {
          ctx.sendJson(200, {
            success: true,
            data: {
              status: 'not_configured',
              provider: emailProvider?.providerName ?? 'none',
            },
          });
          return true;
        }

        try {
          const dispatched = await emailProvider.send({
            deliveryId: `tx-email-${body.eventKey}-${crypto.randomUUID()}`,
            alertId: body.eventKey,
            destination: body.to,
            contactName: body.recipientName ?? 'SafeRoam user',
            subject: body.subject,
            body: body.textBody,
            responseUrl: '',
          });
          ctx.sendJson(200, {
            success: true,
            data: {
              status: 'sent',
              provider: dispatched.provider,
              providerMessageId: dispatched.providerMessageId,
            },
          });
        } catch (err) {
          server.logger.warn('Transactional email delivery failed', {
            provider: emailProvider.providerName,
            error: err instanceof Error ? err.message : String(err),
          });
          ctx.sendJson(200, {
            success: true,
            data: {
              status: 'failed',
              provider: emailProvider.providerName,
            },
          });
        }
        return true;
      }

      // ── Isolated Internal Admin Email Alert (never touches SOS delivery queues) ──
      if (ctx.method === 'POST' && ctx.pathname === '/internal/v1/notifications/admin-alert') {
        const body = parseWithSchema(
          internalAdminAlertEmailBodySchema,
          await ctx.readJson(),
          'admin alert email'
        );
        const emailProvider = providers.email;
        if (!emailProvider || !emailProvider.isConfigured()) {
          ctx.sendJson(200, {
            success: true,
            data: {
              status: 'not_configured',
              provider: emailProvider?.providerName ?? 'none',
              attemptedCount: body.recipients.length,
              sentCount: 0,
              failedCount: 0,
            },
          });
          return true;
        }

        let sentCount = 0;
        let failedCount = 0;
        await Promise.all(
          body.recipients.map(async (recipient) => {
            try {
              await emailProvider.send({
                deliveryId: `admin-alert-${body.eventKey}-${crypto.randomUUID()}`,
                alertId: body.eventKey,
                destination: recipient.email,
                contactName: recipient.name ?? 'Administrator',
                subject: body.subject,
                body: body.textBody,
                responseUrl: '',
              });
              sentCount += 1;
            } catch {
              failedCount += 1;
            }
          })
        );

        const status =
          failedCount === 0
            ? 'sent'
            : sentCount > 0
              ? 'partial_failure'
              : 'failed';
        ctx.sendJson(200, {
          success: true,
          data: {
            status,
            provider: emailProvider.providerName,
            attemptedCount: body.recipients.length,
            sentCount,
            failedCount,
          },
        });
        return true;
      }

      // ── Signed Provider Delivery Receipt Webhooks ───────────────
      if (ctx.method === 'POST' && ctx.pathname === '/notifications/webhooks/twilio') {
        const rawBody = await readRawTextBody(ctx.req);
        const searchParams = new URLSearchParams(rawBody);
        const params: Record<string, string> = {};
        for (const [k, v] of searchParams.entries()) {
          params[k] = v;
        }

        const signature = ctx.req.headers['x-twilio-signature'] as string | undefined;
        const proto =
          (ctx.req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim() ||
          'https';
        const host =
          (ctx.req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim() ||
          ctx.req.headers.host ||
          'localhost';
        const originalPath =
          (ctx.req.headers['x-forwarded-path'] as string | undefined) || ctx.req.url || ctx.pathname;
        const reconstructedUrl = `${proto}://${host}${originalPath}`;

        const signatureValid =
          (twilioStatusCallbackUrl &&
            verifyTwilioWebhookSignature(twilioAuthToken, twilioStatusCallbackUrl, params, signature)) ||
          verifyTwilioWebhookSignature(twilioAuthToken, reconstructedUrl, params, signature);

        if (!signatureValid) {
          throw new UnauthorizedError('Invalid or missing Twilio webhook signature.');
        }

        const mappedStatus = mapTwilioStatus(params.MessageStatus || params.SmsStatus);
        const messageSid = params.MessageSid || params.SmsSid;
        if (!mappedStatus || !messageSid) {
          ctx.sendJson(200, { success: true, data: { updated: false, ignored: true } });
          return true;
        }

        const failureReason =
          params.ErrorMessage || (params.ErrorCode ? `Twilio error code ${params.ErrorCode}` : null);
        const result = await useCases.processDeliveryReceipt({
          provider: 'twilio',
          providerMessageId: messageSid,
          status: mappedStatus,
          failureReason,
        });
        ctx.sendJson(200, { success: true, data: result });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/notifications/webhooks/sendgrid') {
        const providedSecret =
          (ctx.req.headers['x-saferoam-webhook-secret'] as string | undefined) ||
          (ctx.req.headers.authorization as string | undefined);
        if (!verifySendGridWebhookSecret(sendGridWebhookSecret, providedSecret)) {
          throw new UnauthorizedError('Invalid or missing SendGrid webhook secret.');
        }

        const events = parseWithSchema(
          sendGridWebhookBodySchema,
          await ctx.readJson(),
          'SendGrid webhook payload'
        );

        let updatedCount = 0;
        for (const ev of events) {
          const mappedStatus = mapSendGridEvent(ev.event);
          if (!mappedStatus) continue;
          const providerMessageId = ev.sg_message_id?.split('.')[0]?.trim();
          const res = await useCases.processDeliveryReceipt({
            provider: 'sendgrid',
            deliveryId: ev.deliveryId,
            providerMessageId,
            status: mappedStatus,
            failureReason: ev.reason ?? null,
          });
          if (res.updated) updatedCount += 1;
        }
        ctx.sendJson(200, { success: true, data: { processed: events.length, updated: updatedCount } });
        return true;
      }

      // ── Public trusted-contact emergency response links ─────────
      const emergencyMatch = ctx.pathname.match(/^\/alerts\/emergency\/([^/]+)$/);
      if (ctx.method === 'GET' && emergencyMatch) {
        const data = await useCases.getPublicEmergencyContext(decodeURIComponent(emergencyMatch[1]!));
        ctx.sendJson(200, { success: true, data });
        return true;
      }

      const ackMatch = ctx.pathname.match(/^\/alerts\/emergency\/([^/]+)\/acknowledge$/);
      if (ctx.method === 'POST' && ackMatch) {
        const body = parseWithSchema(
          emergencyAcknowledgeBodySchema,
          await ctx.readJson(),
          'emergency acknowledgement'
        );
        const data = await useCases.acknowledgeByToken(
          decodeURIComponent(ackMatch[1]!),
          body.outcome,
          ctx.traceparent
        );
        ctx.sendJson(200, { success: true, data });
        return true;
      }

      // ── Authenticated Alert Lifecycle ───────────────────────────
      if (!ctx.userId) {
        throw new UnauthorizedError('Authentication required.');
      }

      if (ctx.method === 'GET' && ctx.pathname === '/alerts') {
        const query = parseQueryWithSchema(alertsListQuerySchema, ctx.query, 'alerts query');
        const page = await useCases.listUserAlertsPage(ctx.userId, {
          limit: query.limit,
          cursor: query.cursor,
          status: query.status,
        });
        ctx.sendJson(200, { success: true, data: page.items, meta: page.meta });
        return true;
      }

      if (ctx.pathname === '/alerts/escalation-policy') {
        if (ctx.method === 'GET') {
          ctx.sendJson(200, { success: true, data: await useCases.getEscalationPolicy(ctx.userId) });
          return true;
        }
        if (ctx.method === 'PUT') {
          const body = parseWithSchema(
            escalationPolicyBodySchema,
            await ctx.readJson(),
            'escalation policy'
          );
          const updated = await useCases.updateEscalationPolicy(ctx.userId, body, ctx.traceparent);
          ctx.sendJson(200, { success: true, data: updated });
          return true;
        }
      }

      const deliveriesMatch = ctx.pathname.match(/^\/alerts\/([^/]+)\/deliveries$/);
      if (ctx.method === 'GET' && deliveriesMatch) {
        const data = await useCases.listAlertDeliveries(ctx.userId, decodeURIComponent(deliveriesMatch[1]!));
        ctx.sendJson(200, { success: true, data });
        return true;
      }

      const readMatch = ctx.pathname.match(/^\/alerts\/([^/]+)\/read$/);
      if (ctx.method === 'PATCH' && readMatch) {
        const updated = await useCases.markRead(ctx.userId, decodeURIComponent(readMatch[1]!));
        ctx.sendJson(200, { success: true, data: updated });
        return true;
      }

      const resolveMatch = ctx.pathname.match(/^\/alerts\/([^/]+)\/resolve$/);
      if (ctx.method === 'POST' && resolveMatch) {
        const updated = await useCases.resolveAlert(
          ctx.userId,
          decodeURIComponent(resolveMatch[1]!),
          ctx.traceparent
        );
        ctx.sendJson(200, { success: true, data: updated });
        return true;
      }

      const alertIdMatch = ctx.pathname.match(/^\/alerts\/([^/]+)$/);
      if (alertIdMatch) {
        const alertId = decodeURIComponent(alertIdMatch[1]!);
        if (ctx.method === 'GET') {
          ctx.sendJson(200, { success: true, data: await useCases.getUserAlert(ctx.userId, alertId) });
          return true;
        }
        if (ctx.method === 'DELETE') {
          await useCases.deleteAlert(ctx.userId, alertId);
          ctx.sendJson(200, { success: true, data: { deleted: true } });
          return true;
        }
      }

      return false;
    }
  );

  deliveryOrchestrator = new AlertDeliveryOrchestrator(
    repository,
    deliveryRepository,
    providers,
    targetResolver,
    {
      maxAttempts: options.deliveryMaxAttempts ?? parseInt(process.env.DELIVERY_MAX_ATTEMPTS ?? '3', 10),
      retryBaseDelayMs:
        options.deliveryRetryBaseDelayMs ?? parseInt(process.env.DELIVERY_RETRY_BASE_MS ?? '1000', 10),
      retryMaxDelayMs:
        options.deliveryRetryMaxDelayMs ?? parseInt(process.env.DELIVERY_RETRY_MAX_MS ?? '30000', 10),
      publicAppUrl: options.publicAppUrl,
      telemetry: server.telemetry,
      logger: server.logger,
    }
  );

  deliveryRetryWorker = new DeliveryRetryWorker(
    deliveryOrchestrator,
    options.deliveryRetryPollIntervalMs ?? parseInt(process.env.DELIVERY_RETRY_POLL_MS ?? '2000', 10)
  );

  const responseTokenTtlSeconds =
    options.responseTokenTtlSeconds ??
    parseInt(process.env.ALERT_RESPONSE_TOKEN_TTL_SECONDS ?? '86400', 10);

  useCases = new AlertingApplicationService(repository, outbox, {
    db: options.db,
    deliveryRepo: deliveryRepository,
    deliveryOrchestrator,
    policyRepo: policyRepository,
    targetResolver,
    now: options.now,
    defaultEscalationIntervalsSeconds,
    defaultStagedEscalation,
    responseTokenTtlSeconds,
  });

  if (publisher) {
    outboxRelay = new OutboxRelayWorker(outbox, publisher, {
      serviceName: 'alerting-service',
      pollIntervalMs:
        options.outboxPollIntervalMs ?? parseInt(process.env.OUTBOX_POLL_INTERVAL_MS ?? '1000', 10),
      maxAttempts: options.outboxMaxAttempts ?? parseInt(process.env.OUTBOX_MAX_ATTEMPTS ?? '10', 10),
      baseBackoffMs:
        options.outboxBaseBackoffMs ?? parseInt(process.env.OUTBOX_BASE_BACKOFF_MS ?? '250', 10),
      maxBackoffMs:
        options.outboxMaxBackoffMs ?? parseInt(process.env.OUTBOX_MAX_BACKOFF_MS ?? '15000', 10),
      logger: server.logger,
      onDeadLetter: publisher.publishDeadLetter
        ? async (record, reason) => {
            await publisher.publishDeadLetter!({
              dlqId: crypto.randomUUID(),
              originalTopic: record.topic,
              deadLetterTopic: toDeadLetterTopic(record.topic),
              failedAt: new Date().toISOString(),
              reason,
              attempts: record.attempts,
              sourceService: 'alerting-service',
              partitionKey: record.aggregateId,
              idempotencyKey: record.payload.idempotencyKey,
              traceparent: record.payload.traceparent,
              rawValue: JSON.stringify(record.payload),
              envelope: record.payload,
            });
          }
        : undefined,
    });
  }

  escalationScheduler = new AlertEscalationScheduler(repository, outbox, deliveryOrchestrator, {
    db: options.db,
    flushOutbox: outboxRelay
      ? async () => {
          const result = await outboxRelay!.flushOnce();
          const lastError = outboxRelay!.getStats().lastError;
          return { ...result, ...(lastError ? { lastError } : {}) };
        }
      : undefined,
    now: options.now,
    pollIntervalMs:
      options.escalationPollIntervalMs ??
      parseInt(process.env.ALERT_ESCALATION_POLL_MS ?? '5000', 10),
    logger: server.logger,
  });

  const consumerOptions: EventConsumerOptions = {
    serviceName: 'alerting-service',
    groupId: consumerGroupId,
    topics: [
      KAFKA_TOPICS.ANOMALY_CREATED,
      KAFKA_TOPICS.CHECKIN_MISSED,
      KAFKA_TOPICS.CHECKIN_REMINDER,
      KAFKA_TOPICS.IDENTITY_DURESS_DETECTED,
    ],
    maxRetries: options.consumerMaxRetries ?? parseInt(process.env.KAFKA_CONSUMER_MAX_RETRIES ?? '3', 10),
    retryBaseDelayMs:
      options.consumerRetryBaseDelayMs ?? parseInt(process.env.KAFKA_CONSUMER_RETRY_BASE_MS ?? '100', 10),
    retryMaxDelayMs:
      options.consumerRetryMaxDelayMs ?? parseInt(process.env.KAFKA_CONSUMER_RETRY_MAX_MS ?? '2000', 10),
    deadLetterPublisher: publisher?.publishDeadLetter
      ? { publishDeadLetter: (entry) => publisher.publishDeadLetter!(entry) }
      : undefined,
    onDeadLetter: async (entry) => {
      await deadLetters.record(entry);
    },
    logger: server.logger,
  };

  const consumerHandler: EventConsumerHandler = async (envelope) => {
    if (envelope.eventType === 'checkin.missed') {
      await useCases.handleCheckinMissedEvent(envelope);
      return;
    }
    if (envelope.eventType === 'checkin.reminder') {
      await useCases.handleCheckinReminderEvent(envelope);
      return;
    }
    if (envelope.eventType === 'identity.duress_detected') {
      await useCases.handleDuressDetectedEvent(envelope);
      return;
    }
    await useCases.handleAnomalyCreatedEvent(envelope);
  };

  if (options.consumerFactory) {
    consumer = options.consumerFactory(consumerOptions, consumerHandler);
  } else if (configuredBrokers.length > 0) {
    consumer = new KafkaEventConsumer(
      { clientId: 'alerting-service', brokers: configuredBrokers },
      consumerOptions,
      consumerHandler
    );
  }

  const startConsumerWithRetry = async (): Promise<void> => {
    if (!consumer || shuttingDown) return;
    try {
      await consumer.start();
      clearReconnectTimer();
    } catch (err) {
      server.logger.warn('Kafka consumer failed to start; scheduling retry', {
        error: err instanceof Error ? err.message : String(err),
      });
      if (!shuttingDown && !consumerReconnectTimer) {
        consumerReconnectTimer = setTimeout(() => {
          consumerReconnectTimer = null;
          void startConsumerWithRetry();
        }, 2_000);
        consumerReconnectTimer.unref?.();
      }
    }
  };

  const startWorkers = async (): Promise<void> => {
    outboxRelay?.start();
    deliveryRetryWorker?.start();
    if (options.autoStartEscalationScheduler !== false) {
      escalationScheduler?.start();
    }
    await startConsumerWithRetry();
  };

  if (options.autoStartWorkers !== false && (outboxRelay || consumer || targetResolver || options.db)) {
    void startWorkers();
  }

  return {
    ...server,
    useCases,
    outbox,
    deadLetters,
    deliveryRepository,
    policyRepository,
    deliveryOrchestrator,
    deliveryRetryWorker,
    escalationScheduler,
    outboxRelay,
    consumer,
    startWorkers,
    stopWorkers,
  };
}
