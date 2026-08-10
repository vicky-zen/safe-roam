-- V1__create_anomaly_events.sql
-- Anomaly events table — primary store for all detected anomalies.
-- Converted to a TimescaleDB hypertable partitioned on detected_at
-- for efficient time-range queries and automatic data tiering.

CREATE TABLE IF NOT EXISTS anomaly_events (
    id              UUID         NOT NULL DEFAULT gen_random_uuid(),
    entity_id       VARCHAR(255) NOT NULL,
    entity_type     VARCHAR(50)  NOT NULL,   -- USER | DEVICE | VEHICLE | ZONE
    anomaly_type    VARCHAR(80)  NOT NULL,
    severity        VARCHAR(20)  NOT NULL,   -- LOW | MEDIUM | HIGH | CRITICAL
    confidence      DOUBLE PRECISION,
    status          VARCHAR(30)  NOT NULL DEFAULT 'OPEN', -- OPEN | ACKNOWLEDGED | RESOLVED | FALSE_POSITIVE
    detected_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    resolved_at     TIMESTAMPTZ,
    location        JSONB,
    raw_signal      JSONB,
    metadata        JSONB,
    trigger_rule    VARCHAR(255),
    assigned_to     VARCHAR(255),
    correlation_id  VARCHAR(100),
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CONSTRAINT pk_anomaly_events PRIMARY KEY (id, detected_at)
);

-- Indexes for common query patterns
CREATE INDEX IF NOT EXISTS idx_ae_entity       ON anomaly_events (entity_id, entity_type);
CREATE INDEX IF NOT EXISTS idx_ae_status       ON anomaly_events (status);
CREATE INDEX IF NOT EXISTS idx_ae_severity     ON anomaly_events (severity);
CREATE INDEX IF NOT EXISTS idx_ae_anomaly_type ON anomaly_events (anomaly_type);
CREATE INDEX IF NOT EXISTS idx_ae_detected_at  ON anomaly_events (detected_at DESC);
CREATE INDEX IF NOT EXISTS idx_ae_entity_type_status ON anomaly_events (entity_id, anomaly_type, status);

-- TimescaleDB hypertable (safe to run even if extension not present — will log warning)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'timescaledb') THEN
        PERFORM create_hypertable(
            'anomaly_events',
            'detected_at',
            chunk_time_interval => INTERVAL '7 days',
            if_not_exists        => TRUE
        );
        RAISE NOTICE 'TimescaleDB hypertable created for anomaly_events';
    ELSE
        RAISE NOTICE 'TimescaleDB extension not found — anomaly_events runs as standard table';
    END IF;
END;
$$;
