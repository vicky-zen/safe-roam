-- V4__create_webhooks.sql
-- Webhook registrations and delivery audit log.

CREATE TABLE IF NOT EXISTS webhooks (
    id          UUID         NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    url         TEXT         NOT NULL,
    secret      TEXT         NOT NULL,
    events      JSONB        NOT NULL DEFAULT '["anomaly.created","anomaly.status_changed"]',
    active      BOOLEAN      NOT NULL DEFAULT TRUE,
    description VARCHAR(255),
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_webhooks_active ON webhooks (active);

-- Delivery log for retry tracking
CREATE TABLE IF NOT EXISTS webhook_delivery_log (
    id              UUID         NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    webhook_id      UUID         NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
    event_type      VARCHAR(80)  NOT NULL,
    payload         JSONB        NOT NULL,
    attempt_number  INTEGER      NOT NULL DEFAULT 1,
    status_code     INTEGER,
    response_body   TEXT,
    error_message   TEXT,
    delivered_at    TIMESTAMPTZ,
    next_retry_at   TIMESTAMPTZ,
    success         BOOLEAN      NOT NULL DEFAULT FALSE,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wdl_webhook_id    ON webhook_delivery_log (webhook_id);
CREATE INDEX IF NOT EXISTS idx_wdl_success       ON webhook_delivery_log (success);
CREATE INDEX IF NOT EXISTS idx_wdl_next_retry_at ON webhook_delivery_log (next_retry_at) WHERE success = FALSE;
