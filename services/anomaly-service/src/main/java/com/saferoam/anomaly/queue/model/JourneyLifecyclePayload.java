package com.saferoam.anomaly.queue.model;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

/**
 * Payload published by journey-service on topic {@code journey.lifecycle}
 * matching {@code JourneyLifecyclePayload} in {@code @saferoam/contracts/src/events.ts}.
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record JourneyLifecyclePayload(
        String sessionId,
        String userId,
        String action,
        String expectedEndAt,
        String destAddress,
        String occurredAt
) {}
