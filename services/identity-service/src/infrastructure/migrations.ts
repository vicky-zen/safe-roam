import {
  OUTBOX_RETRY_AND_DLQ_MIGRATION_SQL,
  OUTBOX_TABLE_MIGRATION_SQL,
  type SqlMigration,
} from '@saferoam/contracts';

export const IDENTITY_MIGRATIONS: readonly SqlMigration[] = [
  {
    version: '001_init_identity_schema',
    name: 'Initialize identity users, trusted_contacts, revoked_sessions, password_reset_tokens, and outbox_events tables',
    upSql: `
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL,
  salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  duress_hash TEXT,
  fcm_token TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS trusted_contacts (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  contact_name TEXT NOT NULL,
  contact_phone TEXT,
  contact_email TEXT,
  priority_level INTEGER NOT NULL DEFAULT 1,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_trusted_contacts_user_priority
  ON trusted_contacts (user_id, priority_level) WHERE is_active = TRUE;

CREATE TABLE IF NOT EXISTS revoked_sessions (
  jti TEXT PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ
);

${OUTBOX_TABLE_MIGRATION_SQL}
`,
  },
  {
    version: '002_add_role_mfa_and_duress_salt',
    name: 'Add role, duress_salt, and encrypted MFA columns to users table with legacy duress_salt backfill',
    upSql: `
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'user',
  ADD COLUMN IF NOT EXISTS duress_salt TEXT,
  ADD COLUMN IF NOT EXISTS mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS mfa_secret TEXT,
  ADD COLUMN IF NOT EXISTS mfa_recovery_hashes JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Backfill legacy rows that already have a duress_hash without a separate duress_salt
-- so future primary password rotations do not invalidate their duress credential.
UPDATE users
SET duress_salt = salt
WHERE duress_hash IS NOT NULL AND duress_salt IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_users_role_valid'
      AND conrelid = 'users'::regclass
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT chk_users_role_valid CHECK (role IN ('user', 'admin'));
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_users_duress_salt_present'
      AND conrelid = 'users'::regclass
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT chk_users_duress_salt_present CHECK (duress_hash IS NULL OR duress_salt IS NOT NULL);
  END IF;
END $$;
`,
  },
  {
    version: '003_add_outbox_retry_and_dlq',
    name: 'Add outbox retry backoff and dead-letter metadata columns to identity-service outbox_events',
    upSql: `
${OUTBOX_RETRY_AND_DLQ_MIGRATION_SQL}
`,
  },
  {
    version: '004_add_admin_roles_and_suspension',
    name: 'Expand users.role check constraint for granular admin roles and add suspension/soft-delete columns',
    upSql: `
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS is_suspended BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS suspension_reason TEXT,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_users_created_id
  ON users (created_at DESC, id DESC) WHERE deleted_at IS NULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_users_role_valid'
      AND conrelid = 'users'::regclass
  ) THEN
    ALTER TABLE users DROP CONSTRAINT chk_users_role_valid;
  END IF;
  ALTER TABLE users
    ADD CONSTRAINT chk_users_role_valid
    CHECK (role IN ('user', 'admin', 'super_admin', 'safety_operator', 'moderator', 'auditor'));
END $$;
`,
  },
  {
    version: '005_add_session_revoked_before_and_mfa_step',
    name: 'Add session_revoked_before and last_totp_step columns to users for instant session invalidation and shared TOTP replay protection',
    upSql: `
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS session_revoked_before TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_totp_step BIGINT;
`,
  },
  {
    version: '006_account_verification_sessions_prefs_deletion',
    name: 'Add email/phone verification, notification/privacy preferences, deletion grace-period fields, verification_codes, and user_sessions tables',
    upSql: `
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS phone_verified BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS phone_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS notification_preferences JSONB NOT NULL DEFAULT '{"pushEnabled":true,"smsEnabled":true,"emailEnabled":true,"checkinReminders":true,"safetyAlerts":true,"communityUpdates":true}'::jsonb,
  ADD COLUMN IF NOT EXISTS privacy_preferences JSONB NOT NULL DEFAULT '{"shareLocationWithContactsOnly":true,"anonymousZoneReports":true,"telemetryOptIn":false,"locationRetentionDays":90}'::jsonb,
  ADD COLUMN IF NOT EXISTS deletion_requested_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deletion_scheduled_for TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deletion_finalized_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_users_deletion_scheduled
  ON users (deletion_scheduled_for)
  WHERE deletion_scheduled_for IS NOT NULL AND deletion_finalized_at IS NULL;

CREATE TABLE IF NOT EXISTS verification_codes (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('email', 'phone')),
  target TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_verification_codes_user_channel_created
  ON verification_codes (user_id, channel, created_at DESC);

CREATE TABLE IF NOT EXISTS user_sessions (
  jti TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_label TEXT NOT NULL,
  user_agent TEXT,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_user_sessions_user_active
  ON user_sessions (user_id, last_seen_at DESC)
  WHERE revoked_at IS NULL;
`,
  },
  {
    version: '007_refresh_token_rotations',
    name: 'Add expiring encrypted refresh_token_rotations table for atomic cross-replica rotation and 60s lost-response grace recovery',
    upSql: `
CREATE TABLE IF NOT EXISTS refresh_token_rotations (
  prev_rtid TEXT PRIMARY KEY,
  sid TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  next_rtid TEXT NOT NULL,
  next_access_jti TEXT NOT NULL,
  encrypted_tokens TEXT NOT NULL,
  rotated_at TIMESTAMPTZ NOT NULL,
  grace_expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_refresh_rotations_sid
  ON refresh_token_rotations (sid);

CREATE INDEX IF NOT EXISTS idx_refresh_rotations_next_rtid
  ON refresh_token_rotations (next_rtid);

CREATE INDEX IF NOT EXISTS idx_refresh_rotations_grace_expires
  ON refresh_token_rotations (grace_expires_at);
`,
  },
];


