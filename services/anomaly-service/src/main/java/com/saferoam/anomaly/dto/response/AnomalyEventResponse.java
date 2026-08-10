package com.saferoam.anomaly.dto.response;

import com.fasterxml.jackson.databind.JsonNode;
import com.saferoam.anomaly.enums.AnomalyType;
import com.saferoam.anomaly.enums.EntityType;
import com.saferoam.anomaly.enums.Severity;
import com.saferoam.anomaly.enums.Status;
import io.swagger.v3.oas.annotations.media.Schema;

import java.time.Instant;
import java.util.UUID;

@Schema(description = "Anomaly event summary response")
public record AnomalyEventResponse(
        @Schema(description = "Anomaly unique identifier") UUID id,
        @Schema(description = "Entity this anomaly relates to") String entityId,
        EntityType entityType,
        AnomalyType anomalyType,
        Severity severity,
        Double confidence,
        Status status,
        Instant detectedAt,
        Instant resolvedAt,
        JsonNode location,
        String triggerRule,
        String assignedTo,
        String correlationId,
        Instant createdAt,
        Instant updatedAt
) {}
