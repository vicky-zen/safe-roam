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
  {
    version: '004_add_pqc_key_management',
    name: 'Add ML-KEM key generation, pending key, session key tables and PQC verification columns on evidence_records',
    upSql: `
CREATE TABLE IF NOT EXISTS pqc_key_generations (
  generation_id TEXT PRIMARY KEY,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  rotated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  rotated_by TEXT NOT NULL,
  reason TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_pqc_key_generations_single_active
  ON pqc_key_generations (is_active)
  WHERE is_active = TRUE;

CREATE TABLE IF NOT EXISTS pqc_kem_keys (
  key_id TEXT PRIMARY KEY,
  generation_id TEXT NOT NULL REFERENCES pqc_key_generations (generation_id),
  mode TEXT NOT NULL CHECK (mode IN ('ML-KEM-768+AES-256-GCM', 'ML-KEM-1024+AES-256-GCM')),
  algorithm TEXT NOT NULL CHECK (algorithm IN ('ML-KEM-768', 'ML-KEM-1024')),
  owner_user_id UUID,
  public_key_base64 TEXT NOT NULL,
  encrypted_secret_key JSONB,
  fingerprint TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'consumed', 'rotated', 'expired', 'revoked')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_pqc_kem_keys_expires_status
  ON pqc_kem_keys (status, expires_at);

CREATE TABLE IF NOT EXISTS pqc_session_keys (
  key_id TEXT PRIMARY KEY,
  generation_id TEXT NOT NULL REFERENCES pqc_key_generations (generation_id),
  mode TEXT NOT NULL CHECK (mode IN ('ML-KEM-768+AES-256-GCM', 'ML-KEM-1024+AES-256-GCM')),
  algorithm TEXT NOT NULL CHECK (algorithm IN ('ML-KEM-768', 'ML-KEM-1024')),
  owner_user_id UUID,
  encrypted_session_key JSONB NOT NULL,
  fingerprint TEXT NOT NULL,
  established_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  revocation_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_pqc_session_keys_owner_expires
  ON pqc_session_keys (owner_user_id, expires_at);
CREATE INDEX IF NOT EXISTS idx_pqc_session_keys_expires_at
  ON pqc_session_keys (expires_at);

ALTER TABLE evidence_records
  ADD COLUMN IF NOT EXISTS pqc_key_id TEXT,
  ADD COLUMN IF NOT EXISTS pqc_cipher_mode TEXT,
  ADD COLUMN IF NOT EXISTS pqc_verified BOOLEAN NOT NULL DEFAULT FALSE;
`,
  },
];
