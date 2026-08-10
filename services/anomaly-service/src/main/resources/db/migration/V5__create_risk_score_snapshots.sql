-- V5__create_risk_score_snapshots.sql
-- Point-in-time risk score snapshots for entities.

CREATE TABLE IF NOT EXISTS risk_score_snapshots (
    id          UUID         NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    entity_id   VARCHAR(255) NOT NULL,
    entity_type VARCHAR(50)  NOT NULL,
    risk_score  INTEGER      NOT NULL CHECK (risk_score BETWEEN 0 AND 100),
    breakdown   JSONB        NOT NULL DEFAULT '{}',
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rss_entity     ON risk_score_snapshots (entity_id, entity_type);
CREATE INDEX IF NOT EXISTS idx_rss_created_at ON risk_score_snapshots (created_at DESC);
-- Latest snapshot per entity (useful for current risk score lookups)
CREATE INDEX IF NOT EXISTS idx_rss_entity_latest ON risk_score_snapshots (entity_id, entity_type, created_at DESC);
