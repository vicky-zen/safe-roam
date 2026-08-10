-- =============================================================================
-- SafeRoam — Core API Modernization Schema Setup Migration
-- Run this to update a production PostgreSQL 16+ server to the new schema.
-- =============================================================================

-- 1. Create permissions Table
CREATE TABLE IF NOT EXISTS permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(100) UNIQUE NOT NULL,
  description VARCHAR(255),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "deletedAt" TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_permissions_name ON permissions(name);

-- 2. Create roles Table
CREATE TABLE IF NOT EXISTS roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(50) UNIQUE NOT NULL,
  description VARCHAR(255),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "deletedAt" TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_roles_name ON roles(name);

-- 3. Create role_permissions Join Table
CREATE TABLE IF NOT EXISTS role_permissions (
  role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id UUID NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

-- 4. Create password_histories Table
CREATE TABLE IF NOT EXISTS password_histories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  "passwordHash" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "deletedAt" TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_password_histories_user_id ON password_histories(user_id);

-- 5. Create notifications Table
CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type VARCHAR(20) NOT NULL,
  title VARCHAR(255) NOT NULL,
  message TEXT NOT NULL,
  "isRead" BOOLEAN NOT NULL DEFAULT FALSE,
  "readAt" TIMESTAMPTZ,
  metadata JSONB,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "deletedAt" TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_is_read ON notifications("isRead");

-- 6. Update users Table
ALTER TABLE users ADD COLUMN IF NOT EXISTS "totpSecret" TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS "totpEnabled" BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS "passwordChangedAt" TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS "roleId" UUID REFERENCES roles(id) ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS "version" INT NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_users_role_id ON users("roleId");
CREATE INDEX IF NOT EXISTS idx_users_created_at ON users("createdAt");

-- 7. Update admin_users Table
ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS "roleId" UUID REFERENCES roles(id) ON DELETE SET NULL;
ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS "version" INT NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_admin_users_role_id ON admin_users("roleId");

-- 8. Additional Missing Indexes for Performance Tuning
CREATE INDEX IF NOT EXISTS idx_travel_sessions_started_at_status ON travel_sessions("startedAt", "status");
CREATE INDEX IF NOT EXISTS idx_alerts_status_created_at ON alerts("status", "createdAt");
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_id_expires_at ON refresh_tokens("userId", "expiresAt");
