import { OUTBOX_TABLE_MIGRATION_SQL, type SqlMigration } from '@saferoam/contracts';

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
];
