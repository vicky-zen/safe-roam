import {
  OUTBOX_RETRY_AND_DLQ_MIGRATION_SQL,
  OUTBOX_TABLE_MIGRATION_SQL,
  type SqlMigration,
} from '@saferoam/contracts';

export const JOURNEY_MIGRATIONS: readonly SqlMigration[] = [
  {
    version: '001_init_journey_schema',
    name: 'Initialize travel_sessions, ping_idempotency_keys, scheduled_checkins, and outbox_events tables',
    upSql: `
CREATE TABLE IF NOT EXISTS travel_sessions (
  session_id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  client_platform TEXT NOT NULL DEFAULT 'web',
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expected_end_at TIMESTAMPTZ,
  dest_address TEXT,
  snoozed_until BIGINT,
  encrypted_last_location JSONB,
  last_ping_at TIMESTAMPTZ,
  ping_count INTEGER NOT NULL DEFAULT 0,
  share_token_hash TEXT NOT NULL,
  has_alert BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS idx_travel_sessions_user_status ON travel_sessions (user_id, status);
CREATE INDEX IF NOT EXISTS idx_travel_sessions_share_token ON travel_sessions (share_token_hash) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS ping_idempotency_keys (
  idempotency_key TEXT PRIMARY KEY,
  session_id UUID NOT NULL REFERENCES travel_sessions(session_id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS scheduled_checkins (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  deadline TIMESTAMPTZ NOT NULL,
  message TEXT,
  contact_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_scheduled_checkins_user ON scheduled_checkins (user_id, created_at DESC);

${OUTBOX_TABLE_MIGRATION_SQL}
`,
  },
  {
    version: '002_add_outbox_retry_and_sos_idempotency',
    name: 'Add outbox retry backoff/DLQ metadata and SOS idempotency deduplication table',
    upSql: `
${OUTBOX_RETRY_AND_DLQ_MIGRATION_SQL}

CREATE TABLE IF NOT EXISTS sos_idempotency_keys (
  idempotency_key TEXT PRIMARY KEY,
  session_id UUID NOT NULL REFERENCES travel_sessions(session_id) ON DELETE CASCADE,
  alert_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sos_idempotency_session ON sos_idempotency_keys (session_id, created_at DESC);
`,
  },
  {
    version: '003_add_checkin_scheduler',
    name: 'Add reminder/missed tracking columns and partial scheduler indexes to scheduled_checkins',
    upSql: `
ALTER TABLE scheduled_checkins
  ADD COLUMN IF NOT EXISTS reminder_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reminded_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS missed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS escalated_alert_id UUID,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_scheduled_checkins_reminder_due
  ON scheduled_checkins (reminder_at)
  WHERE status = 'pending' AND reminder_at IS NOT NULL AND reminded_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_scheduled_checkins_deadline_due
  ON scheduled_checkins (deadline)
  WHERE status IN ('pending', 'reminded');
`,
  },
  {
    version: '004_enforce_single_active_journey',
    name: 'Archive duplicate active travel_sessions per user and enforce single active journey partial unique index',
    upSql: `
CREATE TABLE IF NOT EXISTS travel_session_dedup_audit (
  closed_session_id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  kept_session_id UUID NOT NULL,
  closed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reason TEXT NOT NULL DEFAULT 'migration_004_duplicate_active_session_cleanup'
);

-- Safely close older duplicate active sessions per user while retaining the most recently active one
-- (ordered by latest ping or start time) and preserving full auditability before creating the unique index.
WITH ranked_active AS (
  SELECT
    session_id,
    user_id,
    FIRST_VALUE(session_id) OVER (
      PARTITION BY user_id
      ORDER BY COALESCE(last_ping_at, started_at) DESC, started_at DESC, session_id DESC
    ) AS kept_session_id,
    ROW_NUMBER() OVER (
      PARTITION BY user_id
      ORDER BY COALESCE(last_ping_at, started_at) DESC, started_at DESC, session_id DESC
    ) AS rn
  FROM travel_sessions
  WHERE status = 'active'
),
closed_dups AS (
  UPDATE travel_sessions ts
  SET status = 'completed',
      share_token_hash = ''
  FROM ranked_active ra
  WHERE ts.session_id = ra.session_id
    AND ra.rn > 1
  RETURNING ts.session_id AS closed_session_id, ts.user_id, ra.kept_session_id
)
INSERT INTO travel_session_dedup_audit (closed_session_id, user_id, kept_session_id)
SELECT closed_session_id, user_id, kept_session_id
FROM closed_dups
ON CONFLICT (closed_session_id) DO NOTHING;

CREATE UNIQUE INDEX IF NOT EXISTS uq_travel_sessions_one_active_per_user
  ON travel_sessions (user_id)
  WHERE status = 'active';
`,
  },
  {
    version: '005_add_audit_and_pagination_indexes',
    name: 'Add scheduled_checkins (status, deadline) index from audit section 11.2 and travel_sessions cursor pagination index',
    upSql: `
-- Audit section 11.2 adapted to real table name (scheduled_checkins, not checkins).
-- Note: idx_one_active_session_per_user is already enforced by uq_travel_sessions_one_active_per_user (migration 004).
CREATE INDEX IF NOT EXISTS idx_scheduled_checkins_status_deadline
  ON scheduled_checkins (status, deadline);

-- Keyset pagination index for session history queries ordered by (started_at DESC, session_id DESC).
CREATE INDEX IF NOT EXISTS idx_travel_sessions_user_status_started_id
  ON travel_sessions (user_id, status, started_at DESC, session_id DESC);
`,
  },
  {
    version: '006_add_ended_share_token_hash',
    name: 'Add ended_share_token_hash and ended_at for 24h ended-journey tracking status without exposing live data',
    upSql: `
ALTER TABLE travel_sessions
  ADD COLUMN IF NOT EXISTS ended_share_token_hash TEXT,
  ADD COLUMN IF NOT EXISTS ended_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_travel_sessions_ended_share_token_hash
  ON travel_sessions (ended_share_token_hash, ended_at)
  WHERE status = 'completed' AND ended_share_token_hash IS NOT NULL;
`,
  },
];
