import {
  ACCESS_GRANT_DURATION_HOURS,
  ACCESS_GRANT_STATUSES,
  GRANTABLE_ADMIN_ROLES,
  INCIDENT_SEVERITIES,
  INCIDENT_STATUSES,
  SUPPORT_TICKET_PRIORITIES,
  SUPPORT_TICKET_STATUSES,
  type SqlMigration,
} from '@saferoam/contracts';

const sqlEnumList = (values: readonly string[]) => values.map((v) => `'${v}'`).join(', ');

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
  {
    version: '003_add_incidents_and_support_tickets',
    name: 'Add admin_incidents, insert-only admin_incident_events, and support_tickets tables',
    upSql: `
CREATE TABLE IF NOT EXISTS admin_incidents (
  id UUID PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  severity TEXT NOT NULL CHECK (severity IN (${sqlEnumList(INCIDENT_SEVERITIES)})),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN (${sqlEnumList(INCIDENT_STATUSES)})),
  linked_alert_id UUID NULL,
  linked_session_id UUID NULL,
  user_id UUID NULL,
  responders JSONB NOT NULL DEFAULT '[]'::jsonb,
  root_cause TEXT NULL,
  postmortem TEXT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_admin_incidents_created_id
  ON admin_incidents (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_admin_incidents_status_severity
  ON admin_incidents (status, severity);

CREATE TABLE IF NOT EXISTS admin_incident_events (
  id UUID PRIMARY KEY,
  incident_id UUID NOT NULL REFERENCES admin_incidents (id),
  event TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_admin_incident_events_incident_recorded
  ON admin_incident_events (incident_id, recorded_at ASC, id ASC);

CREATE TABLE IF NOT EXISTS support_tickets (
  id UUID PRIMARY KEY,
  user_id UUID NULL,
  subject TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN (${sqlEnumList(SUPPORT_TICKET_PRIORITIES)})),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN (${sqlEnumList(SUPPORT_TICKET_STATUSES)})),
  assigned_to TEXT NULL,
  sla_deadline TIMESTAMPTZ NOT NULL,
  resolution_note TEXT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_support_tickets_created_id
  ON support_tickets (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_support_tickets_status_priority_sla
  ON support_tickets (status, priority, sla_deadline);
`,
  },
  {
    version: '004_add_governance_grants',
    name: 'Add admin_access_grants and insert-only admin_access_grant_events tables with dual-approval distinctness checks and partial unique active index',
    upSql: `
CREATE TABLE IF NOT EXISTS admin_access_grants (
  id UUID PRIMARY KEY,
  requester_id TEXT NOT NULL,
  target_admin_id TEXT NOT NULL,
  target_role TEXT NOT NULL CHECK (target_role IN (${sqlEnumList(GRANTABLE_ADMIN_ROLES)})),
  duration_hours INTEGER NOT NULL CHECK (duration_hours IN (${ACCESS_GRANT_DURATION_HOURS.join(', ')})),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN (${sqlEnumList(ACCESS_GRANT_STATUSES)})),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL CHECK (expires_at > requested_at),
  approved_by TEXT NULL CHECK (approved_by IS NULL OR (approved_by <> requester_id AND approved_by <> target_admin_id)),
  approved_at TIMESTAMPTZ NULL,
  second_approved_by TEXT NULL CHECK (
    second_approved_by IS NULL OR (
      approved_by IS NOT NULL
      AND second_approved_by <> approved_by
      AND second_approved_by <> requester_id
      AND second_approved_by <> target_admin_id
    )
  ),
  second_approved_at TIMESTAMPTZ NULL,
  rejected_by TEXT NULL,
  rejected_at TIMESTAMPTZ NULL,
  revoked_by TEXT NULL,
  revoked_at TIMESTAMPTZ NULL,
  decision_note TEXT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_access_grants_status_expires
  ON admin_access_grants (status, expires_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_admin_access_grants_target_effective
  ON admin_access_grants (target_admin_id, status, expires_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_admin_access_grants_active_target_role
  ON admin_access_grants (target_admin_id, target_role)
  WHERE status IN ('pending', 'pending_second_approval', 'approved');

CREATE TABLE IF NOT EXISTS admin_access_grant_events (
  id UUID PRIMARY KEY,
  grant_id UUID NOT NULL REFERENCES admin_access_grants (id),
  event TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_admin_access_grant_events_grant_recorded
  ON admin_access_grant_events (grant_id, recorded_at ASC, id ASC);
`,
  },
  {
    version: '005_audit_log_hash_chain',
    name: 'Add tamper-evident hash chain columns and append-only immutability trigger on audit_logs',
    upSql: `
ALTER TABLE audit_logs
  ADD COLUMN IF NOT EXISTS seq BIGSERIAL,
  ADD COLUMN IF NOT EXISTS prev_hash TEXT,
  ADD COLUMN IF NOT EXISTS entry_hash TEXT,
  ADD COLUMN IF NOT EXISTS chain_version INTEGER NOT NULL DEFAULT 1;

CREATE UNIQUE INDEX IF NOT EXISTS uq_audit_logs_seq
  ON audit_logs (seq);

CREATE OR REPLACE FUNCTION saferoam_prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only and cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION saferoam_prevent_audit_log_mutation();
`,
  },
];
