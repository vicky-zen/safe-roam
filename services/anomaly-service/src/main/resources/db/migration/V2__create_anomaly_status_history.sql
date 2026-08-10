-- V2__create_anomaly_status_history.sql
-- Audit trail for every anomaly status change.

CREATE TABLE IF NOT EXISTS anomaly_status_history (
    id          UUID         NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    anomaly_id  UUID         NOT NULL,
    old_status  VARCHAR(30),
    new_status  VARCHAR(30)  NOT NULL,
    changed_by  VARCHAR(255),
    notes       TEXT,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ash_anomaly_id ON anomaly_status_history (anomaly_id);
CREATE INDEX IF NOT EXISTS idx_ash_created_at ON anomaly_status_history (created_at DESC);
