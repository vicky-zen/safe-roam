package com.saferoam.anomaly.queue.model;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

/**
 * Payload published by community-service on topic {@code community.zone_flagged}.
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record ZoneFlaggedPayload(
        String zoneId,
        String flaggedByUserId
) {}
