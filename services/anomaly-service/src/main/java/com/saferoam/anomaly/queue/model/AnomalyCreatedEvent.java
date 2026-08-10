package com.saferoam.anomaly.queue.model;

import com.saferoam.anomaly.enums.AnomalyType;
import com.saferoam.anomaly.enums.EntityType;
import com.saferoam.anomaly.enums.Severity;
import com.saferoam.anomaly.enums.Status;

import java.time.Instant;
import java.util.UUID;

/**
 * Outbound event published to Kafka after an anomaly is created or updated.
 */
public record AnomalyCreatedEvent(
        UUID anomalyId,
        String entityId,
        EntityType entityType,
        AnomalyType anomalyType,
        Severity severity,
        Status status,
        Instant detectedAt,
        String correlationId
) {}
