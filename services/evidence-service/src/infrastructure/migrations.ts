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
  {
    version: '002_add_evidence_file_metadata',
    name: 'Add MIME type, byte size, SHA-256 checksum, filename, encryption key ID, and upload grant expiry index',
    upSql: `
ALTER TABLE evidence_records
  ADD COLUMN IF NOT EXISTS mime_type TEXT,
  ADD COLUMN IF NOT EXISTS file_size_bytes BIGINT,
  ADD COLUMN IF NOT EXISTS sha256_checksum TEXT,
  ADD COLUMN IF NOT EXISTS original_filename TEXT,
  ADD COLUMN IF NOT EXISTS encryption_key_id TEXT;

ALTER TABLE evidence_upload_grants
  ADD COLUMN IF NOT EXISTS mime_type TEXT,
  ADD COLUMN IF NOT EXISTS file_size_bytes BIGINT,
  ADD COLUMN IF NOT EXISTS sha256_checksum TEXT,
  ADD COLUMN IF NOT EXISTS original_filename TEXT,
  ADD COLUMN IF NOT EXISTS encryption_key_id TEXT;

CREATE INDEX IF NOT EXISTS idx_evidence_upload_grants_expires_at
  ON evidence_upload_grants (expires_at);
`,
  },
  {
    version: '003_add_evidence_pagination_index',
    name: 'Add keyset pagination index on evidence_records (user_id, created_at DESC, id DESC)',
    upSql: `
CREATE INDEX IF NOT EXISTS idx_evidence_records_user_created_id
  ON evidence_records (user_id, created_at DESC, id DESC);
`,
  },
];
