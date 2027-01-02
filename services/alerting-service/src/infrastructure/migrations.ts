import {
  OUTBOX_RETRY_AND_DLQ_MIGRATION_SQL,
  OUTBOX_TABLE_MIGRATION_SQL,
  type SqlMigration,
} from '@saferoam/contracts';

export const ALERTING_MIGRATIONS: readonly SqlMigration[] = [
  {
    version: '001_init_alerting_schema',
    name: 'Initialize alerts and outbox_events tables for alerting-service',
    upSql: `
CREATE TABLE IF NOT EXISTS alerts (
  id UUID PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  user_id UUID NOT NULL,
  user_name TEXT NOT NULL,
  session_id UUID,
  alert_type TEXT NOT NULL,
  severity TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  escalation_level INTEGER NOT NULL DEFAULT 1,
  last_lat TEXT,
  last_lng TEXT,
  response_token_hash TEXT NOT NULL UNIQUE,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_alerts_user_created ON alerts (user_id, created_at DESC);

${OUTBOX_TABLE_MIGRATION_SQL}
`,
  },
  {
    version: '002_add_outbox_retry_and_consumer_dlq',
    name: 'Add outbox retry backoff/DLQ metadata and durable consumer dead_letter_events table',
    upSql: `
${OUTBOX_RETRY_AND_DLQ_MIGRATION_SQL}

CREATE TABLE IF NOT EXISTS dead_letter_events (
  dlq_id UUID PRIMARY KEY,
  original_topic TEXT NOT NULL,
  dead_letter_topic TEXT NOT NULL,
  source_service TEXT NOT NULL,
  consumer_group TEXT,
  partition_key TEXT NOT NULL,
  idempotency_key TEXT,
  reason TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 1,
  raw_value TEXT NOT NULL,
  failed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_dead_letter_events_failed_at ON dead_letter_events (failed_at DESC);
`,
  },
  {
    version: '003_add_alert_deliveries',
    name: 'Add alert_deliveries table tracking per-contact channel delivery status, attempts, provider message IDs, receipts, and fallbacks',
    upSql: `
CREATE TABLE IF NOT EXISTS alert_deliveries (
  id UUID PRIMARY KEY,
  alert_id UUID NOT NULL REFERENCES alerts(id) ON DELETE CASCADE,
  contact_id UUID,
  contact_name TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('sms', 'email', 'push')),
  destination TEXT NOT NULL,
  provider TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'retrying', 'sent', 'delivered', 'failed', 'bounced')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  provider_message_id TEXT,
  failure_reason TEXT,
  fallback_from_delivery_id UUID REFERENCES alert_deliveries(id) ON DELETE SET NULL,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_attempt_at TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_alert_deliveries_alert ON alert_deliveries (alert_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_alert_deliveries_due
  ON alert_deliveries (status, next_attempt_at)
  WHERE status IN ('queued', 'retrying');
CREATE UNIQUE INDEX IF NOT EXISTS idx_alert_deliveries_provider_msg
  ON alert_deliveries (provider, provider_message_id)
  WHERE provider_message_id IS NOT NULL;
`,
  },
  {
    version: '004_add_alert_escalation_scheduler',
    name: 'Add configurable alert escalation scheduling columns, user_escalation_policies, and checkin_reminders_sent tables',
    upSql: `
ALTER TABLE alerts
  ADD COLUMN IF NOT EXISTS max_escalation_level INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS next_escalation_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_escalated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS escalation_intervals_seconds JSONB NOT NULL DEFAULT '[120, 300]'::jsonb,
  ADD COLUMN IF NOT EXISTS target_contact_ids JSONB,
  ADD COLUMN IF NOT EXISTS staged_escalation BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE alert_deliveries
  ADD COLUMN IF NOT EXISTS escalation_level INTEGER NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_alerts_escalation_due
  ON alerts (next_escalation_at)
  WHERE status = 'active' AND next_escalation_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS user_escalation_policies (
  user_id UUID PRIMARY KEY,
  intervals_seconds JSONB NOT NULL DEFAULT '[120, 300]'::jsonb,
  contact_order JSONB NOT NULL DEFAULT '[]'::jsonb,
  staged_escalation BOOLEAN NOT NULL DEFAULT FALSE,
  reminder_lead_seconds INTEGER NOT NULL DEFAULT 900,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS checkin_reminders_sent (
  checkin_id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`,
  },
  {
    version: '005_response_token_expiry_and_covert_alerts',
    name: 'Add response_token_expires_at and is_covert columns to alerts table with safe backfill',
    upSql: `
ALTER TABLE alerts
  ADD COLUMN IF NOT EXISTS response_token_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS is_covert BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE alerts
SET response_token_expires_at = COALESCE(resolved_at, created_at + INTERVAL '24 hours')
WHERE response_token_expires_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_alerts_user_visible_created
  ON alerts (user_id, created_at DESC)
  WHERE is_covert = FALSE;
`,
  },
  {
    version: '006_add_audit_and_pagination_indexes',
    name: 'Add alerts (status, escalation_level, created_at) index from audit section 11.2 and keyset pagination indexes',
    upSql: `
-- Audit section 11.2: index supporting active alert escalation scans and reporting.
CREATE INDEX IF NOT EXISTS idx_alerts_escalation
  ON alerts (status, escalation_level, created_at);

-- Keyset pagination indexes ordered by (created_at DESC, id DESC).
CREATE INDEX IF NOT EXISTS idx_alerts_user_visible_created_id
  ON alerts (user_id, created_at DESC, id DESC)
  WHERE is_covert = FALSE;

CREATE INDEX IF NOT EXISTS idx_alerts_user_created_id
  ON alerts (user_id, created_at DESC, id DESC);
`,
  },
  {
    version: '007_alert_delivery_atomic_claim',
    name: 'Prevent duplicate primary alert deliveries across concurrent alerting-service instances while preserving history',
    upSql: `
-- Preserve any pre-existing duplicate primary delivery rows without deleting history:
-- pick one canonical keeper per (alert_id, escalation_level, channel, destination)
-- and link duplicates via fallback_from_delivery_id so the partial unique index applies cleanly.
WITH ranked AS (
  SELECT
    id,
    FIRST_VALUE(id) OVER (
      PARTITION BY alert_id, escalation_level, channel, destination
      ORDER BY
        CASE status
          WHEN 'delivered' THEN 1
          WHEN 'sent' THEN 2
          WHEN 'retrying' THEN 3
          WHEN 'queued' THEN 4
          WHEN 'failed' THEN 5
          WHEN 'bounced' THEN 6
          ELSE 7
        END ASC,
        updated_at DESC,
        created_at DESC,
        id ASC
    ) AS keeper_id
  FROM alert_deliveries
  WHERE fallback_from_delivery_id IS NULL
)
UPDATE alert_deliveries d
SET fallback_from_delivery_id = r.keeper_id
FROM ranked r
WHERE d.id = r.id
  AND r.id <> r.keeper_id;

CREATE UNIQUE INDEX IF NOT EXISTS idx_alert_deliveries_unique_primary
  ON alert_deliveries (alert_id, escalation_level, channel, destination)
  WHERE fallback_from_delivery_id IS NULL;
`,
  },
];
