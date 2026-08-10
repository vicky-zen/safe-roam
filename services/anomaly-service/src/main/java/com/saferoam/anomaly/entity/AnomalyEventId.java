package com.saferoam.anomaly.entity;

import java.io.Serializable;
import java.time.Instant;
import java.util.UUID;

/**
 * Composite primary key for AnomalyEvent.
 * TimescaleDB requires (id, detected_at) as the partition key pair.
 */
public record AnomalyEventId(UUID id, Instant detectedAt) implements Serializable {
    public AnomalyEventId() {
        this(null, null);
    }
}
