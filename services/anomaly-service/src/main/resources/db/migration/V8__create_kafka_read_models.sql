-- V8__create_kafka_read_models.sql
-- Owned Kafka read-model tables replacing legacy direct projections onto Node-owned tables.
-- Populated exclusively by consuming journey.lifecycle, location.signals, and community.zone_flagged.

CREATE TABLE IF NOT EXISTS session_read_model (
    session_id           VARCHAR(128) PRIMARY KEY,
    user_id              VARCHAR(128) NOT NULL,
    status               VARCHAR(32)  NOT NULL,
    client_platform      VARCHAR(32),
    expected_end_at      TIMESTAMPTZ,
    dest_address         TEXT,
    is_snoozed           BOOLEAN      NOT NULL DEFAULT FALSE,
    is_at_known_stop     BOOLEAN      NOT NULL DEFAULT FALSE,
    last_lat             DOUBLE PRECISION,
    last_lng             DOUBLE PRECISION,
    last_accuracy_meters DOUBLE PRECISION,
    last_speed_mps       DOUBLE PRECISION,
    last_heading_deg     DOUBLE PRECISION,
    last_ping_at         TIMESTAMPTZ,
    sos_triggered        BOOLEAN      NOT NULL DEFAULT FALSE,
    last_event_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_srm_user_id ON session_read_model (user_id);
CREATE INDEX IF NOT EXISTS idx_srm_status  ON session_read_model (status);

CREATE TABLE IF NOT EXISTS location_signal_read_model (
    id                     UUID             NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    event_id               VARCHAR(128)     NOT NULL UNIQUE,
    session_id             VARCHAR(128)     NOT NULL,
    user_id                VARCHAR(128)     NOT NULL,
    client_platform        VARCHAR(32),
    lat                    DOUBLE PRECISION NOT NULL,
    lng                    DOUBLE PRECISION NOT NULL,
    accuracy_meters        DOUBLE PRECISION,
    speed_mps              DOUBLE PRECISION,
    heading_deg            DOUBLE PRECISION,
    expected_end_at_epoch_s BIGINT,
    is_snoozed             BOOLEAN          NOT NULL DEFAULT FALSE,
    is_at_known_stop       BOOLEAN          NOT NULL DEFAULT FALSE,
    captured_at            TIMESTAMPTZ      NOT NULL,
    received_at            TIMESTAMPTZ      NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lsrm_session_captured ON location_signal_read_model (session_id, captured_at DESC);
CREATE INDEX IF NOT EXISTS idx_lsrm_user_captured    ON location_signal_read_model (user_id, captured_at DESC);

CREATE TABLE IF NOT EXISTS zone_read_model (
    zone_id                 VARCHAR(128) PRIMARY KEY,
    flag_count              INTEGER      NOT NULL DEFAULT 0,
    last_flagged_by_user_id VARCHAR(128),
    last_flagged_at         TIMESTAMPTZ,
    updated_at              TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
