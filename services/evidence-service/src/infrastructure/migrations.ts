import { OUTBOX_TABLE_MIGRATION_SQL, type SqlMigration } from '@saferoam/contracts';

export const EVIDENCE_MIGRATIONS: readonly SqlMigration[] = [
  {
    version: '001_init_evidence_schema',
    name: 'Initialize evidence_records, evidence_upload_grants, and outbox_events tables',
    upSql: `
CREATE TABLE IF NOT EXISTS evidence_records (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  session_id UUID,
  type TEXT NOT NULL,
  title TEXT,
  encrypted_content JSONB,
  object_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_evidence_records_user ON evidence_records (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS evidence_upload_grants (
  upload_token TEXT PRIMARY KEY,
  user_id UUID NOT NULL,
  object_key TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);

${OUTBOX_TABLE_MIGRATION_SQL}
`,
  },
];
