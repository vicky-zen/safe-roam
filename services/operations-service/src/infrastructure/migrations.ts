import type { SqlMigration } from '@saferoam/contracts';

export const OPERATIONS_MIGRATIONS: readonly SqlMigration[] = [
  {
    version: '001_init_operations_schema',
    name: 'Initialize admin_webhooks, feature_flags, and audit_logs tables',
    upSql: `
CREATE TABLE IF NOT EXISTS admin_webhooks (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  target_url TEXT NOT NULL,
  events JSONB NOT NULL DEFAULT '[]'::jsonb,
  secret_preview TEXT NOT NULL,
  secret_hash TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS feature_flags (
  key TEXT PRIMARY KEY,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  description TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  outcome TEXT NOT NULL,
  metadata JSONB,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_recorded ON audit_logs (recorded_at DESC);

INSERT INTO feature_flags (key, enabled, description) VALUES
  ('kafka_event_pipeline', TRUE, 'Publish location and safety events via Kafka Outbox'),
  ('late_arrival_scanner', TRUE, 'Evaluate 10-minute late arrival rule on active journeys'),
  ('covert_duress_escalation', TRUE, 'Trigger silent alert escalation on duress authentication')
ON CONFLICT (key) DO NOTHING;
`,
  },
  {
    version: '002_add_audit_logs_pagination_index',
    name: 'Add keyset pagination index on audit_logs (recorded_at DESC, id DESC)',
    upSql: `
CREATE INDEX IF NOT EXISTS idx_audit_logs_recorded_id
  ON audit_logs (recorded_at DESC, id DESC);
`,
  },
];
