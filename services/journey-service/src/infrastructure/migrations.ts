import { OUTBOX_TABLE_MIGRATION_SQL, type SqlMigration } from '@saferoam/contracts';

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
];
