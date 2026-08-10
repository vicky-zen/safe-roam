package com.saferoam.anomaly.dto.response;

import com.fasterxml.jackson.databind.JsonNode;
import com.saferoam.anomaly.enums.EntityType;
import io.swagger.v3.oas.annotations.media.Schema;

import java.time.Instant;

@Schema(description = "Entity risk score with breakdown")
public record RiskScoreResponse(
        @Schema(description = "Entity identifier") String entityId,
        EntityType entityType,
        @Schema(description = "Composite risk score 0–100") int score,
        @Schema(description = "Breakdown of contributing factors") JsonNode breakdown,
        Instant calculatedAt
) {}
