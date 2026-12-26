package com.saferoam.anomaly.queue.model;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * Payload published on topic {@code anomaly.created} matching
 * {@code AnomalyCreatedPayload} in {@code @saferoam/contracts/src/events.ts}
 * and consumed by alerting-service's {@code handleAnomalyCreatedEvent}.
 */
@JsonInclude(JsonInclude.Include.ALWAYS)
public record AnomalyCreatedPayload(
        String anomalyId,
        String sessionId,
        String userId,
        String alertType,
        String severity,
        int severityScore,
        Double lastLat,
        Double lastLng
) {}
