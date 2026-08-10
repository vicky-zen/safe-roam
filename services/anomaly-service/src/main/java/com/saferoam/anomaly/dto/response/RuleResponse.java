package com.saferoam.anomaly.dto.response;

import com.fasterxml.jackson.databind.JsonNode;
import com.saferoam.anomaly.enums.AnomalyType;
import com.saferoam.anomaly.enums.Severity;
import io.swagger.v3.oas.annotations.media.Schema;

import java.time.Instant;
import java.util.UUID;

@Schema(description = "Detection rule response")
public record RuleResponse(
        UUID id,
        String name,
        String description,
        AnomalyType anomalyType,
        JsonNode conditions,
        Severity severity,
        boolean enabled,
        int cooldownSeconds,
        JsonNode entityTypes,
        int priority,
        Instant createdAt,
        Instant updatedAt
) {}
