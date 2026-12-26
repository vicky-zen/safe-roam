package com.saferoam.anomaly.queue.model;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * Canonical SafeRoam Kafka event envelope matching {@code EventEnvelope<TPayload>}
 * in {@code @saferoam/contracts/src/events.ts}.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record EventEnvelope<T>(
        String eventId,
        String eventType,
        String schemaVersion,
        String sourceService,
        String occurredAt,
        String idempotencyKey,
        String traceparent,
        String partitionKey,
        T payload
) {
    public static final String SCHEMA_VERSION_1_0 = "1.0";
}
