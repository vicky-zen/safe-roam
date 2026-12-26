package com.saferoam.anomaly.queue.model;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

/**
 * Payload published by journey-service on topic {@code location.signals}
 * matching {@code LocationSignalPayload} in {@code @saferoam/contracts/src/events.ts}.
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record LocationSignalPayload(
        String sessionId,
        String userId,
        String clientPlatform,
        Double lat,
        Double lng,
        Double accuracyMeters,
        Double speedMps,
        Double headingDeg,
        Long expectedEndAtEpochS,
        Boolean isSnoozed,
        Boolean isAtKnownStop,
        String capturedAt
) {}
