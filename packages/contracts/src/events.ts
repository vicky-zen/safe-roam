export const KAFKA_TOPICS = {
  LOCATION_SIGNALS: 'location.signals',
  JOURNEY_LIFECYCLE: 'journey.lifecycle',
  ANOMALY_CREATED: 'anomaly.created',
  ANOMALY_STATUS_CHANGED: 'anomaly.status_changed',
  IDENTITY_DURESS_DETECTED: 'identity.duress_detected',
  CHECKIN_REMINDER: 'checkin.reminder',
  CHECKIN_MISSED: 'checkin.missed',
  ALERT_ESCALATED: 'alert.escalated',
  COMMUNITY_ZONE_FLAGGED: 'community.zone_flagged',
  AUDIT_EVENTS: 'audit.events',
} as const;

export type KafkaTopic = (typeof KAFKA_TOPICS)[keyof typeof KAFKA_TOPICS];

export function toDeadLetterTopic(topic: KafkaTopic | string): string {
  return topic.endsWith('.dlq') ? topic : `${topic}.dlq`;
}

export interface EventEnvelope<TPayload = unknown> {
  readonly eventId: string;
  readonly eventType: string;
  readonly schemaVersion: '1.0';
  readonly sourceService: string;
  readonly occurredAt: string;
  readonly idempotencyKey: string;
  readonly traceparent?: string;
  readonly partitionKey: string;
  readonly payload: TPayload;
}

export interface DeadLetterEnvelope<TPayload = unknown> {
  readonly dlqId: string;
  readonly originalTopic: string;
  readonly deadLetterTopic: string;
  readonly failedAt: string;
  readonly reason: string;
  readonly attempts: number;
  readonly sourceService: string;
  readonly consumerGroup?: string;
  readonly partitionKey: string;
  readonly idempotencyKey?: string;
  readonly traceparent?: string;
  readonly rawValue: string;
  readonly envelope?: EventEnvelope<TPayload> | null;
}

export interface OutboxRecord<TPayload = unknown> {
  id: string;
  aggregateType: string;
  aggregateId: string;
  topic: KafkaTopic;
  eventType: string;
  payload: EventEnvelope<TPayload>;
  status: 'pending' | 'published' | 'failed';
  attempts: number;
  createdAt: string;
  publishedAt: string | null;
  nextAttemptAt?: string | null;
  lastError?: string | null;
  deadLetteredAt?: string | null;
}

export interface LocationSignalPayload {
  sessionId: string;
  userId: string;
  clientPlatform: 'android' | 'ios_pwa' | 'web';
  lat: number;
  lng: number;
  accuracyMeters: number | null;
  speedMps: number | null;
  headingDeg: number | null;
  expectedEndAtEpochS: number | null;
  isSnoozed: boolean;
  isAtKnownStop: boolean;
  capturedAt: string;
}

export interface JourneyLifecyclePayload {
  sessionId: string;
  userId: string;
  action: 'started' | 'snoozed' | 'ended' | 'sos_triggered';
  expectedEndAt: string | null;
  destAddress: string | null;
  occurredAt: string;
}

export interface AnomalyCreatedPayload {
  anomalyId: string;
  sessionId: string;
  userId: string;
  alertType: 'off_route' | 'prolonged_stop' | 'ping_silence' | 'late_arrival' | 'manual_sos';
  severity: 'soft' | 'medium' | 'high' | 'critical';
  severityScore: number;
  lastLat: number | null;
  lastLng: number | null;
}

export interface DuressDetectedPayload {
  userId: string;
  userName: string;
  detectedAt: string;
  ipHash: string | null;
  covert: true;
}

export interface CheckinReminderPayload {
  checkinId: string;
  userId: string;
  deadline: string;
  reminderAt: string;
  message: string | null;
}

export interface CheckinMissedPayload {
  checkinId: string;
  alertId?: string;
  userId: string;
  deadline: string;
  message: string | null;
  contactIds: string[];
}

export interface AlertEscalatedPayload {
  alertId: string;
  userId: string;
  sessionId: string | null;
  alertType: string;
  severity: string;
  escalationLevel: number;
  status: 'active' | 'acknowledged' | 'manual_handoff_requested' | 'resolved';
}

export interface AuditEventPayload {
  actorId: string;
  actorRole:
    | 'user'
    | 'admin'
    | 'system'
    | 'super_admin'
    | 'safety_operator'
    | 'moderator'
    | 'auditor'
    | 'unknown';
  action: string;
  resourceType: string;
  resourceId: string;
  outcome: 'success' | 'denied' | 'failure';
  metadata?: Record<string, string | number | boolean | null>;
}
