package com.saferoam.anomaly.dto.response;

import com.fasterxml.jackson.databind.JsonNode;
import com.saferoam.anomaly.enums.AnomalyType;
import com.saferoam.anomaly.enums.EntityType;
import com.saferoam.anomaly.enums.Severity;
import com.saferoam.anomaly.enums.Status;
import io.swagger.v3.oas.annotations.media.Schema;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

@Schema(description = "Full anomaly event detail including status history")
public record AnomalyDetailResponse(
        UUID id,
        String entityId,
        EntityType entityType,
        AnomalyType anomalyType,
        Severity severity,
        Double confidence,
        Status status,
        Instant detectedAt,
        Instant resolvedAt,
        JsonNode location,
        JsonNode rawSignal,
        JsonNode metadata,
        String triggerRule,
        String assignedTo,
        String correlationId,
        Instant createdAt,
        Instant updatedAt,
        List<StatusHistoryEntry> statusHistory
) {
    public record StatusHistoryEntry(
            UUID id,
            String oldStatus,
            String newStatus,
            String changedBy,
            String notes,
            Instant createdAt
    ) {}
}
