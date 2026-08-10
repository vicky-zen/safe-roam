-- =============================================================================
-- SafeRoam — Admin Platform Evolution Schema Migration & Seeding
-- =============================================================================

-- 1. Create fraud_cases Table
CREATE TABLE IF NOT EXISTS fraud_cases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  reason VARCHAR(100) NOT NULL,
  evidence JSONB,
  status VARCHAR(30) NOT NULL DEFAULT 'open',
  "resolutionNote" TEXT,
  version INT NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "deletedAt" TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_fraud_cases_user_id ON fraud_cases(user_id);
CREATE INDEX IF NOT EXISTS idx_fraud_cases_status ON fraud_cases(status);

-- 2. Create support_tickets Table
CREATE TABLE IF NOT EXISTS support_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject VARCHAR(255) NOT NULL,
  description TEXT NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'open',
  priority VARCHAR(20) NOT NULL DEFAULT 'medium',
  assigned_to_admin_id UUID REFERENCES admin_users(id) ON DELETE SET NULL,
  "slaBreached" BOOLEAN NOT NULL DEFAULT FALSE,
  "slaDeadline" TIMESTAMPTZ NOT NULL,
  "resolutionNote" TEXT,
  version INT NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "deletedAt" TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_support_tickets_user_id ON support_tickets(user_id);
CREATE INDEX IF NOT EXISTS idx_support_tickets_status ON support_tickets(status);
CREATE INDEX IF NOT EXISTS idx_support_tickets_assigned_to ON support_tickets(assigned_to_admin_id);

-- 3. Create incidents Table
CREATE TABLE IF NOT EXISTS incidents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  severity VARCHAR(10) NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'open',
  title VARCHAR(255) NOT NULL,
  description TEXT NOT NULL,
  "rootCause" TEXT,
  postmortem TEXT,
  responders JSONB,
  timeline JSONB,
  version INT NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "deletedAt" TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_incidents_severity ON incidents(severity);
CREATE INDEX IF NOT EXISTS idx_incidents_status ON incidents(status);

-- 4. Create feature_flags Table
CREATE TABLE IF NOT EXISTS feature_flags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key VARCHAR(100) UNIQUE NOT NULL,
  description TEXT,
  "isEnabled" BOOLEAN NOT NULL DEFAULT FALSE,
  "percentageRollout" INTEGER NOT NULL DEFAULT 0,
  "targetedUserIds" JSONB,
  "targetedCountries" JSONB,
  version INT NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "deletedAt" TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_feature_flags_key ON feature_flags(key);

-- 5. Create automation_rules Table
CREATE TABLE IF NOT EXISTS automation_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(150) NOT NULL,
  "triggerType" VARCHAR(50) NOT NULL,
  conditions JSONB NOT NULL,
  actions JSONB NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT TRUE,
  version INT NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "deletedAt" TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_automation_rules_trigger ON automation_rules("triggerType");

-- 6. Create temporary_access_grants Table
CREATE TABLE IF NOT EXISTS temporary_access_grants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id UUID NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  role_id UUID REFERENCES roles(id) ON DELETE SET NULL,
  permission_id UUID REFERENCES permissions(id) ON DELETE SET NULL,
  "expiresAt" TIMESTAMPTZ NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  approved_by_admin_id UUID REFERENCES admin_users(id) ON DELETE SET NULL,
  reason TEXT NOT NULL,
  version INT NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "deletedAt" TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_temp_grants_admin ON temporary_access_grants(admin_user_id);
CREATE INDEX IF NOT EXISTS idx_temp_grants_status ON temporary_access_grants(status);

-- 7. Create campaigns Table
CREATE TABLE IF NOT EXISTS campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(150) NOT NULL,
  channel VARCHAR(20) NOT NULL,
  subject VARCHAR(255),
  message TEXT NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'draft',
  "scheduledAt" TIMESTAMPTZ,
  "sentAt" TIMESTAMPTZ,
  metrics JSONB,
  version INT NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "deletedAt" TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_campaigns_status ON campaigns(status);

-- 8. Seed Sample Data
-- Seeding Feature Flags
INSERT INTO feature_flags (key, description, "isEnabled", "percentageRollout", "targetedCountries")
VALUES 
  ('mfa_requirement', 'Require TOTP 2FA for all user accounts', true, 100, '["US", "CA", "GB"]'),
  ('advanced_safety_ml', 'Enable ML-based route deviation scoring', false, 25, '["US"]'),
  ('shake_sos_v2', 'Enable improved accelerometer-based SOS trigger', true, 50, '["IN", "US"]')
ON CONFLICT (key) DO NOTHING;

-- Seeding Automation Rules
INSERT INTO automation_rules (name, "triggerType", conditions, actions, "isActive")
VALUES 
  ('Critical Anomaly Automation', 'anomaly_critical', '{"severity": "critical"}', '[{"type": "create_incident", "severity": "P1"}, {"type": "send_sms", "message": "Critical SOS anomaly triggered"}]', true),
  ('High Risk User Shield', 'failed_login_limit', '{"attempts": 5}', '[{"type": "suspend_user", "reason": "Brute force safety block"}, {"type": "notify_security"}]', true)
ON CONFLICT DO NOTHING;
