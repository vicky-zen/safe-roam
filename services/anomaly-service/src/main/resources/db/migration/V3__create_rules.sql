-- V3__create_rules.sql
-- Rules evaluated by the RulesEngine on every incoming signal.

CREATE TABLE IF NOT EXISTS rules (
    id                  UUID         NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    name                VARCHAR(255) NOT NULL,
    description         TEXT,
    anomaly_type        VARCHAR(80)  NOT NULL,
    conditions          JSONB        NOT NULL DEFAULT '[]',
    severity            VARCHAR(20)  NOT NULL DEFAULT 'MEDIUM',
    enabled             BOOLEAN      NOT NULL DEFAULT TRUE,
    cooldown_seconds    INTEGER      NOT NULL DEFAULT 60,
    entity_types        JSONB        NOT NULL DEFAULT '["USER","DEVICE","VEHICLE","ZONE"]',
    priority            INTEGER      NOT NULL DEFAULT 100,
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rules_enabled      ON rules (enabled);
CREATE INDEX IF NOT EXISTS idx_rules_anomaly_type ON rules (anomaly_type);
CREATE UNIQUE INDEX IF NOT EXISTS ux_rules_name   ON rules (name);
